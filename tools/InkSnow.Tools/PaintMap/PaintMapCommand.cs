using System.Globalization;
using System.Text;
using System.Text.Json;
using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;

namespace InkSnow.Tools.PaintMap;

internal static class PaintMapCommand
{
    public static int Run(string root, string[] args)
    {
        bool checkOnly = args.Contains("--check");
        bool force = args.Contains("--force");
        bool initFromLegacy = args.Contains("--init-from-legacy");
        bool draftFromRef = args.Contains("--draft-from-ref");
        bool regionAuto = args.Contains("--region-auto");
        bool regionAutoAll = args.Contains("--region-auto-all");
        bool probe = args.Contains("--probe");
        string? refPath = GetArgValue(args, "--ref");
        string? basemapPath = GetArgValue(args, "--basemap");
        string? diamondArg = GetArgValue(args, "--diamond");

        if (checkOnly)
            return RunCheck(root);

        if (regionAutoAll)
            return RunRegionAutoAll(root);

        var mapId = args.Skip(1).FirstOrDefault(a => !a.StartsWith("--", StringComparison.Ordinal));
        if (string.IsNullOrEmpty(mapId))
        {
            Console.Error.WriteLine("Usage: paint-map <mapId> [--init-from-legacy [--force]] [--basemap <image> --diamond ...] [--ref <image> [--diamond ...] [--probe]] [--draft-from-ref] [--region-auto] [--force] | paint-map --region-auto-all | paint-map --check");
            return 1;
        }

        var mapsSrcRoot = Path.Combine(root, "assets/maps_src");
        var mapSrcDir = Path.Combine(mapsSrcRoot, mapId);
        var palette = PaintTerrain.LoadPalette(Path.Combine(mapsSrcRoot, "palette.json"));

        if (initFromLegacy)
            return RunInitFromLegacy(root, mapId, mapSrcDir, palette, force);

        if (draftFromRef)
            return RunDraftFromRef(mapId, mapSrcDir, palette);

        if (regionAuto)
        {
            RegionMapRenderer.Render(root, mapId);
            return 0;
        }

        if (!string.IsNullOrEmpty(basemapPath))
            return RunBasemap(root, mapId, mapSrcDir, basemapPath, diamondArg);

        if (!string.IsNullOrEmpty(refPath))
            return RunDeprojectRef(root, mapId, mapSrcDir, refPath, diamondArg, probe);

        return RunBake(root, mapId, mapSrcDir, palette, force);
    }

    private static int RunInitFromLegacy(string root, string mapId, string mapSrcDir, IReadOnlyList<PaintPaletteEntry> palette, bool force)
    {
        var layoutPath = Path.Combine(mapSrcDir, "layout.png");
        var biomePath = Path.Combine(mapSrcDir, "biome.json");
        var manualPath = Path.Combine(mapSrcDir, "manual.json");
        if (!force && (File.Exists(layoutPath) || File.Exists(biomePath) || File.Exists(manualPath)))
        {
            Console.Error.WriteLine($"Source files already exist in {mapSrcDir}. Pass --force to overwrite.");
            return 1;
        }

        var (terrain, biome, manual) = LegacyMapImporter.Import(root, mapId);
        int dim = (int)Math.Round(Math.Sqrt(terrain.Length));
        Directory.CreateDirectory(mapSrcDir);
        PaintMapImageIo.SaveRgbaPng(layoutPath, dim, dim, PaintTerrain.EncodeTerrainToRgba(terrain, palette));
        File.WriteAllText(biomePath, MapBakeWriter.SerializeBiome(biome), Encoding.UTF8);
        File.WriteAllText(manualPath, MapBakeWriter.SerializeManual(manual), Encoding.UTF8);

        Console.WriteLine($"[paint-map --init-from-legacy] {mapId}: layout={dim}x{dim}, manualProps={manual.Props.Count}, zones={manual.Zones.Count}, gameObjects={manual.GameObjects.Count}");
        return 0;
    }

