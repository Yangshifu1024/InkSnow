using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;

namespace InkSnow.Shared.Math;

public static class IsoCellFlag
{
    public const byte Walkable = 0x00;
    public const byte Blocked = 0x20;
    public const byte Water = 0x40;
    public const byte LosBlocked = 0x60;
}

public sealed class IsoNavGrid
{
    public string MapId { get; }
    public double CellSize { get; }
    public double HalfExtent { get; }
    public int GridDim { get; }
    private readonly byte[] _cells;
    private readonly object _searchLock = new();
    private readonly double[] _gScore;
    private readonly int[] _cameFrom;
    private readonly int[] _seenStamp;
    private readonly int[] _closedStamp;
    private int _stamp;
    private readonly PriorityQueue<int, double> _heap = new();

    private static readonly (int Dx, int Dz, double Cost)[] Neighbors =
    [
        (1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0),
        (1, 1, 1.41421356), (-1, 1, 1.41421356), (1, -1, 1.41421356), (-1, -1, 1.41421356),
    ];

    public IsoNavGrid(IsoMapData data)
    {
        MapId = data.MapId;
        CellSize = data.CellSize;
        HalfExtent = data.HalfExtent;
        GridDim = data.GridDim;
        int total = GridDim * GridDim;
        if (!string.IsNullOrEmpty(data.Painted?.CollisionGrid))
        {
            _cells = GridCodec.Decode(data.Painted.CollisionGrid, total);
        }
        else
        {
            _cells = new byte[total];
            foreach (var entry in data.BlockedCells)
            {
                if (entry.Length >= 3)
                {
                    var gx = entry[0];
                    var gz = entry[1];
                    if (gx >= 0 && gx < GridDim && gz >= 0 && gz < GridDim)
                        _cells[gz * GridDim + gx] = (byte)entry[2];
                }
            }
        }
        _gScore = new double[total];
        _cameFrom = new int[total];
        _seenStamp = new int[total];
        _closedStamp = new int[total];
    }

    public (int Gx, int Gz) WorldToCell(double x, double z)
    {
        var gx = System.Math.Clamp((int)System.Math.Floor((x + HalfExtent) / CellSize), 0, GridDim - 1);
        var gz = System.Math.Clamp((int)System.Math.Floor((z + HalfExtent) / CellSize), 0, GridDim - 1);
        return (gx, gz);
    }

    public IsoWorldPoint CellToWorld(int gx, int gz) =>
        new(-HalfExtent + (gx + 0.5) * CellSize, -HalfExtent + (gz + 0.5) * CellSize);

    public byte GetCellFlag(int gx, int gz)
    {
        if (gx < 0 || gx >= GridDim || gz < 0 || gz >= GridDim) return IsoCellFlag.LosBlocked;
        return _cells[gz * GridDim + gx];
    }

    public byte GetFlag(double x, double z)
    {
        var (gx, gz) = WorldToCell(x, z);
        return GetCellFlag(gx, gz);
    }

    public bool IsCellWalkable(int gx, int gz) => (GetCellFlag(gx, gz) & IsoCellFlag.Blocked) == 0;
    public bool IsWalkable(double x, double z) => (GetFlag(x, z) & IsoCellFlag.Blocked) == 0;

    public bool HasLineOfSight(double x1, double z1, double x2, double z2)
    {
        var c1 = WorldToCell(x1, z1);
        var c2 = WorldToCell(x2, z2);
        int x = c1.Gx, z = c1.Gz;
        int dx = System.Math.Abs(c2.Gx - c1.Gx);
        int dz = System.Math.Abs(c2.Gz - c1.Gz);
        int sx = c1.Gx < c2.Gx ? 1 : -1;
        int sz = c1.Gz < c2.Gz ? 1 : -1;
        int err = dx - dz;
        while (true)
        {
            if ((GetCellFlag(x, z) & IsoCellFlag.LosBlocked) == IsoCellFlag.LosBlocked) return false;
            if (x == c2.Gx && z == c2.Gz) break;
            int e2 = 2 * err;
            if (e2 > -dz) { err -= dz; x += sx; }
            if (e2 < dx) { err += dx; z += sz; }
        }
        return true;
    }

    public (int Gx, int Gz)? FindNearestWalkableCell(int gx, int gz, int maxRadius = 12)
    {
        if (IsCellWalkable(gx, gz)) return (gx, gz);
        for (int r = 1; r <= maxRadius; r++)
        {
            for (int dz = -r; dz <= r; dz++)
            {
                for (int dx = -r; dx <= r; dx++)
                {
                    if (System.Math.Abs(dx) != r && System.Math.Abs(dz) != r) continue;
                    int nx = gx + dx, nz = gz + dz;
                    if (IsCellWalkable(nx, nz)) return (nx, nz);
                }
            }
        }
        return null;
    }

