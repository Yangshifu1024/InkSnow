using System.Text.Json;
using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;
using InkSnow.Shared.Math;

namespace InkSnow.Tools.PaintMap;

internal static class LegacyMapImporter
{
    private static readonly HashSet<string> CliffLandmarkKeys = new(StringComparer.Ordinal)
    {
        "sv_cliff_mesa_nw", "sv_rock_plateau_ne", "sv_pine_peak_w",
    };

    private static bool IsVegetationKind(string kind)
    {
        if (kind.EndsWith("tree", StringComparison.Ordinal) ||
            kind.Contains("tree_", StringComparison.Ordinal) ||
            kind.StartsWith("wildflower", StringComparison.Ordinal))
            return true;
        return kind is "bamboo" or "fern" or "reed" or "flower_shrub" or "camellia_bush"
            or "moss_rock" or "boulder" or "tall_grass";
    }

    private static string NormalizeManifestKey(string? assetKey, string kind)
    {
        var k = string.IsNullOrEmpty(assetKey) ? kind : assetKey;
        if (k.StartsWith("prop_", StringComparison.Ordinal))
            k = k[5..];
        if (k == "stone_lantern") return "lantern";
        return k;
    }

    private static string ResolveBaseTileKey(string mapId) => mapId switch
    {
        "snow_summit" or "snowlisten_pass" or "paragon_realm" => "snow_field",
        "crimson_forge" => "barren_rock",
        "bamboo_mist" => "bamboo_moss",
        "redmaple_valley" => "autumn_leaf",
        "waterfall_plank" => "waterfall_stone",
        _ => "grass",
    };

