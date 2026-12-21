using System.Text.Json;
using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;
using SkiaSharp;

namespace InkSnow.Tools.PaintMap;

internal static class RegionMapRenderer
{
    private const int OutW = 2048;
    private const int OutH = 1024;
    // 4% inset diamond
    private static readonly (float X, float Y) Top = (1024f, 41f);
    private static readonly (float X, float Y) Right = (1966f, 512f);
    private static readonly (float X, float Y) Bottom = (1024f, 983f);
    private static readonly (float X, float Y) Left = (82f, 512f);

    private static (byte R, byte G, byte B) GetSoftColor(byte terrainId, (byte R, byte G, byte B) themeGround)
    {
        byte baseId = PaintTerrain.BaseFamily(terrainId);
        byte variant = PaintTerrain.Variant(terrainId);
        var (r, g, b) = (PaintTerrainId)baseId switch
        {
            PaintTerrainId.Grass => themeGround,
            PaintTerrainId.Dirt => ((byte)0xc9, (byte)0xa4, (byte)0x6a),
            PaintTerrainId.Stone => ((byte)0xd8, (byte)0xd2, (byte)0xc4),
            PaintTerrainId.DeepWater => ((byte)0x6f, (byte)0xb3, (byte)0xd2),
            PaintTerrainId.ShallowWater => ((byte)0xa9, (byte)0xd8, (byte)0xe6),
            PaintTerrainId.DenseForest => ((byte)(themeGround.R * 0.58), (byte)(themeGround.G * 0.68), (byte)(themeGround.B * 0.58)),
            PaintTerrainId.SparseForest => ((byte)(themeGround.R * 0.88), (byte)(themeGround.G * 0.94), (byte)(themeGround.B * 0.86)),
            PaintTerrainId.Cliff => ((byte)0x8a, (byte)0x7f, (byte)0x72),
            PaintTerrainId.Wall => ((byte)0x9a, (byte)0x8f, (byte)0x86),
            PaintTerrainId.Exit => ((byte)0xc9, (byte)0xa4, (byte)0x6a),
            _ => themeGround,
        };
        if (variant == 1) // B warm autumn tint
        {
            r = (byte)Math.Clamp(r + 38, 0, 255);
            g = (byte)Math.Clamp(g - 8, 0, 255);
            b = (byte)Math.Clamp(b - 28, 0, 255);
        }
        else if (variant == 2) // C blossom pink tint
        {
            r = (byte)Math.Clamp(r + 42, 0, 255);
            g = (byte)Math.Clamp(g - 18, 0, 255);
            b = (byte)Math.Clamp(b + 28, 0, 255);
        }
        return (r, g, b);
    }

    private static (byte R, byte G, byte B) ParseThemeSoftGround(string? hex)
    {
        try
        {
            var (r, g, b) = PaintTerrain.ParseHexRgb(string.IsNullOrEmpty(hex) ? "#9cc47a" : hex);
            // Mix 28% toward warm parchment #ebe4d6 for soft watercolor tone
            return ((byte)(r * 0.72 + 0xeb * 0.28), (byte)(g * 0.72 + 0xe4 * 0.28), (byte)(b * 0.72 + 0xd6 * 0.28));
        }
        catch
        {
            return (0x9c, 0xc4, 0x7a);
        }
    }

    private static (byte R, byte G, byte B)[] BuildSoftGrid(byte[] terrain, int dim, (byte R, byte G, byte B) themeGround)
    {
        var raw = new (byte R, byte G, byte B)[dim * dim];
        for (int i = 0; i < terrain.Length; i++)
            raw[i] = GetSoftColor(terrain[i], themeGround);

        // 2 passes of 3x3 box blur for gentle watercolor edges
        var cur = raw;
        for (int pass = 0; pass < 2; pass++)
        {
            var blurred = new (byte R, byte G, byte B)[dim * dim];
            for (int z = 0; z < dim; z++)
            {
                int z0 = Math.Max(0, z - 1);
                int z1 = Math.Min(dim - 1, z + 1);
                for (int x = 0; x < dim; x++)
                {
                    int x0 = Math.Max(0, x - 1);
                    int x1 = Math.Min(dim - 1, x + 1);
                    int sr = 0, sg = 0, sb = 0, cnt = 0;
                    for (int nz = z0; nz <= z1; nz++)
                    {
                        int row = nz * dim;
                        for (int nx = x0; nx <= x1; nx++)
                        {
                            var c = cur[row + nx];
                            sr += c.R;
                            sg += c.G;
                            sb += c.B;
                            cnt++;
                        }
                    }
                    blurred[z * dim + x] = ((byte)(sr / cnt), (byte)(sg / cnt), (byte)(sb / cnt));
                }
            }
            cur = blurred;
        }
        return cur;
    }

