using Godot;

namespace InkSnow.Client.Ui;

public readonly record struct MapDiamondUv(Vector2 Top, Vector2 Right, Vector2 Bottom, Vector2 Left);

public static class MapProjection
{
    public static readonly Dictionary<string, (string Path, MapDiamondUv Uv)> Calibrated2To1Maps = new(StringComparer.Ordinal)
    {
        ["starter_village"] = (
            "res://assets/iso/ui/starter_village_map.webp",
            new MapDiamondUv(
                new Vector2(0.5f, 0.041016f),
                new Vector2(0.912109f, 0.498047f),
                new Vector2(0.5f, 0.955078f),
                new Vector2(0.087891f, 0.498047f))
        ),
    };

    public static Rect2 ComputeCalibratedImageRect(float minX, float maxX, float minY, float maxY, MapDiamondUv uv)
    {
        float spanU = Math.Max(0.01f, uv.Right.X - uv.Left.X);
        float spanV = Math.Max(0.01f, uv.Bottom.Y - uv.Top.Y);
        float w = (maxX - minX) / spanU;
        float h = (maxY - minY) / spanV;
        return new Rect2(minX - uv.Left.X * w, minY - uv.Top.Y * h, w, h);
    }

    public static Vector2 WorldToIsoMapPoint2To1(double x, double z, double halfExtent, float mapWidth)
    {
        float scaleIso = mapWidth / (4f * (float)Math.Max(1.0, halfExtent));
        return new Vector2((float)(x - z) * scaleIso, (float)(x + z) * scaleIso * 0.5f);
    }

    public static Vector2 WorldToIsoRadarPoint2To1(double x, double z, double cx, double cz, double viewRadius, float mapSize)
    {
        float scale = (mapSize * 0.5f) / (float)Math.Max(1.0, viewRadius);
        double dx = x - cx, dz = z - cz;
        return new Vector2((float)(dx - dz) * scale * 0.7071f, (float)(dx + dz) * scale * 0.3536f);
    }

    public static (double X, double Z) IsoMapPointToWorld2To1(float mx, float my, double halfExtent, float mapWidth)
    {
        double safe = Math.Max(1.0, halfExtent);
        double scaleIso = mapWidth / (4.0 * safe);
        double sum = (my * 2.0) / scaleIso;
        double diff = mx / scaleIso;
        return (Math.Clamp((sum + diff) * 0.5, -safe, safe), Math.Clamp((sum - diff) * 0.5, -safe, safe));
    }

    public static (double X, double Z) IsoRadarPointToWorld2To1(float mx, float my, double cx, double cz, double viewRadius, float mapSize, double halfExtent)
    {
        double scale = (mapSize * 0.5) / Math.Max(1.0, viewRadius);
        double diff = mx / (scale * 0.7071);
        double sum = my / (scale * 0.3536);
        double safe = Math.Max(1.0, halfExtent);
        return (Math.Clamp(cx + (sum + diff) * 0.5, -safe, safe), Math.Clamp(cz + (sum - diff) * 0.5, -safe, safe));
    }

    public static float YawToIsoHeadingRad(float yaw)
    {
        var dx = Math.Sin(yaw);
        var dz = Math.Cos(yaw);
        var sx = (dx - dz) * 28.0;
        var sy = (dx + dz) * 14.0;
        return (float)Math.Atan2(sy, sx);
    }
}
