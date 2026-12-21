using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;
using SkiaSharp;

namespace InkSnow.Tools.PaintMap;

internal static class PaintMapImageIo
{
    public static (int Width, int Height, byte[] Rgba) LoadRgba(string path)
    {
        using var bmp = SKBitmap.Decode(path);
        if (bmp is null)
            throw new InvalidOperationException($"Failed to decode image: {path}");

        int w = bmp.Width;
        int h = bmp.Height;
        using var converted = new SKBitmap(new SKImageInfo(w, h, SKColorType.Rgba8888, SKAlphaType.Unpremul));
        using (var canvas = new SKCanvas(converted))
        {
            canvas.DrawBitmap(bmp, 0, 0);
        }
        var bytes = converted.Bytes;
        var copy = new byte[w * h * 4];
        Buffer.BlockCopy(bytes, 0, copy, 0, copy.Length);
        return (w, h, copy);
    }

    public static void SaveRgbaPng(string path, int width, int height, byte[] rgba)
    {
        var dir = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

        var info = new SKImageInfo(width, height, SKColorType.Rgba8888, SKAlphaType.Unpremul);
        using var bmp = new SKBitmap(info);
        var ptr = bmp.GetPixels();
        System.Runtime.InteropServices.Marshal.Copy(rgba, 0, ptr, width * height * 4);
        using var img = SKImage.FromBitmap(bmp);
        using var data = img.Encode(SKEncodedImageFormat.Png, 100);
        using var fs = File.Create(path);
        data.SaveTo(fs);
    }

    public static void WriteTopdownPreview(
        string outPath,
        int gridDim,
        double cellSize,
        double halfExtent,
        byte[] terrain,
        IsoMapData mapData,
        BakeReport report,
        GameDataCatalog catalog,
        IReadOnlyList<PaintPaletteEntry> palette)
    {
        const int scale = 4;
        int size = gridDim * scale;
        var info = new SKImageInfo(size, size, SKColorType.Rgba8888, SKAlphaType.Premul);
        using var surface = SKSurface.Create(info);
        var canvas = surface.Canvas;

        // Draw terrain base image scaled nearest-neighbor
        var rawRgba = PaintTerrain.EncodeTerrainToRgba(terrain, palette);
        using var terrainBmp = new SKBitmap(new SKImageInfo(gridDim, gridDim, SKColorType.Rgba8888, SKAlphaType.Unpremul));
        System.Runtime.InteropServices.Marshal.Copy(rawRgba, 0, terrainBmp.GetPixels(), rawRgba.Length);
        using var paintNearest = new SKPaint();
        canvas.DrawBitmap(terrainBmp, SKRect.Create(0, 0, size, size), paintNearest);

        float ToPx(double w) => (float)(((w + halfExtent) / cellSize) * scale);

        // Spawn zones (yellow outline)
        using var zonePaint = new SKPaint
        {
            Style = SKPaintStyle.Stroke,
            StrokeWidth = 2f,
            Color = new SKColor(250, 204, 21, 210),
            IsAntialias = true,
        };
        foreach (var sz in catalog.GetSpawnZonesForMap(mapData.MapId))
        {
            var rect = SKRect.Create(ToPx(sz.XMin), ToPx(sz.ZMin), ToPx(sz.XMax) - ToPx(sz.XMin), ToPx(sz.ZMax) - ToPx(sz.ZMin));
            canvas.DrawRect(rect, zonePaint);
        }

        // Manual & auto props
        using var manualPaint = new SKPaint { Style = SKPaintStyle.Fill, Color = new SKColor(255, 255, 255, 220) };
        using var bridgePaint = new SKPaint { Style = SKPaintStyle.Fill, Color = new SKColor(253, 224, 71, 230) };
        using var autoPaint = new SKPaint { Style = SKPaintStyle.Fill, Color = new SKColor(15, 45, 20, 120) };
        foreach (var p in mapData.Props)
        {
            float px = ToPx(p.X);
            float py = ToPx(p.Z);
            if (p.Id.StartsWith("auto_", StringComparison.Ordinal))
            {
                canvas.DrawCircle(px, py, 2f, autoPaint);
            }
            else if (p.Kind == "bridge")
            {
                float w = (float)(p.W / cellSize * scale);
                float d = (float)(p.D / cellSize * scale);
                canvas.DrawRect(px - w * 0.5f, py - d * 0.5f, w, d, bridgePaint);
            }
            else
            {
                canvas.DrawCircle(px, py, 4.5f, manualPaint);
            }
        }

        // NPC dots (red)
        using var npcPaint = new SKPaint { Style = SKPaintStyle.Fill, Color = new SKColor(239, 68, 68, 255), IsAntialias = true };
        using var npcStroke = new SKPaint { Style = SKPaintStyle.Stroke, StrokeWidth = 1.5f, Color = SKColors.White, IsAntialias = true };
        foreach (var npc in catalog.GetNpcsForMap(mapData.MapId))
        {
            float px = ToPx(npc.X);
            float py = ToPx(npc.Z);
            canvas.DrawCircle(px, py, 5.5f, npcPaint);
            canvas.DrawCircle(px, py, 5.5f, npcStroke);
        }

        // Origin (cyan)
        using var originPaint = new SKPaint { Style = SKPaintStyle.Fill, Color = new SKColor(56, 189, 248, 255), IsAntialias = true };
        canvas.DrawCircle((report.Reachability.OriginGx + 0.5f) * scale, (report.Reachability.OriginGz + 0.5f) * scale, 7f, originPaint);

        // Unreachable X markers
        using var errPaint = new SKPaint { Style = SKPaintStyle.Stroke, StrokeWidth = 3f, Color = new SKColor(255, 0, 80, 255), IsAntialias = true };
        foreach (var (ux, uz) in report.Reachability.UnreachablePoints)
        {
            float px = (ux + 0.5f) * scale;
            float py = (uz + 0.5f) * scale;
            canvas.DrawLine(px - 10, py - 10, px + 10, py + 10, errPaint);
            canvas.DrawLine(px + 10, py - 10, px - 10, py + 10, errPaint);
        }

        SaveSurfacePng(surface, outPath);
    }

