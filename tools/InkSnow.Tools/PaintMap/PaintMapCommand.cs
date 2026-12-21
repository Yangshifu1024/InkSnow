using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;

namespace InkSnow.Tools.PaintMap;

internal static class PaintMapCommand
{
    private static readonly JsonSerializerOptions PrettyJsonOpts = new(GameDataCatalog.JsonOpts)
    {
        WriteIndented = true,
    };

    public static int Run(string root, string[] args)
    {
        bool checkOnly = args.Contains("--check");
        bool force = args.Contains("--force");
        bool initFromLegacy = args.Contains("--init-from-legacy");
        bool probe = args.Contains("--probe");
        string? refPath = GetArgValue(args, "--ref");
        string? diamondArg = GetArgValue(args, "--diamond");

        if (checkOnly)
            return RunCheck(root);

        var mapId = args.Skip(1).FirstOrDefault(a => !a.StartsWith("--", StringComparison.Ordinal));
        if (string.IsNullOrEmpty(mapId))
        {
            Console.Error.WriteLine("Usage: paint-map <mapId> [--init-from-legacy [--force]] [--ref <image> [--diamond ...] [--probe]] [--force] | paint-map --check");
            return 1;
        }

        var mapsSrcRoot = Path.Combine(root, "assets/maps_src");
        var mapSrcDir = Path.Combine(mapsSrcRoot, mapId);
        var palette = PaintTerrain.LoadPalette(Path.Combine(mapsSrcRoot, "palette.json"));

        if (initFromLegacy)
            return RunInitFromLegacy(root, mapId, mapSrcDir, palette, force);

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
        File.WriteAllText(biomePath, JsonSerializer.Serialize(biome, PrettyJsonOpts) + "\n", Encoding.UTF8);
        File.WriteAllText(manualPath, JsonSerializer.Serialize(manual, PrettyJsonOpts) + "\n", Encoding.UTF8);

        Console.WriteLine($"[paint-map --init-from-legacy] {mapId}: layout={dim}x{dim}, manualProps={manual.Props.Count}, zones={manual.Zones.Count}, gameObjects={manual.GameObjects.Count}");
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
        var errors = new List<string>();
        var layoutPath = Path.Combine(mapSrcDir, "layout.png");
        var biomePath = Path.Combine(mapSrcDir, "biome.json");
        var manualPath = Path.Combine(mapSrcDir, "manual.json");

        if (!File.Exists(layoutPath)) { errors.Add($"Missing {layoutPath}"); return (null, null, 0, errors); }
        if (!File.Exists(biomePath)) { errors.Add($"Missing {biomePath}"); return (null, null, 0, errors); }
        if (!File.Exists(manualPath)) { errors.Add($"Missing {manualPath}"); return (null, null, 0, errors); }

        var cat = GameDataCatalog.Shared;
        var mapCfg = cat.Maps.TryGetValue(mapId, out var mc) ? mc : null;
        int expectedDim = cat.IsoMaps.TryGetValue(mapId, out var seed) ? seed.GridDim : 320;
        double cellSize = seed?.CellSize ?? GameConstants.IsoDefaultCellSize;
        double halfExtent = mapCfg?.HalfExtent ?? seed?.HalfExtent ?? 320.0;

        var (w, h, rgba) = PaintMapImageIo.LoadRgba(layoutPath);
        if (w != expectedDim || h != expectedDim)
        {
            errors.Add($"layout.png size {w}x{h} does not match expected GridDim {expectedDim}x{expectedDim}.");
            return (null, null, expectedDim, errors);
        }

        var decoded = PaintTerrain.DecodeRgba(rgba, w, h, palette);
        if (!decoded.Ok)
        {
            foreach (var err in decoded.Errors)
                errors.Add($"Invalid palette color at ({err.X},{err.Z}): rgba({err.R},{err.G},{err.B},{err.A})");
            return (null, null, expectedDim, errors);
        }

        var biome = JsonSerializer.Deserialize<BiomeSpec>(File.ReadAllText(biomePath), GameDataCatalog.JsonOpts)
                    ?? throw new InvalidDataException($"Invalid {biomePath}");
        var manual = JsonSerializer.Deserialize<ManualSpec>(File.ReadAllText(manualPath), GameDataCatalog.JsonOpts)
                     ?? throw new InvalidDataException($"Invalid {manualPath}");

        var bake = MapBaker.Bake(new BakeInput(mapId, expectedDim, cellSize, halfExtent, decoded.Terrain, biome, manual, cat));
        if (decoded.TransparentCount > 0)
            bake.Report.Warnings.Add($"layout.png contained {decoded.TransparentCount} transparent pixels (treated as Grass).");
        if (decoded.ApproximateCount > 0)
            bake.Report.Warnings.Add($"layout.png contained {decoded.ApproximateCount} approximate-match pixels.");

        return (bake, decoded.Terrain, expectedDim, errors);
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

        var compactJson = JsonSerializer.Serialize(bake.MapData, GameDataCatalog.JsonOpts);
        var clientMapPath = Path.Combine(root, "src/InkSnow.Client/assets/iso/maps", $"{mapId}.json");
        var compiledMapPath = Path.Combine(root, "data/compiled/maps", $"{mapId}.json");
        var seedsPath = Path.Combine(root, "data/compiled/iso_map_seeds.json");

        File.WriteAllText(clientMapPath, compactJson, Encoding.UTF8);
        File.WriteAllText(compiledMapPath, compactJson, Encoding.UTF8);
        ReplaceJsonObjectEntry(seedsPath, mapId, compactJson);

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

            var expected = JsonSerializer.Serialize(bake.MapData, GameDataCatalog.JsonOpts);
            var clientMapPath = Path.Combine(root, "src/InkSnow.Client/assets/iso/maps", $"{mapId}.json");
            var compiledMapPath = Path.Combine(root, "data/compiled/maps", $"{mapId}.json");
            var seedsPath = Path.Combine(root, "data/compiled/iso_map_seeds.json");

            if (!File.Exists(clientMapPath) || File.ReadAllText(clientMapPath, Encoding.UTF8) != expected)
                errors.Add($"{mapId}: client map JSON is out of sync with assets/maps_src/{mapId}/.");
            if (!File.Exists(compiledMapPath) || File.ReadAllText(compiledMapPath, Encoding.UTF8) != expected)
                errors.Add($"{mapId}: data/compiled/maps/{mapId}.json is out of sync with assets/maps_src/{mapId}/.");

            var seedsRaw = File.ReadAllText(seedsPath, Encoding.UTF8);
            var entrySlice = ExtractJsonObjectEntryValue(seedsRaw, mapId);
            if (entrySlice is null || entrySlice != expected)
                errors.Add($"{mapId}: data/compiled/iso_map_seeds.json entry is out of sync with assets/maps_src/{mapId}/.");
        }

