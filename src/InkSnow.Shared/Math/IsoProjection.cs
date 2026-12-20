using InkSnow.Shared.Data;

namespace InkSnow.Shared.Math;

public readonly record struct IsoScreenPoint(double Sx, double Sy);
public readonly record struct IsoWorldPoint(double X, double Z);

public static class IsoProjection
{
    public const double HalfW = GameConstants.IsoHalfW; // 28
    public const double HalfH = GameConstants.IsoHalfH; // 14

    public static IsoScreenPoint WorldToIsoScreen(double x, double z)
    {
        return new IsoScreenPoint((x - z) * HalfW, (x + z) * HalfH);
    }

    public static IsoWorldPoint IsoScreenToWorld(double sx, double sy)
    {
        var x = (sx / HalfW + sy / HalfH) * 0.5;
        var z = (sy / HalfH - sx / HalfW) * 0.5;
        return new IsoWorldPoint(x, z);
    }

    public static int WorldYawToIsoDir(double yaw)
    {
        var scr = WorldToIsoScreen(System.Math.Sin(yaw), System.Math.Cos(yaw));
        var angle = System.Math.Atan2(scr.Sy, scr.Sx);
        var rel = angle - System.Math.PI * 0.5;
        var sector = (int)System.Math.Round(rel / (System.Math.PI * 0.25));
        return ((sector % 8) + 8) % 8;
    }

    public static double IsoDirToWorldYaw(int dir)
    {
        var norm = ((dir % 8) + 8) % 8;
        var angle = System.Math.PI * 0.5 + norm * (System.Math.PI * 0.25);
        var w = IsoScreenToWorld(System.Math.Cos(angle), System.Math.Sin(angle));
        return System.Math.Atan2(w.X, w.Z);
    }

    public static IsoWorldPoint IsoScreenDirToWorld(double dxScreen, double dyScreen)
    {
        var a = IsoScreenToWorld(dxScreen, dyScreen);
        var len = System.Math.Sqrt(a.X * a.X + a.Z * a.Z);
        if (len < 1e-6) return new IsoWorldPoint(0, 0);
        return new IsoWorldPoint(a.X / len, a.Z / len);
    }

    public static double Distance2D(double x1, double z1, double x2, double z2)
    {
        var dx = x2 - x1;
        var dz = z2 - z1;
        return System.Math.Sqrt(dx * dx + dz * dz);
    }

    public static double SmoothStep(double edge0, double edge1, double x)
    {
        var t = System.Math.Clamp((x - edge0) / (edge1 - edge0), 0.0, 1.0);
        return t * t * (3.0 - 2.0 * t);
    }

    public static double ComputeBridgeArchLiftPx(
        double x,
        double z,
        IReadOnlyList<(double X, double Z, double W, double D)> bridges,
        double maxLiftPx = 22.0)
    {
        double best = 0;
        for (int i = 0; i < bridges.Count; i++)
        {
            var b = bridges[i];
            var hw = b.W * 0.5;
            var hd = b.D * 0.5;
            if (System.Math.Abs(x - b.X) <= hw && System.Math.Abs(z - b.Z) <= hd)
            {
                var horizontal = b.W >= b.D;
                var u = horizontal ? (x - b.X) / System.Math.Max(0.1, hw) : (z - b.Z) / System.Math.Max(0.1, hd);
                var arch = System.Math.Cos(System.Math.Clamp(u, -1, 1) * System.Math.PI * 0.5);
                var lift = arch * maxLiftPx * 0.35;
                if (lift > best) best = lift;
            }
        }
        return best;
    }

    public static double ComputeHillMoundLiftPx(
        double x,
        double z,
        IReadOnlyList<(double X, double Z, double W, double D)> hills)
    {
        double best = 0;
        for (int i = 0; i < hills.Count; i++)
        {
            var h = hills[i];
            var nx = (x - h.X) / System.Math.Max(0.1, h.W * 0.5);
            var nz = (z - h.Z) / System.Math.Max(0.1, h.D * 0.5);
            var d = System.Math.Sqrt(nx * nx + nz * nz);
            if (d < 1.0)
            {
                var lift = (1.0 - d) * 20.0;
                if (lift > best) best = lift;
            }
        }
        return best;
    }
}