    public static void WriteIsoPreview(
        string outPath,
        int gridDim,
        byte[] terrain,
        IReadOnlyList<PaintPaletteEntry> palette,
        string? refTopdownPath)
    {
        const int isoW = 1600;
        const int isoH = 800;
        bool hasRef = !string.IsNullOrEmpty(refTopdownPath) && File.Exists(refTopdownPath);
        int totalW = hasRef ? isoW * 2 : isoW;
        int totalH = isoH;

        var info = new SKImageInfo(totalW, totalH, SKColorType.Rgba8888, SKAlphaType.Premul);
        using var surface = SKSurface.Create(info);
        var canvas = surface.Canvas;
        canvas.Clear(new SKColor(28, 32, 36));

        int offsetX = 0;
        if (hasRef)
        {
            using var refBmp = SKBitmap.Decode(refTopdownPath!);
            if (refBmp is not null)
            {
                // Project ref topdown into 2:1 diamond on left half
                RenderIsoFromBitmap(canvas, refBmp, 0, 0, isoW, isoH);
                offsetX = isoW;
            }
        }

        var rawRgba = PaintTerrain.EncodeTerrainToRgba(terrain, palette);
        using var terrainBmp = new SKBitmap(new SKImageInfo(gridDim, gridDim, SKColorType.Rgba8888, SKAlphaType.Unpremul));
        System.Runtime.InteropServices.Marshal.Copy(rawRgba, 0, terrainBmp.GetPixels(), rawRgba.Length);
        RenderIsoFromBitmap(canvas, terrainBmp, offsetX, 0, isoW, isoH);

        SaveSurfacePng(surface, outPath);
    }

