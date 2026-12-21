using Godot;
using InkSnow.Shared.MapPaint;

namespace InkSnow.Client.Ui;

public readonly record struct MapDiamondUv(Vector2 Top, Vector2 Right, Vector2 Bottom, Vector2 Left);

public static class MapProjection
{
    private const double Sqrt2 = 1.4142135623730951;

    public static readonly Dictionary<string, (string Path, MapDiamondUv Uv)> Calibrated2To1Maps = LoadCalibratedMaps();

    private static Dictionary<string, (string Path, MapDiamondUv Uv)> LoadCalibratedMaps()
    {
        var result = new Dictionary<string, (string Path, MapDiamondUv Uv)>(StringComparer.Ordinal);
        try
        {
            const string resPath = "res://assets/iso/ui/region_maps.json";
            string? json = null;
            if (Godot.FileAccess.FileExists(resPath))
            {
                using var f = Godot.FileAccess.Open(resPath, Godot.FileAccess.ModeFlags.Read);
                json = f?.GetAsText();
            }
            if (!string.IsNullOrEmpty(json))
            {
                var parsed = RegionMapIndex.Parse(json);
                foreach (var (mapId, e) in parsed)
                {
                    if (string.IsNullOrEmpty(e.Image) || e.Top.Length < 2 || e.Right.Length < 2 || e.Bottom.Length < 2 || e.Left.Length < 2)
                        continue;
                    result[mapId] = (
                        e.Image,
                        new MapDiamondUv(
                            new Vector2(e.Top[0], e.Top[1]),
                            new Vector2(e.Right[0], e.Right[1]),
                            new Vector2(e.Bottom[0], e.Bottom[1]),
                            new Vector2(e.Left[0], e.Left[1])));
                }
            }
        }
        catch (Exception ex)
        {
            GD.PrintErr($"[MapProjection] Failed to load region_maps.json, using fallback: {ex.Message}");
        }

        if (result.Count == 0)
        {
            result["starter_village"] = (
                "res://assets/iso/ui/starter_village_map.webp",
                new MapDiamondUv(
                    new Vector2(0.5f, 0.041016f),
                    new Vector2(0.912109f, 0.498047f),
                    new Vector2(0.5f, 0.955078f),
                    new Vector2(0.087891f, 0.498047f))
            );
        }
        return result;
    }

    public static bool IsCalibrated2To1(string mapId) => Calibrated2To1Maps.ContainsKey(mapId);

    public static string GetMapTexturePath(string mapId) =>
        Calibrated2To1Maps.TryGetValue(mapId, out var cal)
            ? cal.Path
            : $"res://assets/iso/ui/{mapId}_map.png";

    public static Rect2 ComputeCalibratedImageRect(float minX, float maxX, float minY, float maxY, MapDiamondUv uv)
    {
        float spanU = Math.Max(0.01f, uv.Right.X - uv.Left.X);
        float spanV = Math.Max(0.01f, uv.Bottom.Y - uv.Top.Y);
        float w = (maxX - minX) / spanU;
        float h = (maxY - minY) / spanV;
        return new Rect2(minX - uv.Left.X * w, minY - uv.Top.Y * h, w, h);
    }

    // 1:1 isometric projections (used by uncalibrated maps 02-11)
    public static Vector2 WorldToIsoMapPoint(double x, double z, double halfExtent, float mapSize)
    {
        float scaleIso = mapSize / (4f * (float)Math.Max(1.0, halfExtent));
        return new Vector2((float)(x - z) * scaleIso, (float)(x + z) * scaleIso);
    }

    public static (double X, double Z) IsoMapPointToWorld(float mx, float my, double halfExtent, float mapSize)
    {
        double safe = Math.Max(1.0, halfExtent);
        double scaleIso = mapSize / (4.0 * safe);
        return (Math.Clamp((mx + my) / (2.0 * scaleIso), -safe, safe), Math.Clamp((my - mx) / (2.0 * scaleIso), -safe, safe));
    }

    public static Vector2 WorldToIsoRadarPoint(double x, double z, double cx, double cz, double viewRadius, float mapSize)
    {
        double pxPerMeter = (mapSize * 0.5) / Math.Max(1.0, viewRadius);
        double dx = x - cx, dz = z - cz;
        return new Vector2((float)(((dx - dz) / Sqrt2) * pxPerMeter), (float)(((dx + dz) / Sqrt2) * pxPerMeter));
    }

    public static (double X, double Z) IsoRadarPointToWorld(float mx, float my, double cx, double cz, double viewRadius, float mapSize, double halfExtent)
    {
        double safe = Math.Max(1.0, halfExtent);
        double pxPerMeter = (mapSize * 0.5) / Math.Max(1.0, viewRadius);
        double u = mx / pxPerMeter, v = my / pxPerMeter;
        return (Math.Clamp(cx + (u + v) / Sqrt2, -safe, safe), Math.Clamp(cz + (v - u) / Sqrt2, -safe, safe));
    }

    // 2:1 calibrated isometric projections (used by starter_village)
    public static Vector2 WorldToIsoMapPoint2To1(double x, double z, double halfExtent, float mapWidth)
    {
        float scaleIso = mapWidth / (4f * (float)Math.Max(1.0, halfExtent));
        return new Vector2((float)(x - z) * scaleIso, (float)(x + z) * scaleIso * 0.5f);
    }

