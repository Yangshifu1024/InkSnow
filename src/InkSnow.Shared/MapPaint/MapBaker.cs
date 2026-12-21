using InkSnow.Shared.Data;
using InkSnow.Shared.Math;

namespace InkSnow.Shared.MapPaint;

public sealed record BakeInput(
    string MapId,
    int GridDim,
    double CellSize,
    double HalfExtent,
    byte[] Terrain,
    BiomeSpec Biome,
    ManualSpec Manual,
    GameDataCatalog? Catalog = null);

public sealed record BakeReport(
    int ManualProps,
    int AutoProps,
    int BlockedCellCount,
    ReachabilityReport Reachability,
    List<string> Warnings,
    List<string> Errors)
{
    public bool Ok => Errors.Count == 0 && Reachability.Ok;
}

public sealed record BakeResult(IsoMapData MapData, byte[] CollisionGrid, BakeReport Report);

public static class MapBaker
{
    private static readonly HashSet<string> SolidManualKinds = new(StringComparer.Ordinal)
    {
        "building", "terrain_landmark", "furnace", "stall", "waterwheel", "dye_rack", "banner",
    };

    private static readonly HashSet<string> GroundOverlayAssetKeys = new(StringComparer.Ordinal)
    {
        "sv_wetland_pond", "sv_low_hill", "sv_terrace_slope",
    };

    public static bool IsTreeProp(IsoPropSpec prop) =>
        prop.Kind.Contains("tree", StringComparison.Ordinal) || prop.Kind == "bamboo";

