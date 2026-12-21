using System.Globalization;
using System.Text.Json;
using InkSnow.Shared.Math;

namespace InkSnow.Shared.MapPaint;

public enum PaintTerrainId : byte
{
    Grass = 0,
    Dirt = 1,
    Stone = 2,
    DeepWater = 3,
    ShallowWater = 4,
    DenseForest = 5,
    SparseForest = 6,
    Cliff = 7,
    Wall = 8,
    Exit = 9,
    GrassB = 10,
    GrassC = 11,
    SparseForestB = 12,
    SparseForestC = 13,
    DenseForestB = 14,
    DenseForestC = 15,
}

public sealed record PaintPaletteEntry(byte Id, string Name, string Hex)
{
    public (byte R, byte G, byte B) ToRgb() => PaintTerrain.ParseHexRgb(Hex);
}

public sealed class PaintPaletteFile
{
    public List<PaintPaletteEntry> Entries { get; set; } = [];
}

public sealed record PaletteDecodeError(int X, int Z, byte R, byte G, byte B, byte A);

public sealed record PaletteDecodeResult(
    byte[] Terrain,
    int TransparentCount,
    int ApproximateCount,
    List<PaletteDecodeError> Errors)
{
    public bool Ok => Errors.Count == 0;
}

public readonly record struct SplatPixel(byte R, byte G, byte B, byte A, byte Shade, byte GroundB = 0, byte GroundC = 0);

public static class PaintTerrain
{
    public const int ColorMatchTolerance = 40;
    public const byte AlphaThreshold = 128;

    public static readonly IReadOnlyList<PaintPaletteEntry> DefaultPalette =
    [
        new((byte)PaintTerrainId.Grass, "Grass", "#6abe30"),
        new((byte)PaintTerrainId.Dirt, "Dirt", "#a0522d"),
        new((byte)PaintTerrainId.Stone, "Stone", "#c0c0c0"),
        new((byte)PaintTerrainId.DeepWater, "DeepWater", "#3c8dd8"),
        new((byte)PaintTerrainId.ShallowWater, "ShallowWater", "#7fd0ff"),
        new((byte)PaintTerrainId.DenseForest, "DenseForest", "#1e6b2e"),
        new((byte)PaintTerrainId.SparseForest, "SparseForest", "#9bd36a"),
        new((byte)PaintTerrainId.Cliff, "Cliff", "#303030"),
        new((byte)PaintTerrainId.Wall, "Wall", "#7b2cbf"),
        new((byte)PaintTerrainId.Exit, "Exit", "#ff00ff"),
        new((byte)PaintTerrainId.GrassB, "GrassB", "#f0dc64"),
        new((byte)PaintTerrainId.GrassC, "GrassC", "#ffbee6"),
        new((byte)PaintTerrainId.SparseForestB, "SparseForestB", "#f08c1e"),
        new((byte)PaintTerrainId.SparseForestC, "SparseForestC", "#e664a0"),
        new((byte)PaintTerrainId.DenseForestB, "DenseForestB", "#821414"),
        new((byte)PaintTerrainId.DenseForestC, "DenseForestC", "#5a1e6e"),
    ];

    public static byte BaseFamily(byte terrainId) => (PaintTerrainId)terrainId switch
    {
        PaintTerrainId.GrassB or PaintTerrainId.GrassC => (byte)PaintTerrainId.Grass,
        PaintTerrainId.SparseForestB or PaintTerrainId.SparseForestC => (byte)PaintTerrainId.SparseForest,
        PaintTerrainId.DenseForestB or PaintTerrainId.DenseForestC => (byte)PaintTerrainId.DenseForest,
        _ => terrainId,
    };

    /// <summary>0 = base, 1 = B variant, 2 = C variant.</summary>
    public static byte Variant(byte terrainId) => (PaintTerrainId)terrainId switch
    {
        PaintTerrainId.GrassB or PaintTerrainId.SparseForestB or PaintTerrainId.DenseForestB => 1,
        PaintTerrainId.GrassC or PaintTerrainId.SparseForestC or PaintTerrainId.DenseForestC => 2,
        _ => 0,
    };

    public static bool IsGrassFamily(byte terrainId) => BaseFamily(terrainId) == (byte)PaintTerrainId.Grass;
    public static bool IsSparseFamily(byte terrainId) => BaseFamily(terrainId) == (byte)PaintTerrainId.SparseForest;
    public static bool IsDenseFamily(byte terrainId) => BaseFamily(terrainId) == (byte)PaintTerrainId.DenseForest;