    private bool HasWalkableLineOfSight(int x1, int z1, int x2, int z2)
    {
        int x = x1, z = z1;
        int dx = System.Math.Abs(x2 - x1);
        int dz = System.Math.Abs(z2 - z1);
        int sx = x1 < x2 ? 1 : -1;
        int sz = z1 < z2 ? 1 : -1;
        int err = dx - dz;
        while (true)
        {
            if (!IsCellWalkable(x, z)) return false;
            if (x == x2 && z == z2) break;
            int prevX = x, prevZ = z;
            int e2 = 2 * err;
            if (e2 > -dz) { err -= dz; x += sx; }
            if (e2 < dx) { err += dx; z += sz; }
            if (x != prevX && z != prevZ && (!IsCellWalkable(x, prevZ) || !IsCellWalkable(prevX, z)))
                return false;
        }
        return true;
    }

    public List<IsoWorldPoint> FindPath(double startX, double startZ, double goalX, double goalZ, int maxExpanded = 25000)
    {
        var sc = WorldToCell(startX, startZ);
        var gc = WorldToCell(goalX, goalZ);
        var sWalk = FindNearestWalkableCell(sc.Gx, sc.Gz, 10);
        var gWalk = FindNearestWalkableCell(gc.Gx, gc.Gz, 10);
        if (sWalk is null || gWalk is null) return [];

        int sGx = sWalk.Value.Gx, sGz = sWalk.Value.Gz;
        int gGx = gWalk.Value.Gx, gGz = gWalk.Value.Gz;
        int startIdx = sGz * GridDim + sGx;
        int goalIdx = gGz * GridDim + gGx;
        if (startIdx == goalIdx)
            return [new IsoWorldPoint(goalX, goalZ)];
        if (HasWalkableLineOfSight(sGx, sGz, gGx, gGz))
            return [new IsoWorldPoint(startX, startZ), new IsoWorldPoint(goalX, goalZ)];

        List<IsoWorldPoint> rawPath;
        lock (_searchLock)
        {
            if (_stamp == int.MaxValue)
            {
                Array.Clear(_seenStamp);
                Array.Clear(_closedStamp);
                _stamp = 1;
            }
            else
            {
                _stamp++;
            }
            int stamp = _stamp;
            _heap.Clear();

            _seenStamp[startIdx] = stamp;
            _cameFrom[startIdx] = -1;
            _gScore[startIdx] = 0;
            double startH = Heuristic(sGx, sGz, gGx, gGz);
            _heap.Enqueue(startIdx, startH);

            int expanded = 0;
            int bestIdx = startIdx;
            double bestH = startH;

            while (_heap.Count > 0 && expanded < maxExpanded)
            {
                var cur = _heap.Dequeue();
                if (_closedStamp[cur] == stamp) continue;
                _closedStamp[cur] = stamp;
                expanded++;

                if (cur == goalIdx)
                {
                    bestIdx = cur;
                    break;
                }

                int cx = cur % GridDim;
                int cz = cur / GridDim;
                double ch = Heuristic(cx, cz, gGx, gGz);
                if (ch < bestH)
                {
                    bestH = ch;
                    bestIdx = cur;
                }

                double curG = _gScore[cur];
                foreach (var (dx, dz, cost) in Neighbors)
                {
                    int nx = cx + dx;
                    int nz = cz + dz;
                    if (!IsCellWalkable(nx, nz)) continue;
                    // Prevent cutting corners diagonally between blocked walls
                    if (dx != 0 && dz != 0 && (!IsCellWalkable(cx + dx, cz) || !IsCellWalkable(cx, cz + dz)))
                        continue;
                    int nIdx = nz * GridDim + nx;
                    if (_closedStamp[nIdx] == stamp) continue;
                    double tentativeG = curG + cost;
                    if (_seenStamp[nIdx] != stamp || tentativeG < _gScore[nIdx])
                    {
                        _seenStamp[nIdx] = stamp;
                        _cameFrom[nIdx] = cur;
                        _gScore[nIdx] = tentativeG;
                        double f = tentativeG + Heuristic(nx, nz, gGx, gGz);
                        _heap.Enqueue(nIdx, f);
                    }
                }
            }

            if (bestIdx == startIdx) return [];

            rawPath = new List<IsoWorldPoint>();
            int p = bestIdx;
            while (p != -1 && p != startIdx)
            {
                rawPath.Add(CellToWorld(p % GridDim, p / GridDim));
                p = _cameFrom[p];
            }
        }
        rawPath.Reverse();

        if (rawPath.Count <= 2) return rawPath;

        // Lightweight collinear smoothing to keep paths crisp & minimal
        var smoothed = new List<IsoWorldPoint> { rawPath[0] };
        for (int i = 1; i < rawPath.Count - 1; i++)
        {
            var prev = smoothed[^1];
            var cur = rawPath[i];
            var next = rawPath[i + 1];
            var dx1 = cur.X - prev.X;
            var dz1 = cur.Z - prev.Z;
            var dx2 = next.X - cur.X;
            var dz2 = next.Z - cur.Z;
            if (System.Math.Abs(dx1 * dz2 - dz1 * dx2) > 1e-4)
                smoothed.Add(cur);
        }
        smoothed.Add(rawPath[^1]);
        return smoothed;
    }

    private static double Heuristic(int x1, int z1, int x2, int z2)
    {
        int dx = System.Math.Abs(x2 - x1);
        int dz = System.Math.Abs(z2 - z1);
        return System.Math.Max(dx, dz) + 0.41421356 * System.Math.Min(dx, dz);
    }
}