    public static BakeResult Bake(BakeInput input)
    {
        int dim = input.GridDim;
        int total = dim * dim;
        if (input.Terrain.Length != total)
            throw new ArgumentException($"Terrain grid length {input.Terrain.Length} != {dim}x{dim}.");

        var warnings = new List<string>();
        var errors = new List<string>();

        // 1. Base collision from terrain flags
        var collision = new byte[total];
        for (int i = 0; i < total; i++)
            collision[i] = PaintTerrain.GetCollisionFlag(input.Terrain[i]);

        int WorldToCellClamped(double coord) =>
            System.Math.Clamp((int)System.Math.Floor((coord + input.HalfExtent) / input.CellSize), 0, dim - 1);

        // Scatter auto props deterministically
        var (autoProps, scatterWarnings) = PropScatter.Generate(
            input.MapId, dim, input.CellSize, input.HalfExtent, input.Terrain, input.Biome, input.Manual);
        warnings.AddRange(scatterWarnings);

        // 2. Manual solid prop footprints shrunk by 10%
        foreach (var mp in input.Manual.Props)
        {
            if (!SolidManualKinds.Contains(mp.Kind)) continue;
            if (!string.IsNullOrEmpty(mp.AssetKey) && GroundOverlayAssetKeys.Contains(mp.AssetKey)) continue;
            double hw = mp.W * 0.5 * 0.90;
            double hd = mp.D * 0.5 * 0.90;
            if (hw <= 0 || hd <= 0) continue;
            int minX = WorldToCellClamped(mp.X - hw);
            int maxX = WorldToCellClamped(mp.X + hw);
            int minZ = WorldToCellClamped(mp.Z - hd);
            int maxZ = WorldToCellClamped(mp.Z + hd);
            for (int gz = minZ; gz <= maxZ; gz++)
            {
                int row = gz * dim;
                for (int gx = minX; gx <= maxX; gx++)
                    collision[row + gx] = IsoCellFlag.Blocked;
            }
        }

        // 3. Tree/bamboo trunk cells (manual + auto)
        void BlockTrunk(IsoPropSpec p)
        {
            if (!IsTreeProp(p)) return;
            int gx = WorldToCellClamped(p.X);
            int gz = WorldToCellClamped(p.Z);
            collision[gz * dim + gx] = IsoCellFlag.Blocked;
        }
        foreach (var mp in input.Manual.Props) BlockTrunk(mp);
        foreach (var ap in autoProps) BlockTrunk(ap);

        // 4. Bridge W×D forced walkable (flag = 0)
        foreach (var mp in input.Manual.Props)
        {
            if (mp.Kind != "bridge") continue;
            double hw = mp.W * 0.5;
            double hd = mp.D * 0.5;
            int minX = WorldToCellClamped(mp.X - hw);
            int maxX = WorldToCellClamped(mp.X + hw);
            int minZ = WorldToCellClamped(mp.Z - hd);
            int maxZ = WorldToCellClamped(mp.Z + hd);
            for (int gz = minZ; gz <= maxZ; gz++)
            {
                int row = gz * dim;
                for (int gx = minX; gx <= maxX; gx++)
                    collision[row + gx] = IsoCellFlag.Walkable;
            }
        }

        // 5. Exit terrain cells forced walkable
        for (int i = 0; i < total; i++)
        {
            if (input.Terrain[i] == (byte)PaintTerrainId.Exit)
                collision[i] = IsoCellFlag.Walkable;
        }

        // Build BlockedCells sparse list (non-zero flags only, sorted by gz then gx)
        var blockedCells = new List<int[]>();
        for (int gz = 0; gz < dim; gz++)
        {
            int row = gz * dim;
            for (int gx = 0; gx < dim; gx++)
            {
                byte f = collision[row + gx];
                if (f != 0)
                    blockedCells.Add([gx, gz, f]);
            }
        }

        var allProps = new List<IsoPropSpec>(input.Manual.Props.Count + autoProps.Count);
        allProps.AddRange(input.Manual.Props);
        allProps.AddRange(autoProps);

        var mapData = new IsoMapData
        {
            MapId = input.MapId,
            Name = input.Biome.Meta.Name,
            Subtitle = input.Biome.Meta.Subtitle,
            CellSize = input.CellSize,
            HalfExtent = input.HalfExtent,
            GridDim = dim,
            Theme = new MapThemePalette
            {
                SkyHex = input.Biome.Meta.Theme.SkyHex,
                GroundHex = input.Biome.Meta.Theme.GroundHex,
                AccentHex = input.Biome.Meta.Theme.AccentHex,
                FoliageHex = input.Biome.Meta.Theme.FoliageHex,
                WaterHex = input.Biome.Meta.Theme.WaterHex,
            },
            AmbientLight = new IsoAmbientLight
            {
                TintHex = input.Biome.Meta.AmbientLight.TintHex,
                DarknessAlpha = input.Biome.Meta.AmbientLight.DarknessAlpha,
            },
            Zones = new List<IsoZoneRegion>(input.Manual.Zones),
            BlockedCells = blockedCells,
            Decals = [],
            Props = allProps,
            GameObjects = new List<IsoGameObjectSpec>(input.Manual.GameObjects),
            Painted = new IsoPaintedSpec
            {
                TerrainGrid = GridCodec.Encode(input.Terrain),
                CollisionGrid = GridCodec.Encode(collision),
                Materials = new IsoPaintedMaterials
                {
                    Ground = input.Biome.Materials.Ground,
                    Path = input.Biome.Materials.Path,
                    Stone = input.Biome.Materials.Stone,
                    Water = input.Biome.Materials.Water,
                    GroundB = input.Biome.Materials.GroundB,
                    GroundC = input.Biome.Materials.GroundC,
                },
                TintHex = input.Biome.TintHex,
                ForestShadeHex = input.Biome.ForestShadeHex,
                LegacyFeatures = new List<string>(input.Biome.LegacyFeatures),
            },
        };

        var reach = Reachability.Check(mapData, input.Terrain, collision, input.Catalog);
        foreach (var f in reach.Findings)
        {
            if (f.Severity == "error") errors.Add(f.Message);
            else warnings.Add(f.Message);
        }

        var report = new BakeReport(input.Manual.Props.Count, autoProps.Count, blockedCells.Count, reach, warnings, errors);
        return new BakeResult(mapData, collision, report);
    }
}