    public static byte GetCollisionFlag(byte terrainId) => (PaintTerrainId)BaseFamily(terrainId) switch
    {
        PaintTerrainId.Grass => IsoCellFlag.Walkable,
        PaintTerrainId.Dirt => IsoCellFlag.Walkable,
        PaintTerrainId.Stone => IsoCellFlag.Walkable,
        PaintTerrainId.DeepWater => IsoCellFlag.Blocked,
        PaintTerrainId.ShallowWater => IsoCellFlag.Water,
        PaintTerrainId.DenseForest => IsoCellFlag.Blocked,
        PaintTerrainId.SparseForest => IsoCellFlag.Walkable,
        PaintTerrainId.Cliff => IsoCellFlag.LosBlocked,
        PaintTerrainId.Wall => IsoCellFlag.LosBlocked,
        PaintTerrainId.Exit => IsoCellFlag.Walkable,
        _ => IsoCellFlag.Walkable,
    };

    public static SplatPixel GetSplatPixel(byte terrainId)
    {
        byte baseId = BaseFamily(terrainId);
        byte variant = Variant(terrainId);
        var p = (PaintTerrainId)baseId switch
        {
            PaintTerrainId.Grass => new SplatPixel(255, 0, 0, 0, 0),
            PaintTerrainId.Dirt => new SplatPixel(0, 255, 0, 0, 0),
            PaintTerrainId.Stone => new SplatPixel(0, 0, 255, 0, 0),
            PaintTerrainId.DeepWater => new SplatPixel(0, 0, 0, 255, 0),
            PaintTerrainId.ShallowWater => new SplatPixel(115, 0, 0, 140, 0),
            PaintTerrainId.DenseForest => new SplatPixel(255, 0, 0, 0, 255),
            PaintTerrainId.SparseForest => new SplatPixel(255, 0, 0, 0, 115),
            PaintTerrainId.Cliff => new SplatPixel(0, 0, 255, 0, 77),
            PaintTerrainId.Wall => new SplatPixel(0, 0, 255, 0, 0),
            PaintTerrainId.Exit => new SplatPixel(0, 255, 0, 0, 0),
            _ => new SplatPixel(255, 0, 0, 0, 0),
        };
        if (variant == 1) return new SplatPixel(0, 0, 0, 0, p.Shade, 255, 0);
        if (variant == 2) return new SplatPixel(0, 0, 0, 0, p.Shade, 0, 255);
        return p;
    }

    public static (byte R, byte G, byte B) GetColorForId(byte terrainId, IReadOnlyList<PaintPaletteEntry>? palette = null)
    {
        var list = palette ?? DefaultPalette;
        foreach (var e in list)
        {
            if (e.Id == terrainId) return e.ToRgb();
        }
        return (106, 190, 48);
    }