    public static (byte[] Terrain, BiomeSpec Biome, ManualSpec Manual) Import(string root, string mapId)
    {
        var cat = GameDataCatalog.Shared;
        var clientJsonPath = Path.Combine(root, "src/InkSnow.Client/assets/iso/maps", $"{mapId}.json");
        if (!File.Exists(clientJsonPath))
            throw new FileNotFoundException($"Missing runtime map JSON: {clientJsonPath}");

        var legacy = JsonSerializer.Deserialize<IsoMapData>(File.ReadAllText(clientJsonPath), GameDataCatalog.JsonOpts)
                     ?? throw new InvalidDataException($"Invalid JSON: {clientJsonPath}");

        int dim = legacy.GridDim;
        double cellSize = legacy.CellSize;
        double ext = legacy.HalfExtent;
        var terrain = new byte[dim * dim]; // default Grass (0)

        (double X, double Z) CellToWorld(int gx, int gz) =>
            (-ext + (gx + 0.5) * cellSize, -ext + (gz + 0.5) * cellSize);

        // Separate manual props vs vegetation
        var manualProps = new List<IsoPropSpec>();
        var vegProps = new List<IsoPropSpec>();
        var seenTreeKeys = new List<string>();
        var seenUnderstoryKeys = new List<string>();
        var seenShoreKeys = new List<string>();
        var seenRockKeys = new List<string>();

        foreach (var p in legacy.Props)
        {
            if (IsVegetationKind(p.Kind))
            {
                vegProps.Add(p);
                string key = NormalizeManifestKey(p.AssetKey, p.Kind);
                if (p.Kind.Contains("tree", StringComparison.Ordinal) || p.Kind == "bamboo")
                {
                    if (!seenTreeKeys.Contains(key)) seenTreeKeys.Add(key);
                }
                else if (p.Kind == "reed")
                {
                    if (!seenShoreKeys.Contains(key)) seenShoreKeys.Add(key);
                }
                else if (p.Kind is "boulder" or "moss_rock")
                {
                    if (!seenRockKeys.Contains(key)) seenRockKeys.Add(key);
                }
                else
                {
                    if (!seenUnderstoryKeys.Contains(key)) seenUnderstoryKeys.Add(key);
                }
            }
            else
            {
                manualProps.Add(p);
            }
        }

        // Pre-compute manual building boxes to avoid turning building colliders into Cliff
        var buildingBoxes = manualProps
            .Where(p => p.Kind is "building" or "gate" or "moon_gate" or "furnace" or "stall" or "dye_rack" or "waterwheel" or "banner")
            .Select(p => (MinX: p.X - p.W * 0.65, MaxX: p.X + p.W * 0.65, MinZ: p.Z - p.D * 0.65, MaxZ: p.Z + p.D * 0.65))
            .ToList();

        var cliffProps = manualProps
            .Where(p => p.Kind == "terrain_landmark" && p.AssetKey is not null && CliffLandmarkKeys.Contains(p.AssetKey))
            .ToList();

        var staticColliders = cat.GetMapStaticColliders(mapId);
        var riverSpec = cat.GetMapRiverSpec(mapId);
        var riverPoly = cat.GetMapRiverPolyline(mapId);
        var creekSamples = mapId == "starter_village" ? cat.StarterVillageCreek : [];
        double creekMinZ = creekSamples.Count > 0 ? creekSamples[0].Z : double.MaxValue;
        double creekMaxZ = creekSamples.Count > 0 ? creekSamples[^1].Z : double.MinValue;

        // Precompute decals by kind
        var ponds = legacy.Decals.Where(d => d.Kind == "pond").ToList();
        var stones = legacy.Decals.Where(d => d.Kind is "plaza" or "courtyard" or "camp_pad" or "road").ToList();
        var dirts = legacy.Decals.Where(d => d.Kind == "dirt_path").ToList();
        var sparseDecals = legacy.Decals.Where(d => d.Kind is "bamboo_grove" or "biome_autumn" or "biome_barren" or "wetland").ToList();

        // Precompute vegetation count per cell for density hints
        var treeCountGrid = new int[dim * dim];
        var shrubCountGrid = new int[dim * dim];
        foreach (var vp in vegProps)
        {
            int gx = Math.Clamp((int)Math.Floor((vp.X + ext) / cellSize), 0, dim - 1);
            int gz = Math.Clamp((int)Math.Floor((vp.Z + ext) / cellSize), 0, dim - 1);
            if (vp.Kind.Contains("tree", StringComparison.Ordinal) || vp.Kind == "bamboo")
                treeCountGrid[gz * dim + gx]++;
            else
                shrubCountGrid[gz * dim + gx]++;
        }

        // Rasterize terrain layers from lowest to highest priority
        for (int gz = 0; gz < dim; gz++)
        {
            int row = gz * dim;
            for (int gx = 0; gx < dim; gx++)
            {
                var (wx, wz) = CellToWorld(gx, gz);
                byte t = (byte)PaintTerrainId.Grass;

                // Sparse forest / biome decals
                foreach (var d in sparseDecals)
                {
                    double rx = Math.Max(1.0, d.W * 0.52);
                    double rz = Math.Max(1.0, d.D * 0.52);
                    double nx = (wx - d.X) / rx;
                    double nz = (wz - d.Z) / rz;
                    if (nx * nx + nz * nz <= 1.0)
                    {
                        t = (byte)PaintTerrainId.SparseForest;
                        break;
                    }
                }

                // Stone: starter_village octagonal interior, plaza, courtyard, camp_pad, road
                if (mapId == "starter_village" && MapCollision.GetStarterVillageWallSignedDist(wx, wz) < 0)
                    t = (byte)PaintTerrainId.Stone;
                foreach (var d in stones)
                {
                    if (d.Points is { Count: >= 2 })
                    {
                        double halfW = Math.Max(2.0, d.W * 0.5);
                        var near = MapCollision.GetPolylineNearest(d.Points, wx, wz);
                        if (near.Dist <= halfW)
                        {
                            t = (byte)PaintTerrainId.Stone;
                            break;
                        }
                    }
                    else if (Math.Abs(wx - d.X) <= d.W * 0.5 && Math.Abs(wz - d.Z) <= d.D * 0.5)
                    {
                        t = (byte)PaintTerrainId.Stone;
                        break;
                    }
                }

                // Dirt: dirt paths (rect or polyline)
                foreach (var d in dirts)
                {
                    if (d.Points is { Count: >= 2 })
                    {
                        double halfW = Math.Max(2.0, d.W * 0.5);
                        var near = MapCollision.GetPolylineNearest(d.Points, wx, wz);
                        if (near.Dist <= halfW)
                        {
                            t = (byte)PaintTerrainId.Dirt;
                            break;
                        }
                    }
                    else if (Math.Abs(wx - d.X) <= d.W * 0.5 && Math.Abs(wz - d.Z) <= d.D * 0.5)
                    {
                        t = (byte)PaintTerrainId.Dirt;
                        break;
                    }
                }

                // DeepWater: ponds, starter_village creek, taoxi creek, river polyline
                foreach (var d in ponds)
                {
                    double rx = Math.Max(1.0, d.W * 0.5);
                    double rz = Math.Max(1.0, d.D * 0.5);
                    double nx = (wx - d.X) / rx;
                    double nz = (wz - d.Z) / rz;
                    if (nx * nx + nz * nz <= 1.0)
                    {
                        t = (byte)PaintTerrainId.DeepWater;
                        break;
                    }
                }
                if (mapId == "starter_village" && wz >= creekMinZ && wz <= creekMaxZ)
                {
                    var edges = MapCollision.GetStarterVillageCreekEdges(wz);
                    if (wx >= edges.LeftX && wx <= edges.RightX)
                        t = (byte)PaintTerrainId.DeepWater;
                }
                else if (mapId == "taoxi_road" && cat.TaoxiCreekPolyline.Count >= 2)
                {
                    var near = MapCollision.GetPolylineNearest(cat.TaoxiCreekPolyline, wx, wz);
                    if (near.Dist <= cat.TaoxiCreekHalfWidth)
                        t = (byte)PaintTerrainId.DeepWater;
                }
                else if (riverSpec is not null && riverPoly.Count >= 2)
                {
                    var near = MapCollision.GetPolylineNearest(riverPoly, wx, wz);
                    if (near.Dist <= riverSpec.HalfWidth)
                        t = (byte)PaintTerrainId.DeepWater;
                }

                // Wall: starter_village octagonal wall ring outside gate gaps
                if (mapId == "starter_village")
                {
                    double dWall = MapCollision.GetStarterVillageWallSignedDist(wx, wz);
                    bool inGateGap = Math.Abs(wx) < cat.StarterVillageWallGateHalf || Math.Abs(wz) < cat.StarterVillageWallGateHalf;
                    if (!inGateGap && Math.Abs(dWall) <= cat.StarterVillageWallThicknessHalf)
                        t = (byte)PaintTerrainId.Wall;
                }

                // Cliff: cliff landmark footprints + non-building static colliders
                foreach (var cp in cliffProps)
                {
                    if (Math.Abs(wx - cp.X) <= cp.W * 0.45 && Math.Abs(wz - cp.Z) <= cp.D * 0.45)
                    {
                        t = (byte)PaintTerrainId.Cliff;
                        break;
                    }
                }
                if (t != (byte)PaintTerrainId.Wall && t != (byte)PaintTerrainId.DeepWater && t != (byte)PaintTerrainId.Cliff)
                {
                    bool inManualBuilding = false;
                    foreach (var bb in buildingBoxes)
                    {
                        if (wx >= bb.MinX && wx <= bb.MaxX && wz >= bb.MinZ && wz <= bb.MaxZ)
                        {
                            inManualBuilding = true;
                            break;
                        }
                    }
                    if (!inManualBuilding)
                    {
                        foreach (var col in staticColliders)
                        {
                            bool hit = col.Kind == "box"
                                ? wx >= col.MinX && wx <= col.MaxX && wz >= col.MinZ && wz <= col.MaxZ
                                : (wx - col.X) * (wx - col.X) + (wz - col.Z) * (wz - col.Z) <= col.Radius * col.Radius;
                            if (hit)
                            {
                                // Only convert large rock/boundary colliders (> 3.0m) to Cliff so small tree/lantern colliders don't become rock
                                double span = col.Kind == "box" ? Math.Min(col.MaxX - col.MinX, col.MaxZ - col.MinZ) : col.Radius * 2.0;
                                if (span >= 3.2)
                                {
                                    t = (byte)PaintTerrainId.Cliff;
                                    break;
                                }
                            }
                        }
                    }
                }

                terrain[row + gx] = t;
            }
        }

        // Convert old vegetation density onto Grass cells
        for (int gz = 0; gz < dim; gz++)
        {
            for (int gx = 0; gx < dim; gx++)
            {
                int idx = gz * dim + gx;
                if (terrain[idx] != (byte)PaintTerrainId.Grass) continue;
                int treesNear = 0;
                int shrubsNear = 0;
                for (int dz = -3; dz <= 3; dz++)
                {
                    int nz = gz + dz;
                    if (nz < 0 || nz >= dim) continue;
                    for (int dx = -3; dx <= 3; dx++)
                    {
                        int nx = gx + dx;
                        if (nx < 0 || nx >= dim) continue;
                        treesNear += treeCountGrid[nz * dim + nx];
                        shrubsNear += shrubCountGrid[nz * dim + nx];
                    }
                }
                if (treesNear >= 2) terrain[idx] = (byte)PaintTerrainId.DenseForest;
                else if (treesNear == 1 || shrubsNear >= 2) terrain[idx] = (byte)PaintTerrainId.SparseForest;
            }
        }

        // Mark map edge strips where roads reach the border as Exit
        for (int i = 0; i < dim; i++)
        {
            if (terrain[i] == (byte)PaintTerrainId.Dirt || terrain[dim + i] == (byte)PaintTerrainId.Dirt)
                terrain[i] = (byte)PaintTerrainId.Exit;
            if (terrain[(dim - 1) * dim + i] == (byte)PaintTerrainId.Dirt || terrain[(dim - 2) * dim + i] == (byte)PaintTerrainId.Dirt)
                terrain[(dim - 1) * dim + i] = (byte)PaintTerrainId.Exit;
            if (terrain[i * dim] == (byte)PaintTerrainId.Dirt || terrain[i * dim + 1] == (byte)PaintTerrainId.Dirt)
                terrain[i * dim] = (byte)PaintTerrainId.Exit;
            if (terrain[i * dim + dim - 1] == (byte)PaintTerrainId.Dirt || terrain[i * dim + dim - 2] == (byte)PaintTerrainId.Dirt)
                terrain[i * dim + dim - 1] = (byte)PaintTerrainId.Exit;
        }

        // Ensure scatter asset lists have sensible defaults drawn from the map's own vegetation
        if (seenTreeKeys.Count == 0) seenTreeKeys.AddRange(["pine_tree", "oak_tree"]);
        if (seenUnderstoryKeys.Count == 0) seenUnderstoryKeys.AddRange(["wildflower_yellow", "tall_grass"]);
        if (seenShoreKeys.Count == 0) seenShoreKeys.Add("reed");
        if (seenRockKeys.Count == 0) seenRockKeys.AddRange(["boulder", "moss_rock"]);

        var grassAssets = seenUnderstoryKeys.Where(k => k is "wildflower_yellow" or "tall_grass" or "fern").ToList();
        if (grassAssets.Count == 0) grassAssets = ["wildflower_yellow", "tall_grass"];

        var biome = new BiomeSpec
        {
            Seed = 1001,
            Meta = new BiomeMetaSpec
            {
                Name = legacy.Name,
                Subtitle = legacy.Subtitle,
                Theme = legacy.Theme,
                AmbientLight = legacy.AmbientLight,
            },
            Materials = new IsoPaintedMaterials
            {
                Ground = ResolveBaseTileKey(mapId),
                Path = "earth",
                Stone = "stone",
                Water = "creek_water",
            },
            TintHex = "#ffffff",
            ForestShadeHex = "#2f5d3a",
            LegacyFeatures = mapId == "starter_village" ? ["starter_village_wall"] : [],
            MaxAutoProps = 1500,
            Scatter = new BiomeScatterSpec
            {
                Grass = new ScatterRule
                {
                    Spacing = 12,
                    Chance = 0.28,
                    Assets = grassAssets.Select(k => new ScatterAssetEntry { Key = k, Weight = 1 }).ToList(),
                },
                SparseForest = new ScatterRule
                {
                    Spacing = 9,
                    Chance = 0.65,
                    Assets = seenTreeKeys.Take(3).Concat(seenUnderstoryKeys.Take(2)).Distinct()
                        .Select(k => new ScatterAssetEntry { Key = k, Weight = k.Contains("tree") ? 2 : 1 }).ToList(),
                },
                DenseForest = new DenseForestScatterRule
                {
                    EdgeBand = 3,
                    EdgeSpacing = 6.5,
                    InteriorSpacing = 12.0,
                    Assets = seenTreeKeys.Select(k => new ScatterAssetEntry { Key = k, Weight = 1 }).ToList(),
                },
                Shore = new ScatterRule
                {
                    Spacing = 6,
                    Chance = 0.55,
                    Assets = seenShoreKeys.Select(k => new ScatterAssetEntry { Key = k, Weight = 1 }).ToList(),
                },
                CliffEdge = new ScatterRule
                {
                    Spacing = 7,
                    Chance = 0.6,
                    Assets = seenRockKeys.Select(k => new ScatterAssetEntry { Key = k, Weight = 1 }).ToList(),
                },
                CliffInterior = new ScatterRule
                {
                    Spacing = 32,
                    Chance = 0.9,
                    Assets = [new ScatterAssetEntry { Key = "sv_cliff_mesa_nw", Weight = 1 }],
                },
            },
        };

        var manual = new ManualSpec
        {
            Props = manualProps,
            GameObjects = legacy.GameObjects,
            Zones = legacy.Zones,
            Exclusions = [],
        };

        return (terrain, biome, manual);
    }
}
