using System.Text.Json;
using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;
using InkSnow.Shared.Math;
using Xunit;

namespace InkSnow.Shared.Tests;

public sealed class MapPaintTests
{
    private static string FindRepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            if (File.Exists(Path.Combine(dir.FullName, "InkSnow.sln"))) return dir.FullName;
            dir = dir.Parent;
        }
        throw new DirectoryNotFoundException("Cannot locate repo root.");
    }

    [Fact]
    public void GridCodec_RoundTripAndLengthValidation()
    {
        var raw = new byte[320 * 320];
        for (int i = 0; i < raw.Length; i++)
            raw[i] = (byte)(i % 10);

        var encoded = GridCodec.Encode(raw);
        Assert.NotEmpty(encoded);
        var decoded = GridCodec.Decode(encoded, raw.Length);
        Assert.Equal(raw, decoded);

        Assert.Throws<InvalidDataException>(() => GridCodec.Decode(encoded, raw.Length + 1));
        Assert.Throws<InvalidDataException>(() => GridCodec.Decode(encoded, raw.Length - 1));
    }

    [Fact]
    public void PaletteDecode_ExactApproximateTransparentAndInvalidError()
    {
        // 2x2 image: (0,0) exact Grass, (1,0) approximate Dirt (+10,+5,-5), (0,1) transparent -> Grass, (1,1) invalid magenta-ish yellow
        byte[] rgba =
        [
            0x6a, 0xbe, 0x30, 0xff,
            0xaa, 0x57, 0x28, 0xff,
            0x00, 0x00, 0x00, 0x20,
            0xff, 0xff, 0x00, 0xff,
        ];

        var res = PaintTerrain.DecodeRgba(rgba, 2, 2);
        Assert.False(res.Ok);
        Assert.Equal((byte)PaintTerrainId.Grass, res.Terrain[0]);
        Assert.Equal((byte)PaintTerrainId.Dirt, res.Terrain[1]);
        Assert.Equal((byte)PaintTerrainId.Grass, res.Terrain[2]);
        Assert.Equal(1, res.TransparentCount);
        Assert.Equal(1, res.ApproximateCount);
        Assert.Single(res.Errors);
        Assert.Equal(1, res.Errors[0].X);
        Assert.Equal(1, res.Errors[0].Z);
    }

    [Fact]
    public void MapBaker_IsDeterministicAndClearsBridgeOverWater()
    {
        const int dim = 32;
        const double cellSize = 2.0;
        const double ext = 32.0;
        var terrain = new byte[dim * dim];
        // Vertical river at gx = 16..18
        for (int gz = 0; gz < dim; gz++)
        {
            for (int gx = 16; gx <= 18; gx++)
                terrain[gz * dim + gx] = (byte)PaintTerrainId.DeepWater;
        }
        // Horizontal dirt road at gz = 15..16
        for (int gx = 0; gx < dim; gx++)
        {
            terrain[15 * dim + gx] = (byte)PaintTerrainId.Dirt;
            terrain[16 * dim + gx] = (byte)PaintTerrainId.Dirt;
        }
        // Dense forest patch top-left
        for (int gz = 2; gz < 10; gz++)
            for (int gx = 2; gx < 10; gx++)
                terrain[gz * dim + gx] = (byte)PaintTerrainId.DenseForest;

        var biome = new BiomeSpec
        {
            Seed = 42,
            Meta = new BiomeMetaSpec { Name = "Test", Subtitle = "Sub" },
            Scatter = new BiomeScatterSpec
            {
                Grass = new ScatterRule
                {
                    Spacing = 6,
                    Chance = 0.8,
                    Assets = [new ScatterAssetEntry { Key = "wildflower_yellow", Weight = 1 }],
                },
                DenseForest = new DenseForestScatterRule
                {
                    EdgeBand = 2,
                    EdgeSpacing = 3.5,
                    InteriorSpacing = 6.0,
                    Assets = [new ScatterAssetEntry { Key = "pine_tree", Weight = 1 }],
                },
                Shore = new ScatterRule
                {
                    Spacing = 4,
                    Chance = 0.7,
                    Assets = [new ScatterAssetEntry { Key = "reed", Weight = 1 }],
                },
            },
        };

        var manual = new ManualSpec
        {
            Zones = [new IsoZoneRegion { Id = "safe", Name = "Safe", X = -10, Z = 0, Radius = 6, IsSafe = true }],
            Props =
            [
                // Bridge spans river at z = 0 (gx 16..18)
                new IsoPropSpec { Id = "br_1", Kind = "bridge", AssetKey = "sv_stone_bridge", X = 2, Z = 0, W = 10, D = 6 },
                // Building west of river
                new IsoPropSpec { Id = "bld_1", Kind = "building", AssetKey = "sv_moxue_hall", X = -16, Z = -12, W = 8, D = 8 },
            ],
        };

        var input = new BakeInput("test_map", dim, cellSize, ext, terrain, biome, manual);
        var r1 = MapBaker.Bake(input);
        var r2 = MapBaker.Bake(input);

        var j1 = JsonSerializer.Serialize(r1.MapData, GameDataCatalog.JsonOpts);
        var j2 = JsonSerializer.Serialize(r2.MapData, GameDataCatalog.JsonOpts);
        Assert.Equal(j1, j2);
        Assert.True(r1.Report.Ok, string.Join("; ", r1.Report.Errors));

        // Verify bridge cells are walkable while river away from bridge is blocked
        var nav = new IsoNavGrid(r1.MapData);
        Assert.True(nav.IsWalkable(2, 0));
        Assert.False(nav.IsWalkable(2, 16));

        // Verify auto props never land on Dirt or inside manual building footprint expanded by 1.5 cells (pad=3)
        foreach (var p in r1.MapData.Props.Where(p => p.Id.StartsWith("auto_", StringComparison.Ordinal)))
        {
            var (gx, gz) = nav.WorldToCell(p.X, p.Z);
            Assert.NotEqual((byte)PaintTerrainId.Dirt, terrain[gz * dim + gx]);
            bool inBuildingPad = p.X >= -16 - 4 - 3 && p.X <= -16 + 4 + 3 && p.Z >= -12 - 4 - 3 && p.Z <= -12 + 4 + 3;
            Assert.False(inBuildingPad, $"Auto prop {p.Id} landed inside building exclusion pad at ({p.X}, {p.Z})");
        }
    }

    [Fact]
    public void GridMovement_BlocksSlidesAndEscapesStuckCell()
    {
        const int dim = 20;
        const double cellSize = 2.0;
        const double ext = 20.0;
        var collision = new byte[dim * dim];
        // Vertical wall at gx = 10 (world x = 0..2)
        for (int gz = 0; gz < dim; gz++)
            collision[gz * dim + 10] = IsoCellFlag.LosBlocked;

        var testMap = new IsoMapData
        {
            MapId = "grid_move_test",
            CellSize = cellSize,
            HalfExtent = ext,
            GridDim = dim,
            Painted = new IsoPaintedSpec
            {
                TerrainGrid = GridCodec.Encode(new byte[dim * dim]),
                CollisionGrid = GridCodec.Encode(collision),
            },
        };

        MapCollision.ResetGridCacheForTests();
        try
        {
            // Blocked straight into wall, slides along Z
            var moved = MapCollision.ResolveGridMovement(testMap.MapId, testMap, -2.0, 0.0, 2.0, 2.0);
            Assert.True(moved.X < 0.0, $"Expected X blocked < 0, got {moved.X}");
            Assert.Equal(2.0, moved.Z, 4);

            // Stuck inside wall at x=1.0, z=0.0 -> pushed to nearest walkable cell
            var escaped = MapCollision.ResolveGridMovement(testMap.MapId, testMap, 1.0, 0.0, 1.0, 0.0);
            var nav = new IsoNavGrid(testMap);
            Assert.True(nav.IsWalkable(escaped.X, escaped.Z));
        }
        finally
        {
            MapCollision.ResetGridCacheForTests();
        }
    }

    [Fact]
    public void ScatterAssetKeys_ExistInRuntimeManifests()
    {
        var root = FindRepoRoot();
        var keys = new HashSet<string>(StringComparer.Ordinal);
        string[] manifests =
        [
            "src/InkSnow.Client/assets/iso/props/props_manifest.json",
            "src/InkSnow.Client/assets/iso/buildings/buildings_manifest.json",
            "src/InkSnow.Client/assets/iso/landmarks/landmarks_manifest.json",
        ];
        foreach (var rel in manifests)
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(root, rel)));
            foreach (var p in doc.RootElement.EnumerateObject())
                keys.Add(p.Name);
        }

        string[] defaultScatterKeys =
        [
            "wildflower_yellow", "tall_grass", "reed", "boulder", "moss_rock",
            "pine_tree", "peach_tree", "maple_tree", "maple_tree_gold", "oak_tree",
            "willow_tree", "bamboo", "fern", "flower_shrub", "camellia_bush",
            "sv_cliff_mesa_nw", "sv_rock_plateau_ne", "sv_pine_peak_w",
        ];
        foreach (var k in defaultScatterKeys)
            Assert.Contains(k, keys);
    }

    [Fact]
    public void ReplaceJsonObjectEntry_PreservesAdjacentEntriesByteForByte()
    {
        const string original = "{\n  \"first\": {\"a\": 1, \"s\": \"x\\\"y}z\"},\n  \"middle\": { \"k\": [1, 2, 3] },\n  \"last\": {\"done\": true}\n}\n";

        var rFirst = MapBakeWriter.ReplaceJsonObjectEntryText(original, "first", "{\"a\":9}");
        Assert.Equal("{\n  \"first\": {\"a\":9},\n  \"middle\": { \"k\": [1, 2, 3] },\n  \"last\": {\"done\": true}\n}\n", rFirst);

        var rMiddle = MapBakeWriter.ReplaceJsonObjectEntryText(original, "middle", "{\"m\":true}");
        Assert.Equal("{\n  \"first\": {\"a\": 1, \"s\": \"x\\\"y}z\"},\n  \"middle\": {\"m\":true},\n  \"last\": {\"done\": true}\n}\n", rMiddle);

        var rLast = MapBakeWriter.ReplaceJsonObjectEntryText(original, "last", "{\"done\":false}");
        Assert.Equal("{\n  \"first\": {\"a\": 1, \"s\": \"x\\\"y}z\"},\n  \"middle\": { \"k\": [1, 2, 3] },\n  \"last\": {\"done\":false}\n}\n", rLast);

        Assert.Throws<InvalidDataException>(() => MapBakeWriter.ReplaceJsonObjectEntryText(original, "missing", "{}"));
    }

    [Fact]
    public void Palette_NewVariantColorsHavePairwiseDistanceAtLeast70()
    {
        var palette = PaintTerrain.DefaultPalette;
        Assert.Equal(16, palette.Count);
        for (int i = 0; i < palette.Count; i++)
        {
            var (r1, g1, b1) = palette[i].ToRgb();
            for (int j = i + 1; j < palette.Count; j++)
            {
                var (r2, g2, b2) = palette[j].ToRgb();
                double dist = System.Math.Sqrt((r1 - r2) * (r1 - r2) + (g1 - g2) * (g1 - g2) + (b1 - b2) * (b1 - b2));
                bool involvesVariant = palette[i].Id >= 10 || palette[j].Id >= 10;
                if (involvesVariant)
                    Assert.True(dist >= 70.0, $"Variant pair {palette[i].Name} vs {palette[j].Name} too close: {dist:F1}");
                else
                    Assert.True(dist >= 60.0, $"Base pair {palette[i].Name} vs {palette[j].Name} too close: {dist:F1}");
            }
        }
    }

    [Fact]
    public void RegionVariants_CollisionSplat2AndScatterFallback()
    {
        Assert.Equal(PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.Grass), PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.GrassB));
        Assert.Equal(PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.Grass), PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.GrassC));
        Assert.Equal(PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.SparseForest), PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.SparseForestB));
        Assert.Equal(PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.SparseForest), PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.SparseForestC));
        Assert.Equal(PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.DenseForest), PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.DenseForestB));
        Assert.Equal(PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.DenseForest), PaintTerrain.GetCollisionFlag((byte)PaintTerrainId.DenseForestC));

        byte[] sampleTerrain =
        [
            (byte)PaintTerrainId.Grass,
            (byte)PaintTerrainId.GrassB,
            (byte)PaintTerrainId.SparseForestC,
            (byte)PaintTerrainId.DenseForestB,
        ];
        var splat1 = PaintTerrain.BuildSplatRgba(sampleTerrain);
        var splat2 = PaintTerrain.BuildSplat2Rgba(sampleTerrain);
        Assert.Equal(255, splat1[0]);
        Assert.Equal(0, splat2[0]);
        // GrassB: main splat empty, splat2.r = 255
        Assert.Equal(0, splat1[4]);
        Assert.Equal(255, splat2[4]);
        Assert.Equal(0, splat2[5]);
        // SparseForestC: main splat empty, splat2.g = 255
        Assert.Equal(0, splat1[8]);
        Assert.Equal(0, splat2[8]);
        Assert.Equal(255, splat2[9]);
        // DenseForestB: main splat empty, splat2.r = 255
        Assert.Equal(255, splat2[12]);

        const int dim = 16;
        var terrain = new byte[dim * dim];
        for (int z = 0; z < dim; z++)
            for (int x = 0; x < 8; x++)
                terrain[z * dim + x] = (byte)PaintTerrainId.SparseForestB;
        for (int z = 0; z < dim; z++)
            for (int x = 8; x < dim; x++)
                terrain[z * dim + x] = (byte)PaintTerrainId.SparseForestC;

        var biome = new BiomeSpec
        {
            Seed = 7,
            Meta = new BiomeMetaSpec { Name = "V", Subtitle = "V" },
            Scatter = new BiomeScatterSpec
            {
                SparseForest = new ScatterRule { Spacing = 4, Chance = 1.0, Assets = [new ScatterAssetEntry { Key = "oak_tree", Weight = 1 }] },
                SparseForestB = new ScatterRule { Spacing = 4, Chance = 1.0, Assets = [new ScatterAssetEntry { Key = "maple_tree", Weight = 1 }] },
                // SparseForestC intentionally null -> falls back to SparseForest (oak_tree)
            },
        };
        var manual = new ManualSpec
        {
            Zones = [new IsoZoneRegion { Id = "s", Name = "s", X = 0, Z = 0, Radius = 4, IsSafe = true }],
        };
        var res = MapBaker.Bake(new BakeInput("var_test", dim, 2.0, 16.0, terrain, biome, manual));
        var nav = new IsoNavGrid(res.MapData);
        var autoProps = res.MapData.Props.Where(p => p.Id.StartsWith("auto_", StringComparison.Ordinal)).ToList();
        Assert.NotEmpty(autoProps);
        foreach (var p in autoProps)
        {
            var (gx, _) = nav.WorldToCell(p.X, p.Z);
            if (gx < 8)
                Assert.Equal("maple_tree", p.AssetKey);
            else
                Assert.Equal("oak_tree", p.AssetKey);
        }
    }

    [Fact]
    public void RegionMapIndex_RoundTripAndUvCalculation()
    {
        var meta = new BasemapMeta
        {
            Width = 2048,
            Height = 1024,
            Top = [1024f, 115f],
            Right = [1870f, 508f],
            Bottom = [1020f, 936f],
            Left = [178f, 508f],
        };
        var entry = meta.ToRegionMapEntry("res://assets/iso/ui/starter_village_region.png");
        Assert.Equal(0.5f, entry.Top[0], 4);
        Assert.Equal(115f / 1024f, entry.Top[1], 4);

        var json = RegionMapIndex.Serialize(new Dictionary<string, RegionMapEntry> { ["starter_village"] = entry });
        var parsed = RegionMapIndex.Parse(json);
        Assert.True(parsed.ContainsKey("starter_village"));
        Assert.Equal(entry.Image, parsed["starter_village"].Image);
        Assert.Equal(entry.Top[1], parsed["starter_village"].Top[1], 5);
    }

    [Fact]
    public void WorldDataWriter_RoundTripMatchesCompiledMapsJson()
    {
        var root = FindRepoRoot();
        var path = Path.Combine(root, "data/compiled/maps.json");
        var original = File.ReadAllText(path);
        var writer = WorldDataWriter.Load(path);
        var roundTrip = writer.Serialize();
        Assert.Equal(original, roundTrip);
    }
}