        Console.WriteLine($"[paint-map --check] Checked {mapDirs.Count} painted map(s).");
        foreach (var e in errors) Console.Error.WriteLine($"  ERROR: {e}");
        return errors.Count == 0 ? 0 : 1;
    }

    private static (int ValueStart, int ValueEnd)? FindJsonObjectEntryRange(string json, string key)
    {
        int i = 0;
        int n = json.Length;
        while (i < n && char.IsWhiteSpace(json[i])) i++;
        if (i >= n || json[i] != '{') return null;
        i++;

        while (i < n)
        {
            while (i < n && char.IsWhiteSpace(json[i])) i++;
            if (i >= n || json[i] == '}') return null;
            if (json[i] != '"') return null;
            int keyStart = ++i;
            while (i < n && json[i] != '"')
            {
                if (json[i] == '\\') i++;
                i++;
            }
            string curKey = json[keyStart..i];
            i++; // closing quote
            while (i < n && char.IsWhiteSpace(json[i])) i++;
            if (i >= n || json[i] != ':') return null;
            i++;
            while (i < n && char.IsWhiteSpace(json[i])) i++;

            int valStart = i;
            int valEnd = SkipJsonValue(json, i);
            if (curKey == key) return (valStart, valEnd);
            i = valEnd;
            while (i < n && char.IsWhiteSpace(json[i])) i++;
            if (i < n && json[i] == ',') i++;
        }
        return null;
    }

    private static int SkipJsonValue(string s, int start)
    {
        int i = start;
        int n = s.Length;
        if (i >= n) return n;
        char ch = s[i];
        if (ch == '{' || ch == '[')
        {
            int depth = 0;
            bool inStr = false;
            for (; i < n; i++)
            {
                char c = s[i];
                if (inStr)
                {
                    if (c == '\\') i++;
                    else if (c == '"') inStr = false;
                }
                else
                {
                    if (c == '"') inStr = true;
                    else if (c == '{' || c == '[') depth++;
                    else if (c == '}' || c == ']')
                    {
                        depth--;
                        if (depth == 0) return i + 1;
                    }
                }
            }
            return n;
        }
        if (ch == '"')
        {
            i++;
            for (; i < n; i++)
            {
                if (s[i] == '\\') i++;
                else if (s[i] == '"') return i + 1;
            }
            return n;
        }
        while (i < n && s[i] != ',' && s[i] != '}' && s[i] != ']' && !char.IsWhiteSpace(s[i])) i++;
        return i;
    }

    private static string? ExtractJsonObjectEntryValue(string json, string key)
    {
        var range = FindJsonObjectEntryRange(json, key);
        return range is null ? null : json[range.Value.ValueStart..range.Value.ValueEnd];
    }

    private static void ReplaceJsonObjectEntry(string path, string key, string newValueJson)
    {
        var raw = File.ReadAllText(path, Encoding.UTF8);
        var range = FindJsonObjectEntryRange(raw, key);
        if (range is null)
            throw new InvalidDataException($"Entry '{key}' not found in {path}");
        var updated = string.Concat(raw.AsSpan(0, range.Value.ValueStart), newValueJson, raw.AsSpan(range.Value.ValueEnd));
        File.WriteAllText(path, updated, Encoding.UTF8);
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