    private static void RenderIsoFromBitmap(SKCanvas canvas, SKBitmap src, int ox, int oy, int w, int h)
    {
        // Map diamond vertices: top(w/2,0), right(w,h/2), bottom(w/2,h), left(0,h/2)
        // u = (gx+0.5)/dim goes top->right, v = (gz+0.5)/dim goes top->left
        int sw = src.Width;
        int sh = src.Height;
        using var outBmp = new SKBitmap(new SKImageInfo(w, h, SKColorType.Rgba8888, SKAlphaType.Unpremul));
        var srcPixels = src.Pixels;
        var outPixels = new SKColor[w * h];
        var bg = new SKColor(28, 32, 36, 255);

        float halfW = w * 0.5f;
        float halfH = h * 0.5f;

        for (int py = 0; py < h; py++)
        {
            float dy = (py + 0.5f) / halfH; // 0..2
            int row = py * w;
            for (int px = 0; px < w; px++)
            {
                float dx = (px + 0.5f - halfW) / halfW; // -1..1
                float u = 0.5f * (dy + dx);
                float v = 0.5f * (dy - dx);
                if (u >= 0f && u < 1f && v >= 0f && v < 1f)
                {
                    int sx = Math.Clamp((int)(u * sw), 0, sw - 1);
                    int sy = Math.Clamp((int)(v * sh), 0, sh - 1);
                    outPixels[row + px] = srcPixels[sy * sw + sx];
                }
                else
                {
                    outPixels[row + px] = bg;
                }
            }
        }
        outBmp.Pixels = outPixels;
        canvas.DrawBitmap(outBmp, ox, oy);
    }

    public static void SaveResizedRegionPng(string srcPath, string dstPath, int maxWidth = 2048)
    {
        using var bmp = SKBitmap.Decode(srcPath);
        if (bmp is null)
            throw new InvalidOperationException($"Failed to decode image: {srcPath}");
        var dir = Path.GetDirectoryName(dstPath);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

        SKBitmap target = bmp;
        bool resized = false;
        if (bmp.Width > maxWidth)
        {
            int newH = Math.Max(1, (int)Math.Round(bmp.Height * (double)maxWidth / bmp.Width));
            target = bmp.Resize(new SKImageInfo(maxWidth, newH, SKColorType.Rgba8888, SKAlphaType.Unpremul), SKSamplingOptions.Default);
            resized = true;
        }
        try
        {
            using var img = SKImage.FromBitmap(target);
            using var data = img.Encode(SKEncodedImageFormat.Png, 100);
            using var fs = File.Create(dstPath);
            data.SaveTo(fs);
        }
        finally
        {
            if (resized) target.Dispose();
        }
    }