    public static (byte R, byte G, byte B) ParseHexRgb(string hex)
    {
        var s = hex.AsSpan().Trim();
        if (s.StartsWith("#")) s = s[1..];
        if (s.Length != 6)
            throw new FormatException($"Expected 6-digit hex color, got '{hex}'.");
        byte r = byte.Parse(s[..2], NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        byte g = byte.Parse(s[2..4], NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        byte b = byte.Parse(s[4..6], NumberStyles.HexNumber, CultureInfo.InvariantCulture);
        return (r, g, b);
    }

    public static IReadOnlyList<PaintPaletteEntry> LoadPalette(string? paletteJsonPath)
    {
        if (string.IsNullOrEmpty(paletteJsonPath) || !File.Exists(paletteJsonPath))
            return DefaultPalette;
        var raw = File.ReadAllText(paletteJsonPath);
        var opts = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };
        var parsed = JsonSerializer.Deserialize<PaintPaletteFile>(raw, opts);
        if (parsed?.Entries is { Count: > 0 })
            return parsed.Entries.OrderBy(e => e.Id).ToList();
        return DefaultPalette;
    }

    public static byte[] BuildSplatRgba(byte[] terrainGrid)
    {
        var rgba = new byte[terrainGrid.Length * 4];
        for (int i = 0; i < terrainGrid.Length; i++)
        {
            var p = GetSplatPixel(terrainGrid[i]);
            int o = i * 4;
            rgba[o] = p.R;
            rgba[o + 1] = p.G;
            rgba[o + 2] = p.B;
            rgba[o + 3] = p.A;
        }
        return rgba;
    }

    public static byte[] BuildSplat2Rgba(byte[] terrainGrid)
    {
        var rgba = new byte[terrainGrid.Length * 4];
        for (int i = 0; i < terrainGrid.Length; i++)
        {
            var p = GetSplatPixel(terrainGrid[i]);
            int o = i * 4;
            rgba[o] = p.GroundB;
            rgba[o + 1] = p.GroundC;
            rgba[o + 2] = 0;
            rgba[o + 3] = 0;
        }
        return rgba;
    }

    public static byte[] BuildShadeL8(byte[] terrainGrid)
    {
        var shade = new byte[terrainGrid.Length];
        for (int i = 0; i < terrainGrid.Length; i++)
            shade[i] = GetSplatPixel(terrainGrid[i]).Shade;
        return shade;
    }

    public static PaletteDecodeResult DecodeRgba(
        ReadOnlySpan<byte> rgba,
        int width,
        int height,
        IReadOnlyList<PaintPaletteEntry>? palette = null,
        int maxErrors = 10)
    {
        if (rgba.Length != width * height * 4)
            throw new ArgumentException($"RGBA buffer length {rgba.Length} does not match {width}x{height}x4.");

        var entries = (palette ?? DefaultPalette).ToArray();
        var colors = new (byte Id, int R, int G, int B)[entries.Length];
        for (int i = 0; i < entries.Length; i++)
        {
            var (er, eg, eb) = entries[i].ToRgb();
            colors[i] = (entries[i].Id, er, eg, eb);
        }

        int tolSq = ColorMatchTolerance * ColorMatchTolerance;
        var terrain = new byte[width * height];
        int transparent = 0;
        int approximate = 0;
        var errors = new List<PaletteDecodeError>(maxErrors);

        for (int z = 0; z < height; z++)
        {
            int row = z * width;
            for (int x = 0; x < width; x++)
            {
                int idx = row + x;
                int o = idx * 4;
                byte r = rgba[o];
                byte g = rgba[o + 1];
                byte b = rgba[o + 2];
                byte a = rgba[o + 3];

                if (a < AlphaThreshold)
                {
                    terrain[idx] = (byte)PaintTerrainId.Grass;
                    transparent++;
                    continue;
                }

                bool exact = false;
                byte bestId = 0;
                int bestDistSq = int.MaxValue;
                for (int c = 0; c < colors.Length; c++)
                {
                    int dr = r - colors[c].R;
                    int dg = g - colors[c].G;
                    int db = b - colors[c].B;
                    int dSq = dr * dr + dg * dg + db * db;
                    if (dSq == 0)
                    {
                        bestId = colors[c].Id;
                        bestDistSq = 0;
                        exact = true;
                        break;
                    }
                    if (dSq < bestDistSq)
                    {
                        bestDistSq = dSq;
                        bestId = colors[c].Id;
                    }
                }

                if (exact)
                {
                    terrain[idx] = bestId;
                }
                else if (bestDistSq <= tolSq)
                {
                    terrain[idx] = bestId;
                    approximate++;
                }
                else
                {
                    terrain[idx] = (byte)PaintTerrainId.Grass;
                    if (errors.Count < maxErrors)
                        errors.Add(new PaletteDecodeError(x, z, r, g, b, a));
                }
            }
        }

        return new PaletteDecodeResult(terrain, transparent, approximate, errors);
    }

    public static byte[] EncodeTerrainToRgba(byte[] terrain, IReadOnlyList<PaintPaletteEntry>? palette = null)
    {
        var entries = (palette ?? DefaultPalette).ToArray();
        var lookup = new (byte R, byte G, byte B)[16];
        for (int i = 0; i < lookup.Length; i++) lookup[i] = (106, 190, 48);
        foreach (var e in entries)
        {
            if (e.Id < lookup.Length) lookup[e.Id] = e.ToRgb();
        }

        var rgba = new byte[terrain.Length * 4];
        for (int i = 0; i < terrain.Length; i++)
        {
            byte id = terrain[i];
            var (r, g, b) = id < lookup.Length ? lookup[id] : ((byte)106, (byte)190, (byte)48);
            int o = i * 4;
            rgba[o] = r;
            rgba[o + 1] = g;
            rgba[o + 2] = b;
            rgba[o + 3] = 255;
        }
        return rgba;
    }
}