    public static (double X, double Z) IsoMapPointToWorld2To1(float mx, float my, double halfExtent, float mapWidth)
    {
        double safe = Math.Max(1.0, halfExtent);
        double scaleIso = mapWidth / (4.0 * safe);
        double sum = (my * 2.0) / scaleIso;
        double diff = mx / scaleIso;
        return (Math.Clamp((sum + diff) * 0.5, -safe, safe), Math.Clamp((sum - diff) * 0.5, -safe, safe));
    }

    public static Vector2 WorldToIsoRadarPoint2To1(double x, double z, double cx, double cz, double viewRadius, float mapSize)
    {
        double pxPerMeter = (mapSize * 0.5) / Math.Max(1.0, viewRadius);
        double dx = x - cx, dz = z - cz;
        return new Vector2((float)(((dx - dz) / Sqrt2) * pxPerMeter), (float)(((dx + dz) / Sqrt2) * pxPerMeter * 0.5));
    }

    public static (double X, double Z) IsoRadarPointToWorld2To1(float mx, float my, double cx, double cz, double viewRadius, float mapSize, double halfExtent)
    {
        double safe = Math.Max(1.0, halfExtent);
        double pxPerMeter = (mapSize * 0.5) / Math.Max(1.0, viewRadius);
        double u = mx / pxPerMeter, v = (my * 2.0) / pxPerMeter;
        return (Math.Clamp(cx + (u + v) / Sqrt2, -safe, safe), Math.Clamp(cz + (v - u) / Sqrt2, -safe, safe));
    }

    public static Vector2 ProjectMap(string mapId, double x, double z, double halfExtent, float mapSize, int viewMode, double cx, double cz, double viewRadius)
    {
        bool cal = IsCalibrated2To1(mapId);
        if (viewMode == 2)
            return cal ? WorldToIsoMapPoint2To1(x, z, halfExtent, mapSize) : WorldToIsoMapPoint(x, z, halfExtent, mapSize);
        return cal ? WorldToIsoRadarPoint2To1(x, z, cx, cz, viewRadius, mapSize) : WorldToIsoRadarPoint(x, z, cx, cz, viewRadius, mapSize);
    }

    public static (double X, double Z) UnprojectMap(string mapId, float mx, float my, double halfExtent, float mapSize, int viewMode, double cx, double cz, double viewRadius)
    {
        bool cal = IsCalibrated2To1(mapId);
        if (viewMode == 2)
            return cal ? IsoMapPointToWorld2To1(mx, my, halfExtent, mapSize) : IsoMapPointToWorld(mx, my, halfExtent, mapSize);
        return cal ? IsoRadarPointToWorld2To1(mx, my, cx, cz, viewRadius, mapSize, halfExtent) : IsoRadarPointToWorld(mx, my, cx, cz, viewRadius, mapSize, halfExtent);
    }

    public static Rect2 ComputePaintedBounds(string mapId, double halfExtent, float mapSize, int viewMode, double cx, double cz, double viewRadius)
    {
        var pTop = ProjectMap(mapId, -halfExtent, -halfExtent, halfExtent, mapSize, viewMode, cx, cz, viewRadius);
        var pRight = ProjectMap(mapId, halfExtent, -halfExtent, halfExtent, mapSize, viewMode, cx, cz, viewRadius);
        var pBottom = ProjectMap(mapId, halfExtent, halfExtent, halfExtent, mapSize, viewMode, cx, cz, viewRadius);
        var pLeft = ProjectMap(mapId, -halfExtent, halfExtent, halfExtent, mapSize, viewMode, cx, cz, viewRadius);
        float minX = Math.Min(Math.Min(pTop.X, pRight.X), Math.Min(pBottom.X, pLeft.X));
        float maxX = Math.Max(Math.Max(pTop.X, pRight.X), Math.Max(pBottom.X, pLeft.X));
        float minY = Math.Min(Math.Min(pTop.Y, pRight.Y), Math.Min(pBottom.Y, pLeft.Y));
        float maxY = Math.Max(Math.Max(pTop.Y, pRight.Y), Math.Max(pBottom.Y, pLeft.Y));
        if (Calibrated2To1Maps.TryGetValue(mapId, out var cal))
            return ComputeCalibratedImageRect(minX, maxX, minY, maxY, cal.Uv);
        return new Rect2(minX, minY, maxX - minX, maxY - minY);
    }

    /// <summary>
    /// 换算为以屏幕正上（-Y）为 0° 的顺时针罗盘角度，再转回 Godot cos/sin 弧度（-Y = -π/2）。
    /// </summary>
    public static float YawToIsoHeadingRad(float yaw)
    {
        float deg = ((225f - yaw * 180f / MathF.PI) % 360f + 360f) % 360f;
        return (deg - 90f) * MathF.PI / 180f;
    }

    public static float GetIsoMapPixelsPerMeter(double halfExtent, float mapSize)
        => mapSize / (float)(2.0 * Sqrt2 * Math.Max(1.0, halfExtent));
}