    public static void DeprojectRefImage(
        string srcImagePath,
        string outDir,
        int gridDim,
        (float X, float Y) top,
        (float X, float Y) right,
        (float X, float Y) bottom,
        (float X, float Y) left,
        bool probeOnly)
    {
        var (sw, sh, srcRgba) = LoadRgba(srcImagePath);
        Directory.CreateDirectory(outDir);

        if (probeOnly)
        {
            var probePath = Path.Combine(outDir, "ref_probe.png");
            var info = new SKImageInfo(sw, sh, SKColorType.Rgba8888, SKAlphaType.Unpremul);
            using var surface = SKSurface.Create(info);
            var canvas = surface.Canvas;
            using var srcBmp = new SKBitmap(info);
            System.Runtime.InteropServices.Marshal.Copy(srcRgba, 0, srcBmp.GetPixels(), srcRgba.Length);
            canvas.DrawBitmap(srcBmp, 0, 0);

            using var linePaint = new SKPaint { Style = SKPaintStyle.Stroke, StrokeWidth = 4f, Color = new SKColor(255, 0, 255, 255), IsAntialias = true };
            using var path = new SKPath();
            path.MoveTo(top.X, top.Y);
            path.LineTo(right.X, right.Y);
            path.LineTo(bottom.X, bottom.Y);
            path.LineTo(left.X, left.Y);
            path.Close();
            canvas.DrawPath(path, linePaint);

            // Corner labels
            using var dotPaint = new SKPaint { Style = SKPaintStyle.Fill, IsAntialias = true };
            (float X, float Y, SKColor C)[] corners =
            [
                (top.X, top.Y, SKColors.Red),
                (right.X, right.Y, SKColors.Lime),
                (bottom.X, bottom.Y, SKColors.Cyan),
                (left.X, left.Y, SKColors.Yellow),
            ];
            foreach (var c in corners)
            {
                dotPaint.Color = c.C;
                canvas.DrawCircle(c.X, c.Y, 12f, dotPaint);
            }

            SaveSurfacePng(surface, probePath);
            Console.WriteLine($"[paint-map --ref --probe] Wrote {probePath}");
            return;
        }

        // Bilinear inverse mapping P = top + u*(right-top) + v*(left-top)
        // For exact quad support (when bottom != right + left - top), use bilinear quad interpolation:
        // P(u,v) = (1-u)(1-v)top + u(1-v)right + uv*bottom + (1-u)v*left
        var outRgba = new byte[gridDim * gridDim * 4];
        for (int gz = 0; gz < gridDim; gz++)
        {
            float v = (gz + 0.5f) / gridDim;
            float invV = 1f - v;
            for (int gx = 0; gx < gridDim; gx++)
            {
                float u = (gx + 0.5f) / gridDim;
                float invU = 1f - u;

                float px = invU * invV * top.X + u * invV * right.X + u * v * bottom.X + invU * v * left.X;
                float py = invU * invV * top.Y + u * invV * right.Y + u * v * bottom.Y + invU * v * left.Y;

                px = Math.Clamp(px, 0f, sw - 1.001f);
                py = Math.Clamp(py, 0f, sh - 1.001f);
                int x0 = (int)MathF.Floor(px);
                int y0 = (int)MathF.Floor(py);
                int x1 = Math.Min(x0 + 1, sw - 1);
                int y1 = Math.Min(y0 + 1, sh - 1);
                float fx = px - x0;
                float fy = py - y0;

                int i00 = (y0 * sw + x0) * 4;
                int i10 = (y0 * sw + x1) * 4;
                int i01 = (y1 * sw + x0) * 4;
                int i11 = (y1 * sw + x1) * 4;
                int dst = (gz * gridDim + gx) * 4;

                for (int c = 0; c < 4; c++)
                {
                    float c0 = srcRgba[i00 + c] * (1f - fx) + srcRgba[i10 + c] * fx;
                    float c1 = srcRgba[i01 + c] * (1f - fx) + srcRgba[i11 + c] * fx;
                    outRgba[dst + c] = (byte)Math.Clamp(MathF.Round(c0 * (1f - fy) + c1 * fy), 0f, 255f);
                }
            }
        }

        var refPath = Path.Combine(outDir, "ref_topdown.png");
        SaveRgbaPng(refPath, gridDim, gridDim, outRgba);

        var ref4xPath = Path.Combine(outDir, "ref_topdown_4x.png");
        using var baseBmp = new SKBitmap(new SKImageInfo(gridDim, gridDim, SKColorType.Rgba8888, SKAlphaType.Unpremul));
        System.Runtime.InteropServices.Marshal.Copy(outRgba, 0, baseBmp.GetPixels(), outRgba.Length);
        using var surface4 = SKSurface.Create(new SKImageInfo(gridDim * 4, gridDim * 4, SKColorType.Rgba8888, SKAlphaType.Premul));
        surface4.Canvas.DrawBitmap(baseBmp, SKRect.Create(0, 0, gridDim * 4, gridDim * 4));
        SaveSurfacePng(surface4, ref4xPath);
        Console.WriteLine($"[paint-map --ref] Wrote {refPath} and {ref4xPath}");
    }

    private static void SaveSurfacePng(SKSurface surface, string path)
    {
        var dir = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        using var img = surface.Snapshot();
        using var data = img.Encode(SKEncodedImageFormat.Png, 100);
        using var fs = File.Create(path);
        data.SaveTo(fs);
    }
}
