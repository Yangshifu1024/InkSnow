using System.Text;
using System.Text.Json;
using InkSnow.Shared.Data;

namespace InkSnow.Shared.MapPaint;

public static class MapBakeWriter
{
    public static readonly JsonSerializerOptions PrettyJsonOpts = new(GameDataCatalog.JsonOpts)
    {
        WriteIndented = true,
    };

    public static string SerializeManual(ManualSpec manual) =>
        JsonSerializer.Serialize(manual, PrettyJsonOpts) + "\n";

    public static string SerializeBiome(BiomeSpec biome) =>
        JsonSerializer.Serialize(biome, PrettyJsonOpts) + "\n";

    public static ManualSpec LoadManual(string path) =>
        JsonSerializer.Deserialize<ManualSpec>(File.ReadAllText(path, Encoding.UTF8), GameDataCatalog.JsonOpts)
        ?? throw new InvalidDataException($"Invalid {path}");

    public static BiomeSpec LoadBiome(string path) =>
        JsonSerializer.Deserialize<BiomeSpec>(File.ReadAllText(path, Encoding.UTF8), GameDataCatalog.JsonOpts)
        ?? throw new InvalidDataException($"Invalid {path}");

    public static BakeResult? BakeFromSources(
        string root,
        string mapId,
        byte[] layoutRgba,
        int width,
        int height,
        IReadOnlyList<PaintPaletteEntry> palette,
        GameDataCatalog catalog,
        out byte[]? terrain,
        out List<string> errors)
    {
        errors = [];
        terrain = null;
        var mapSrcDir = Path.Combine(root, "assets/maps_src", mapId);
        var biomePath = Path.Combine(mapSrcDir, "biome.json");
        var manualPath = Path.Combine(mapSrcDir, "manual.json");
        if (!File.Exists(biomePath)) { errors.Add($"Missing {biomePath}"); return null; }
        if (!File.Exists(manualPath)) { errors.Add($"Missing {manualPath}"); return null; }

        var biome = LoadBiome(biomePath);
        var manual = LoadManual(manualPath);
        return BakeFromSpecs(mapId, layoutRgba, width, height, palette, biome, manual, catalog, out terrain, out errors);
    }

    public static BakeResult? BakeFromSpecs(
        string mapId,
        byte[] layoutRgba,
        int width,
        int height,
        IReadOnlyList<PaintPaletteEntry> palette,
        BiomeSpec biome,
        ManualSpec manual,
        GameDataCatalog catalog,
        out byte[]? terrain,
        out List<string> errors)
    {
        errors = [];
        terrain = null;

        var mapCfg = catalog.Maps.TryGetValue(mapId, out var mc) ? mc : null;
        int expectedDim = catalog.IsoMaps.TryGetValue(mapId, out var seed) ? seed.GridDim : 320;
        double cellSize = seed?.CellSize ?? GameConstants.IsoDefaultCellSize;
        double halfExtent = mapCfg?.HalfExtent ?? seed?.HalfExtent ?? 320.0;

        if (width != expectedDim || height != expectedDim)
        {
            errors.Add($"layout.png size {width}x{height} does not match expected GridDim {expectedDim}x{expectedDim}.");
            return null;
        }

        var decoded = PaintTerrain.DecodeRgba(layoutRgba, width, height, palette);
        if (!decoded.Ok)
        {
            foreach (var err in decoded.Errors)
                errors.Add($"Invalid palette color at ({err.X},{err.Z}): rgba({err.R},{err.G},{err.B},{err.A})");
            return null;
        }

        terrain = decoded.Terrain;
        var bake = MapBaker.Bake(new BakeInput(mapId, expectedDim, cellSize, halfExtent, decoded.Terrain, biome, manual, catalog));
        if (decoded.TransparentCount > 0)
            bake.Report.Warnings.Add($"layout.png contained {decoded.TransparentCount} transparent pixels (treated as Grass).");
        if (decoded.ApproximateCount > 0)
            bake.Report.Warnings.Add($"layout.png contained {decoded.ApproximateCount} approximate-match pixels.");

        return bake;
    }

    public static void WriteOutputs(string root, string mapId, IsoMapData data)
    {
        var compactJson = JsonSerializer.Serialize(data, GameDataCatalog.JsonOpts);
        var clientMapPath = Path.Combine(root, "src/InkSnow.Client/assets/iso/maps", $"{mapId}.json");
        var compiledMapPath = Path.Combine(root, "data/compiled/maps", $"{mapId}.json");
        var seedsPath = Path.Combine(root, "data/compiled/iso_map_seeds.json");

        File.WriteAllText(clientMapPath, compactJson, Encoding.UTF8);
        File.WriteAllText(compiledMapPath, compactJson, Encoding.UTF8);
        ReplaceJsonObjectEntry(seedsPath, mapId, compactJson);
    }

    public static List<string> CheckOutputs(string root, string mapId, IsoMapData expectedData)
    {
        var errors = new List<string>();
        var expected = JsonSerializer.Serialize(expectedData, GameDataCatalog.JsonOpts);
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
        return errors;
    }

    public static (int ValueStart, int ValueEnd)? FindJsonObjectEntryRange(string json, string key)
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

    public static int SkipJsonValue(string s, int start)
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

    public static string? ExtractJsonObjectEntryValue(string json, string key)
    {
        var range = FindJsonObjectEntryRange(json, key);
        return range is null ? null : json[range.Value.ValueStart..range.Value.ValueEnd];
    }

    public static string ReplaceJsonObjectEntryText(string raw, string key, string newValueJson)
    {
        var range = FindJsonObjectEntryRange(raw, key);
        if (range is null)
            throw new InvalidDataException($"Entry '{key}' not found in JSON object.");
        return string.Concat(raw.AsSpan(0, range.Value.ValueStart), newValueJson, raw.AsSpan(range.Value.ValueEnd));
    }

    public static void ReplaceJsonObjectEntry(string path, string key, string newValueJson)
    {
        var raw = File.ReadAllText(path, Encoding.UTF8);
        var updated = ReplaceJsonObjectEntryText(raw, key, newValueJson);
        File.WriteAllText(path, updated, Encoding.UTF8);
    }
}