    private static int RunDraftFromRef(string mapId, string mapSrcDir, IReadOnlyList<PaintPaletteEntry> palette)
    {
        var refTopdownPath = Path.Combine(mapSrcDir, "ref_topdown.png");
        if (!File.Exists(refTopdownPath))
        {
            Console.Error.WriteLine($"Missing {refTopdownPath}. Run 'paint-map {mapId} --ref <image>' first.");
            return 1;
        }

        var cat = GameDataCatalog.Shared;
        int expectedDim = cat.IsoMaps.TryGetValue(mapId, out var seed) ? seed.GridDim : 320;
        var (w, h, rgba) = PaintMapImageIo.LoadRgba(refTopdownPath);
        if (w != expectedDim || h != expectedDim)
        {
            Console.Error.WriteLine($"ref_topdown.png size {w}x{h} does not match expected GridDim {expectedDim}x{expectedDim}.");
            return 1;
        }

        byte[]? existing = null;
        var layoutPath = Path.Combine(mapSrcDir, "layout.png");
        if (File.Exists(layoutPath))
        {
            var (lw, lh, lrgba) = PaintMapImageIo.LoadRgba(layoutPath);
            if (lw == expectedDim && lh == expectedDim)
            {
                var dec = PaintTerrain.DecodeRgba(lrgba, lw, lh, palette);
                if (dec.Ok) existing = dec.Terrain;
            }
        }

        var draft = RefDraftClassifier.ClassifyRgba(rgba, w, h, existing);
        var outPath = Path.Combine(mapSrcDir, "layout_draft.png");
        PaintMapImageIo.SaveRgbaPng(outPath, w, h, PaintTerrain.EncodeTerrainToRgba(draft, palette));
        RefDraftClassifier.PrintStats(draft, palette);
        Console.WriteLine($"[paint-map --draft-from-ref] Wrote {outPath} (layout.png untouched).");
        return 0;
    }

    private static int RunRegionAutoAll(string root)
    {
        var mapsSrcRoot = Path.Combine(root, "assets/maps_src");
        int generated = 0;
        int skipped = 0;
        foreach (var mapId in GameDataCatalog.Shared.MapOrder)
        {
            if (File.Exists(Path.Combine(mapsSrcRoot, mapId, "basemap.json")))
            {
                Console.WriteLine($"[paint-map --region-auto-all] Skip {mapId} (has basemap.json).");
                skipped++;
                continue;
            }
            RegionMapRenderer.Render(root, mapId);
            generated++;
        }
        Console.WriteLine($"[paint-map --region-auto-all] Done: generated={generated}, skipped={skipped}.");
        return 0;
    }

    private static int RunBasemap(string root, string mapId, string mapSrcDir, string srcPath, string? diamondArg)
    {
        var fullSrc = Path.IsPathRooted(srcPath) ? srcPath : Path.Combine(root, srcPath);
        if (!File.Exists(fullSrc))
        {
            Console.Error.WriteLine($"Basemap image not found: {fullSrc}");
            return 1;
        }
        if (string.IsNullOrEmpty(diamondArg))
        {
            Console.Error.WriteLine("--basemap requires --diamond tx,ty,rx,ry,bx,by,lx,ly");
            return 1;
        }
        var parts = diamondArg.Split(',').Select(s => float.Parse(s.Trim(), CultureInfo.InvariantCulture)).ToArray();
        if (parts.Length != 8)
        {
            Console.Error.WriteLine("--diamond requires 8 comma-separated numbers: tx,ty,rx,ry,bx,by,lx,ly");
            return 1;
        }

        var (sw, sh, rgba) = PaintMapImageIo.LoadRgba(fullSrc);
        Directory.CreateDirectory(mapSrcDir);
        var basemapPng = Path.Combine(mapSrcDir, "basemap.png");
        PaintMapImageIo.SaveRgbaPng(basemapPng, sw, sh, rgba);

        var meta = new BasemapMeta
        {
            Width = sw,
            Height = sh,
            Top = [parts[0], parts[1]],
            Right = [parts[2], parts[3]],
            Bottom = [parts[4], parts[5]],
            Left = [parts[6], parts[7]],
        };
        var metaOpts = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase, WriteIndented = true };
        var basemapJson = Path.Combine(mapSrcDir, "basemap.json");
        File.WriteAllText(basemapJson, JsonSerializer.Serialize(meta, metaOpts) + "\n", Encoding.UTF8);

