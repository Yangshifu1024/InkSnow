using System.Text;
using System.Text.Json;

namespace InkSnow.Shared.MapPaint;

public sealed class RegionMapEntry
{
    public string Image { get; set; } = string.Empty;
    public float[] Top { get; set; } = [0.5f, 0f];
    public float[] Right { get; set; } = [1f, 0.5f];
    public float[] Bottom { get; set; } = [0.5f, 1f];
    public float[] Left { get; set; } = [0f, 0.5f];
}

public sealed class BasemapMeta
{
    public int Width { get; set; }
    public int Height { get; set; }
    public float[] Top { get; set; } = [0f, 0f];
    public float[] Right { get; set; } = [0f, 0f];
    public float[] Bottom { get; set; } = [0f, 0f];
    public float[] Left { get; set; } = [0f, 0f];

    public RegionMapEntry ToRegionMapEntry(string resImagePath) => new()
    {
        Image = resImagePath,
        Top = [RoundUv(Top[0] / Width), RoundUv(Top[1] / Height)],
        Right = [RoundUv(Right[0] / Width), RoundUv(Right[1] / Height)],
        Bottom = [RoundUv(Bottom[0] / Width), RoundUv(Bottom[1] / Height)],
        Left = [RoundUv(Left[0] / Width), RoundUv(Left[1] / Height)],
    };

    private static float RoundUv(float v) => (float)System.Math.Round(v, 6);
}

public static class RegionMapIndex
{
    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
    };

    public static string GetIndexPath(string root) =>
        Path.Combine(root, "src/InkSnow.Client/assets/iso/ui/region_maps.json");

    public static SortedDictionary<string, RegionMapEntry> Load(string path)
    {
        if (!File.Exists(path))
            return new SortedDictionary<string, RegionMapEntry>(StringComparer.Ordinal);
        return Parse(File.ReadAllText(path, Encoding.UTF8));
    }

    public static SortedDictionary<string, RegionMapEntry> Parse(string json)
    {
        var dict = JsonSerializer.Deserialize<Dictionary<string, RegionMapEntry>>(json, JsonOpts) ?? [];
        var sorted = new SortedDictionary<string, RegionMapEntry>(StringComparer.Ordinal);
        foreach (var (k, v) in dict)
            sorted[k] = v;
        return sorted;
    }

    public static string Serialize(IDictionary<string, RegionMapEntry> entries)
    {
        var sorted = new SortedDictionary<string, RegionMapEntry>(StringComparer.Ordinal);
        foreach (var (k, v) in entries)
            sorted[k] = v;
        return JsonSerializer.Serialize(sorted, JsonOpts) + "\n";
    }

    public static void Save(string path, IDictionary<string, RegionMapEntry> entries)
    {
        var dir = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        File.WriteAllText(path, Serialize(entries), Encoding.UTF8);
    }

    public static void Upsert(string path, string mapId, RegionMapEntry entry)
    {
        var dict = Load(path);
        dict[mapId] = entry;
        Save(path, dict);
    }
}