    private static Dictionary<string, (string Path, float WorldUnitsWidth)> LoadManifest(string jsonPath, string assetDir)
    {
        var result = new Dictionary<string, (string, float)>(StringComparer.Ordinal);
        if (!File.Exists(jsonPath)) return result;
        using var doc = JsonDocument.Parse(File.ReadAllText(jsonPath));
        foreach (var p in doc.RootElement.EnumerateObject())
        {
            var img = p.Value.TryGetProperty("image", out var ip) ? ip.GetString() : null;
            float w = p.Value.TryGetProperty("worldUnitsWidth", out var wp) ? wp.GetSingle() : 4.0f;
            if (!string.IsNullOrEmpty(img))
            {
                var file = Path.GetFileName(img);
                result[p.Name] = (Path.Combine(assetDir, file), w);
            }
        }
        return result;
    }

    public static void Render(string root, string mapId)
    {
        var mapsSrcDir = Path.Combine(root, "assets/maps_src");
        var mapSrcDir = Path.Combine(mapsSrcDir, mapId);
        var layoutPath = Path.Combine(mapSrcDir, "layout.png");
        var palette = PaintTerrain.LoadPalette(Path.Combine(mapsSrcDir, "palette.json"));

        var runtimeMapPath = Path.Combine(root, "src/InkSnow.Client/assets/iso/maps", $"{mapId}.json");
        var mapData = JsonSerializer.Deserialize<IsoMapData>(File.ReadAllText(runtimeMapPath), GameDataCatalog.JsonOpts)
                      ?? throw new InvalidDataException($"Invalid runtime map JSON: {runtimeMapPath}");

        int dim = mapData.GridDim;
        double halfExtent = mapData.HalfExtent;
        byte[] terrain;
        if (File.Exists(layoutPath))
        {
            var (lw, lh, lrgba) = PaintMapImageIo.LoadRgba(layoutPath);
            var dec = PaintTerrain.DecodeRgba(lrgba, lw, lh, palette);
            terrain = dec.Terrain;
            dim = lw;
        }
        else
        {
            var (imported, _, _) = LegacyMapImporter.Import(root, mapId);
            terrain = imported;
        }

        var themeGround = ParseThemeSoftGround(mapData.Theme?.GroundHex);
        var softGrid = BuildSoftGrid(terrain, dim, themeGround);
        var info = new SKImageInfo(OutW, OutH, SKColorType.Rgba8888, SKAlphaType.Premul);
        using var surface = SKSurface.Create(info);
        var canvas = surface.Canvas;

        // 1. Xuan paper background (stretched smoothly to avoid tiling seams)
        var paperPath = Path.Combine(root, "src/InkSnow.Client/assets/iso/ui/xuan_paper_map_bg.png");
        if (File.Exists(paperPath))
        {
            using var paperBmp = SKBitmap.Decode(paperPath);
            if (paperBmp is not null)
            {
                using var bgPaint = new SKPaint { IsAntialias = true };
                canvas.DrawBitmap(paperBmp, SKRect.Create(0, 0, OutW, OutH), bgPaint);
            }
            else
            {
                canvas.Clear(new SKColor(0xef, 0xe6, 0xd2));
            }
        }
        else
        {
            canvas.Clear(new SKColor(0xef, 0xe6, 0xd2));
        }

        // 2. Bilinear projected watercolor diamond + soft blurred ink contour
        float halfSpanW = (Right.X - Left.X) * 0.5f;
        float halfSpanH = (Bottom.Y - Top.Y) * 0.5f;
        float cx = (Left.X + Right.X) * 0.5f;
        float cy = (Top.Y + Bottom.Y) * 0.5f;

        var waterMask = new float[dim * dim];
        var cliffMask = new float[dim * dim];
        for (int i = 0; i < terrain.Length; i++)
        {
            var t = (PaintTerrainId)terrain[i];
            if (t is PaintTerrainId.DeepWater or PaintTerrainId.ShallowWater) waterMask[i] = 1f;
            else if (t == PaintTerrainId.Cliff) cliffMask[i] = 1f;
        }

        static float SampleBilinear(float[] mask, int dim, float fx, float fz)
        {
            int x0 = Math.Clamp((int)fx, 0, dim - 1);
            int z0 = Math.Clamp((int)fz, 0, dim - 1);
            int x1 = Math.Min(x0 + 1, dim - 1);
            int z1 = Math.Min(z0 + 1, dim - 1);
            float tx = fx - x0;
            float tz = fz - z0;
            float top = mask[z0 * dim + x0] * (1 - tx) + mask[z0 * dim + x1] * tx;
            float bot = mask[z1 * dim + x0] * (1 - tx) + mask[z1 * dim + x1] * tx;
            return top * (1 - tz) + bot * tz;
        }

        using var terrBmp = new SKBitmap(new SKImageInfo(OutW, OutH, SKColorType.Rgba8888, SKAlphaType.Unpremul));
        var pixels = new SKColor[OutW * OutH];

        for (int py = (int)Top.Y; py <= (int)Bottom.Y; py++)
        {
            float dy = (py + 0.5f - cy) / halfSpanH; // -1..1
            int row = py * OutW;
            for (int px = (int)Left.X; px <= (int)Right.X; px++)
            {
                float dx = (px + 0.5f - cx) / halfSpanW; // -1..1
                float u = 0.5f * (dx + dy + 1f);
                float v = 0.5f * (dy - dx + 1f);
                if (u < 0f || u >= 1f || v < 0f || v >= 1f) continue;

                float fx = u * (dim - 1);
                float fz = v * (dim - 1);
                int x0 = Math.Clamp((int)fx, 0, dim - 1);
                int z0 = Math.Clamp((int)fz, 0, dim - 1);
                int x1 = Math.Min(x0 + 1, dim - 1);
                int z1 = Math.Min(z0 + 1, dim - 1);
                float tx = fx - x0;
                float tz = fz - z0;

                var c00 = softGrid[z0 * dim + x0];
                var c10 = softGrid[z0 * dim + x1];
                var c01 = softGrid[z1 * dim + x0];
                var c11 = softGrid[z1 * dim + x1];

                float r = (c00.R * (1 - tx) + c10.R * tx) * (1 - tz) + (c01.R * (1 - tx) + c11.R * tx) * tz;
                float g = (c00.G * (1 - tx) + c10.G * tx) * (1 - tz) + (c01.G * (1 - tx) + c11.G * tx) * tz;
                float b = (c00.B * (1 - tx) + c10.B * tx) * (1 - tz) + (c01.B * (1 - tx) + c11.B * tx) * tz;

                float wm = SampleBilinear(waterMask, dim, fx, fz);
                float cm = SampleBilinear(cliffMask, dim, fx, fz);
                float ink = MathF.Max(
                    wm > 0.15f && wm < 0.85f ? 1f - MathF.Abs(wm - 0.5f) / 0.35f : 0f,
                    cm > 0.15f && cm < 0.85f ? 1f - MathF.Abs(cm - 0.5f) / 0.35f : 0f) * 0.42f;
                if (ink > 0f)
                {
                    r = r * (1f - ink) + 0x3a * ink;
                    g = g * (1f - ink) + 0x3a * ink;
                    b = b * (1f - ink) + 0x3a * ink;
                }

                pixels[row + px] = new SKColor((byte)Math.Clamp(r, 0, 255), (byte)Math.Clamp(g, 0, 255), (byte)Math.Clamp(b, 0, 255), 245);
            }
        }
        terrBmp.Pixels = pixels;
        canvas.DrawBitmap(terrBmp, 0, 0);

        // Soft ink border around the whole diamond
        using var borderPaint = new SKPaint
        {
            Style = SKPaintStyle.Stroke,
            StrokeWidth = 2.0f,
            Color = new SKColor(0x3a, 0x3a, 0x3a, 140),
            IsAntialias = true,
        };
        using var borderPath = new SKPath();
        borderPath.MoveTo(Top.X, Top.Y);
        borderPath.LineTo(Right.X, Right.Y);
        borderPath.LineTo(Bottom.X, Bottom.Y);
        borderPath.LineTo(Left.X, Left.Y);
        borderPath.Close();

        // 3. Draw trees & sprites clipped strictly inside the diamond
        canvas.Save();
        canvas.ClipPath(borderPath, SKClipOperation.Intersect, true);

        var uiBuildingsDir = Path.Combine(root, "src/InkSnow.Client/assets/iso/buildings");
        var uiLandmarksDir = Path.Combine(root, "src/InkSnow.Client/assets/iso/landmarks");
        var buildings = LoadManifest(Path.Combine(uiBuildingsDir, "buildings_manifest.json"), uiBuildingsDir);
        var landmarks = LoadManifest(Path.Combine(uiLandmarksDir, "landmarks_manifest.json"), uiLandmarksDir);
        var spriteCache = new Dictionary<string, SKBitmap?>(StringComparer.Ordinal);

        float pxPerMeter = halfSpanW / (float)(2.0 * halfExtent);
        SKPoint WorldToPx(double wx, double wz)
        {
            float dx = (float)((wx - wz) / (2.0 * halfExtent));
            float dy = (float)((wx + wz) / (2.0 * halfExtent));
            return new SKPoint(cx + dx * halfSpanW, cy + dy * halfSpanH);
        }

        using var treePaint = new SKPaint { Style = SKPaintStyle.Fill, Color = new SKColor(0x2d, 0x52, 0x2d, 150), IsAntialias = true };
        foreach (var prop in mapData.Props)
        {
            if (MapBaker.IsTreeProp(prop))
            {
                var pt = WorldToPx(prop.X, prop.Z);
                canvas.DrawCircle(pt.X, pt.Y, 3.2f, treePaint);
            }
        }

        // Depth-sort buildings/landmarks inside map interior (skip far outer mountain backdrops)
        double innerLimit = halfExtent * 0.92;
        var majorProps = mapData.Props
            .Where(p => p.Kind is "building" or "terrain_landmark" or "gate" && Math.Abs(p.X) <= innerLimit && Math.Abs(p.Z) <= innerLimit)
            .Select(p => (Prop: p, Pt: WorldToPx(p.X, p.Z)))
            .OrderBy(x => x.Pt.Y)
            .ToList();

        using var spritePaint = new SKPaint { IsAntialias = true };
        foreach (var (prop, pt) in majorProps)
        {
            var key = prop.AssetKey ?? prop.Kind;
            (string Path, float WorldUnitsWidth) meta = default;
            bool found = buildings.TryGetValue(key, out meta) || landmarks.TryGetValue(key, out meta);
            if (!found || !File.Exists(meta.Path)) continue;

            if (!spriteCache.TryGetValue(meta.Path, out var bmp))
            {
                bmp = SKBitmap.Decode(meta.Path);
                spriteCache[meta.Path] = bmp;
            }
            if (bmp is null || bmp.Width <= 0) continue;

            float targetW = Math.Max(10f, meta.WorldUnitsWidth * pxPerMeter * 1.6f);
            float targetH = targetW * bmp.Height / bmp.Width;
            var dst = SKRect.Create(pt.X - targetW * 0.5f, pt.Y - targetH * 0.92f, targetW, targetH);
            canvas.DrawBitmap(bmp, dst, spritePaint);
        }

        canvas.Restore();
        canvas.DrawPath(borderPath, borderPaint);

        foreach (var kv in spriteCache)
            kv.Value?.Dispose();

        // Save image & upsert region_maps.json
        var regionFile = $"{mapId}_region.png";
        var regionDst = Path.Combine(root, "src/InkSnow.Client/assets/iso/ui", regionFile);
        var outDir = Path.GetDirectoryName(regionDst);
        if (!string.IsNullOrEmpty(outDir)) Directory.CreateDirectory(outDir);
        using (var img = surface.Snapshot())
        using (var data = img.Encode(SKEncodedImageFormat.Png, 100))
        using (var fs = File.Create(regionDst))
        {
            data.SaveTo(fs);
        }

        var basemapMeta = new BasemapMeta
        {
            Width = OutW,
            Height = OutH,
            Top = [Top.X, Top.Y],
            Right = [Right.X, Right.Y],
            Bottom = [Bottom.X, Bottom.Y],
            Left = [Left.X, Left.Y],
        };
        RegionMapIndex.Upsert(
            RegionMapIndex.GetIndexPath(root),
            mapId,
            basemapMeta.ToRegionMapEntry($"res://assets/iso/ui/{regionFile}"));

        Console.WriteLine($"[paint-map --region-auto] Generated {regionDst} (props={majorProps.Count}).");
    }
}
