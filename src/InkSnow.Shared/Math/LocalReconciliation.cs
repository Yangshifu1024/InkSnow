namespace InkSnow.Shared.Math;

public static class LocalReconciliation
{
    public const double CameraStopSnapPx = 0.75;
    public const double CameraStopMinPxPerSec = 56.0;

    public static (double X, double Z, bool Settled) StepIsoCameraFollow(
        double camX,
        double camZ,
        double targetX,
        double targetZ,
        double zoom,
        double dt,
        bool isMoving)
    {
        var dx = targetX - camX;
        var dz = targetZ - camZ;
        if (System.Math.Sqrt(dx * dx + dz * dz) <= 1e-6)
            return (targetX, targetZ, true);

        var curScr = IsoProjection.WorldToIsoScreen(camX, camZ);
        var tgtScr = IsoProjection.WorldToIsoScreen(targetX, targetZ);
        var screenErr = System.Math.Sqrt(
            System.Math.Pow((tgtScr.Sx - curScr.Sx) * zoom, 2) +
            System.Math.Pow((tgtScr.Sy - curScr.Sy) * zoom, 2));

        if (!isMoving && screenErr <= CameraStopSnapPx)
            return (targetX, targetZ, true);

        var expFrac = 1.0 - System.Math.Exp(-(isMoving ? 15.0 : 16.0) * dt);
        var minStopFrac = !isMoving
            ? System.Math.Min(1.0, (CameraStopMinPxPerSec * dt) / System.Math.Max(0.001, screenErr))
            : 0.0;
        var frac = System.Math.Min(1.0, System.Math.Max(expFrac, minStopFrac));
        if (!isMoving && frac >= 0.999)
            return (targetX, targetZ, true);

        return (camX + dx * frac, camZ + dz * frac, false);
    }

    public static (double X, double Z, bool ActiveStopReconcile) StepLocalPlayerReconciliation(
        double localX,
        double localZ,
        double serverX,
        double serverZ,
        double dt,
        bool isMovingLocal,
        double msSinceStopped,
        bool activeStopReconcile)
    {
        var driftX = serverX - localX;
        var driftZ = serverZ - localZ;
        var drift = System.Math.Sqrt(driftX * driftX + driftZ * driftZ);

        if (isMovingLocal)
        {
            if (drift > 1.8)
            {
                var pull = 1.0 - System.Math.Exp(-3.0 * dt);
                return (localX + driftX * pull, localZ + driftZ * pull, false);
            }
            return (localX, localZ, false);
        }

        var idleThreshold = msSinceStopped < 350 ? 2.6 : 1.6;
        var shouldReconcile = activeStopReconcile || drift > idleThreshold;
        if (!shouldReconcile)
            return (localX, localZ, false);
        if (drift <= 0.08)
            return (serverX, serverZ, false);

        var stopPull = 1.0 - System.Math.Exp(-6.5 * dt);
        return (localX + driftX * stopPull, localZ + driftZ * stopPull, true);
    }
}
