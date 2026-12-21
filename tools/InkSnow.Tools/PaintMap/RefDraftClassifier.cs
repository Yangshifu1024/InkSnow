using InkSnow.Shared.MapPaint;

namespace InkSnow.Tools.PaintMap;

internal static class RefDraftClassifier
{
    public static byte[] ClassifyRgba(ReadOnlySpan<byte> rgba, int width, int height, byte[]? existingLayout = null)
    {
        int total = width * height;
        var grid = new byte[total];

        for (int i = 0; i < total; i++)
        {
            int o = i * 4;
            var (h, s, v) = RgbToHsv(rgba[o], rgba[o + 1], rgba[o + 2]);
            grid[i] = ClassifyPixel(h, s, v);
        }

        // Two passes of 5x5 mode filtering for denoising
        for (int pass = 0; pass < 2; pass++)
        {
            grid = ModeFilter5x5(grid, width, height);
        }

        // Preserve existing Wall and Exit pixels when layout.png already exists
        if (existingLayout is not null && existingLayout.Length == total)
        {
            for (int i = 0; i < total; i++)
            {
                byte t = existingLayout[i];
                if (t == (byte)PaintTerrainId.Wall || t == (byte)PaintTerrainId.Exit)
                    grid[i] = t;
            }
        }

        return grid;
    }

    private static byte ClassifyPixel(float h, float s, float v)
    {
        // Water (cyan-green watercolor creeks/ponds through blue)
        if (h >= 158f && h <= 245f && s > 0.18f && v > 0.35f)
            return v > 0.74f && s < 0.45f ? (byte)PaintTerrainId.ShallowWater : (byte)PaintTerrainId.DeepWater;

        // Neutral gray/white/dark -> Stone or Cliff
        if (s < 0.12f)
            return v < 0.35f ? (byte)PaintTerrainId.Cliff : (byte)PaintTerrainId.Stone;

        // Peach blossom pink (SparseForestC)
        if ((h >= 330f || h <= 12f) && s >= 0.15f && s <= 0.65f && v > 0.6f)
            return (byte)PaintTerrainId.SparseForestC;

        // Red maple / orange autumn foliage (SparseForestB)
        if (h >= 0f && h <= 40f && s > 0.55f && v > 0.45f)
            return (byte)PaintTerrainId.SparseForestB;

        // Golden yellow (GrassB)
        if (h >= 40f && h <= 60f && s > 0.45f && v > 0.55f)
            return (byte)PaintTerrainId.GrassB;

        // Dirt / beige path / earth mound
        if (h >= 20f && h <= 48f && s >= 0.2f && s <= 0.55f && v >= 0.45f && v <= 0.85f)
            return (byte)PaintTerrainId.Dirt;

        // Greens: DenseForest, SparseForest, Grass
        if (h >= 60f && h < 158f)
        {
            if (v < 0.38f) return (byte)PaintTerrainId.DenseForest;
            if (s < 0.45f && v > 0.72f) return (byte)PaintTerrainId.SparseForest;
            return (byte)PaintTerrainId.Grass;
        }

        return (byte)PaintTerrainId.Grass;
    }

    private static byte[] ModeFilter5x5(byte[] src, int width, int height)
    {
        var dst = new byte[src.Length];
        Span<int> counts = stackalloc int[16];

        for (int z = 0; z < height; z++)
        {
            int z0 = Math.Max(0, z - 2);
            int z1 = Math.Min(height - 1, z + 2);
            for (int x = 0; x < width; x++)
            {
                counts.Clear();
                int x0 = Math.Max(0, x - 2);
                int x1 = Math.Min(width - 1, x + 2);
                for (int nz = z0; nz <= z1; nz++)
                {
                    int row = nz * width;
                    for (int nx = x0; nx <= x1; nx++)
                    {
                        byte v = src[row + nx];
                        if (v < 16) counts[v]++;
                    }
                }
                byte best = src[z * width + x];
                int bestCount = -1;
                for (int c = 0; c < 16; c++)
                {
                    if (counts[c] > bestCount)
                    {
                        bestCount = counts[c];
                        best = (byte)c;
                    }
                }
                dst[z * width + x] = best;
            }
        }
        return dst;
    }

    private static (float H, float S, float V) RgbToHsv(byte rByte, byte gByte, byte bByte)
    {
        float r = rByte / 255f;
        float g = gByte / 255f;
        float b = bByte / 255f;
        float max = MathF.Max(r, MathF.Max(g, b));
        float min = MathF.Min(r, MathF.Min(g, b));
        float delta = max - min;

        float h = 0f;
        if (delta > 1e-6f)
        {
            if (max == r) h = 60f * (((g - b) / delta) % 6f);
            else if (max == g) h = 60f * (((b - r) / delta) + 2f);
            else h = 60f * (((r - g) / delta) + 4f);
            if (h < 0f) h += 360f;
        }
        float s = max > 1e-6f ? delta / max : 0f;
        return (h, s, max);
    }

    public static void PrintStats(byte[] grid, IReadOnlyList<PaintPaletteEntry> palette)
    {
        var counts = new int[16];
        foreach (byte v in grid)
        {
            if (v < 16) counts[v]++;
        }
        double total = grid.Length;
        Console.WriteLine("[paint-map --draft-from-ref] Terrain distribution:");
        foreach (var e in palette)
        {
            if (e.Id >= 16 || counts[e.Id] == 0) continue;
            Console.WriteLine($"  {e.Name,-14} ({e.Hex}): {counts[e.Id],6} px ({counts[e.Id] * 100.0 / total:F1}%)");
        }
    }
}