        // Generate deprojected ref_topdown.png / ref_topdown_4x.png
        var cat = GameDataCatalog.Shared;
        int dim = cat.IsoMaps.TryGetValue(mapId, out var seed) ? seed.GridDim : 320;
        PaintMapImageIo.DeprojectRefImage(
            basemapPng, mapSrcDir, dim,
            (parts[0], parts[1]), (parts[2], parts[3]), (parts[4], parts[5]), (parts[6], parts[7]),
            probeOnly: false);

        // Export region map PNG (max width 2048) and upsert region_maps.json
        var regionFile = $"{mapId}_region.png";
        var regionDst = Path.Combine(root, "src/InkSnow.Client/assets/iso/ui", regionFile);
        PaintMapImageIo.SaveResizedRegionPng(basemapPng, regionDst, 2048);

        var entry = meta.ToRegionMapEntry($"res://assets/iso/ui/{regionFile}");
        RegionMapIndex.Upsert(RegionMapIndex.GetIndexPath(root), mapId, entry);

        Console.WriteLine($"[paint-map --basemap] Registered {mapId}: {sw}x{sh} -> {basemapPng}, {regionDst}, region_maps.json updated.");
        return 0;
    }

    private static int RunDeprojectRef(string root, string mapId, string mapSrcDir, string refPath, string? diamondArg, bool probe)
    {
        var fullRef = Path.IsPathRooted(refPath) ? refPath : Path.Combine(root, refPath);
        if (!File.Exists(fullRef))
        {
            Console.Error.WriteLine($"Reference image not found: {fullRef}");
            return 1;
        }

        var (sw, sh, _) = PaintMapImageIo.LoadRgba(fullRef);
        (float X, float Y) top = (sw * 0.5f, 0f);
        (float X, float Y) right = (sw, sh * 0.5f);
        (float X, float Y) bottom = (sw * 0.5f, sh);
        (float X, float Y) left = (0f, sh * 0.5f);

        if (!string.IsNullOrEmpty(diamondArg))
        {
            var parts = diamondArg.Split(',').Select(s => float.Parse(s.Trim(), CultureInfo.InvariantCulture)).ToArray();
            if (parts.Length != 8)
            {
                Console.Error.WriteLine("--diamond requires 8 comma-separated numbers: tx,ty,rx,ry,bx,by,lx,ly");
                return 1;
            }
            top = (parts[0], parts[1]);
            right = (parts[2], parts[3]);
            bottom = (parts[4], parts[5]);
            left = (parts[6], parts[7]);
        }

        var cat = GameDataCatalog.Shared;
        int dim = cat.IsoMaps.TryGetValue(mapId, out var seed) ? seed.GridDim : 320;
        PaintMapImageIo.DeprojectRefImage(fullRef, mapSrcDir, dim, top, right, bottom, left, probe);
        return 0;
    }

    private static (BakeResult? Result, byte[]? Terrain, int GridDim, List<string> Errors) BakeFromDisk(
        string root,
        string mapId,
        string mapSrcDir,
        IReadOnlyList<PaintPaletteEntry> palette)
    {
        var layoutPath = Path.Combine(mapSrcDir, "layout.png");
        if (!File.Exists(layoutPath))
            return (null, null, 0, [$"Missing {layoutPath}"]);

        var (w, h, rgba) = PaintMapImageIo.LoadRgba(layoutPath);
        var bake = MapBakeWriter.BakeFromSources(root, mapId, rgba, w, h, palette, GameDataCatalog.Shared, out var terrain, out var errors);
        return (bake, terrain, w, errors);
    }

    private static int RunBake(string root, string mapId, string mapSrcDir, IReadOnlyList<PaintPaletteEntry> palette, bool force)
    {
        var (bake, terrain, dim, loadErrors) = BakeFromDisk(root, mapId, mapSrcDir, palette);
        if (loadErrors.Count > 0 || bake is null || terrain is null)
        {
            foreach (var e in loadErrors) Console.Error.WriteLine($"  ERROR: {e}");
            return 1;
        }

        var cat = GameDataCatalog.Shared;
        var report = bake.Report;
        var topdownPath = Path.Combine(mapSrcDir, "preview_topdown.png");
        var isoPath = Path.Combine(mapSrcDir, "preview_iso.png");
        var refTopdownPath = Path.Combine(mapSrcDir, "ref_topdown.png");

        PaintMapImageIo.WriteTopdownPreview(topdownPath, dim, bake.MapData.CellSize, bake.MapData.HalfExtent, terrain, bake.MapData, report, cat, palette);
        PaintMapImageIo.WriteIsoPreview(isoPath, dim, terrain, palette, File.Exists(refTopdownPath) ? refTopdownPath : null);

        Console.WriteLine($"[paint-map] {mapId}: manualProps={report.ManualProps} autoProps={report.AutoProps} blockedCells={report.BlockedCellCount} reachable={report.Reachability.ReachableCells}/{report.Reachability.TotalWalkableCells}");
        foreach (var w in report.Warnings) Console.WriteLine($"  WARN:  {w}");
        foreach (var e in report.Errors) Console.Error.WriteLine($"  ERROR: {e}");
        Console.WriteLine($"  Previews: {topdownPath}, {isoPath}");

        if (!report.Ok && !force)
        {
            Console.Error.WriteLine($"[paint-map] Aborted write for {mapId} due to errors (pass --force to override).");
            return 1;
        }

        MapBakeWriter.WriteOutputs(root, mapId, bake.MapData);
        Console.WriteLine($"[paint-map] Wrote {mapId} to client JSON, compiled/maps JSON, and iso_map_seeds.json.");
        return 0;
    }

    public static int RunCheck(string root)
    {
        var mapsSrcRoot = Path.Combine(root, "assets/maps_src");
        if (!Directory.Exists(mapsSrcRoot))
            return 0;

        var palette = PaintTerrain.LoadPalette(Path.Combine(mapsSrcRoot, "palette.json"));
        var mapDirs = Directory.GetDirectories(mapsSrcRoot)
            .Where(d => File.Exists(Path.Combine(d, "layout.png")))
            .OrderBy(d => d, StringComparer.Ordinal)
            .ToList();

        if (mapDirs.Count == 0)
            return 0;

        var errors = new List<string>();
        foreach (var dir in mapDirs)
        {
            var mapId = Path.GetFileName(dir);
            var (bake, _, _, loadErrors) = BakeFromDisk(root, mapId, dir, palette);
            if (loadErrors.Count > 0 || bake is null)
            {
                errors.AddRange(loadErrors.Select(e => $"{mapId}: {e}"));
                continue;
            }
            if (!bake.Report.Ok)
                errors.AddRange(bake.Report.Errors.Select(e => $"{mapId}: {e}"));

            errors.AddRange(MapBakeWriter.CheckOutputs(root, mapId, bake.MapData));
        }

        Console.WriteLine($"[paint-map --check] Checked {mapDirs.Count} painted map(s).");
        foreach (var e in errors) Console.Error.WriteLine($"  ERROR: {e}");
        return errors.Count == 0 ? 0 : 1;
    }

    private static string? GetArgValue(string[] args, string flag)
    {
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (args[i] == flag) return args[i + 1];
        }
        return null;
    }
}
