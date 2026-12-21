using System.Collections.Concurrent;
using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;

namespace InkSnow.Shared.Math;

public static class MapCollision
{
    private const double ColliderCellSize = 16.0;
    private static readonly ConcurrentDictionary<string, StaticColliderGrid> ColliderGrids = new(StringComparer.Ordinal);
    private static readonly ConcurrentDictionary<string, PaintedGridEntry> PaintedGrids = new(StringComparer.Ordinal);

    private sealed class PaintedGridEntry
    {
        public readonly byte[] Cells;
        public readonly int GridDim;
        public readonly double CellSize;
        public readonly double HalfExtent;

        public PaintedGridEntry(byte[] cells, int gridDim, double cellSize, double halfExtent)
        {
            Cells = cells;
            GridDim = gridDim;
            CellSize = cellSize;
            HalfExtent = halfExtent;
        }

        public bool IsWalkable(double x, double z)
        {
            int gx = (int)System.Math.Floor((x + HalfExtent) / CellSize);
            int gz = (int)System.Math.Floor((z + HalfExtent) / CellSize);
            if (gx < 0 || gx >= GridDim || gz < 0 || gz >= GridDim) return false;
            return (Cells[gz * GridDim + gx] & IsoCellFlag.Blocked) == 0;
        }

        public bool IsFootprintWalkable(double x, double z, double r) =>
            IsWalkable(x, z) &&
            IsWalkable(x - r, z - r) &&
            IsWalkable(x + r, z - r) &&
            IsWalkable(x - r, z + r) &&
            IsWalkable(x + r, z + r);
    }

    public static void ResetGridCacheForTests() => PaintedGrids.Clear();

    private static PaintedGridEntry GetPaintedGrid(string mapId, IsoMapData data)
    {
        return PaintedGrids.GetOrAdd(mapId, (_, d) =>
        {
            var cells = GridCodec.Decode(d.Painted!.CollisionGrid, d.GridDim * d.GridDim);
            return new PaintedGridEntry(cells, d.GridDim, d.CellSize, d.HalfExtent);
        }, data);
    }

    public static IsoWorldPoint ResolveGridMovement(
        string mapId,
        IsoMapData data,
        double prevX,
        double prevZ,
        double targetX,
        double targetZ,
        double entityRadius = 0.55)
    {
        var grid = GetPaintedGrid(mapId, data);
        if (grid.IsFootprintWalkable(targetX, targetZ, entityRadius))
            return ClampToMap(mapId, targetX, targetZ);
        if (grid.IsFootprintWalkable(targetX, prevZ, entityRadius))
            return ClampToMap(mapId, targetX, prevZ);
        if (grid.IsFootprintWalkable(prevX, targetZ, entityRadius))
            return ClampToMap(mapId, prevX, targetZ);
        if (grid.IsFootprintWalkable(prevX, prevZ, entityRadius))
            return ClampToMap(mapId, prevX, prevZ);

        // Stuck inside a blocked cell (e.g. spawn/teleport): BFS ring search up to radius 16 cells
        int startGx = System.Math.Clamp((int)System.Math.Floor((prevX + grid.HalfExtent) / grid.CellSize), 0, grid.GridDim - 1);
        int startGz = System.Math.Clamp((int)System.Math.Floor((prevZ + grid.HalfExtent) / grid.CellSize), 0, grid.GridDim - 1);
        for (int r = 1; r <= 16; r++)
        {
            for (int dz = -r; dz <= r; dz++)
            {
                int nz = startGz + dz;
                if (nz < 0 || nz >= grid.GridDim) continue;
                for (int dx = -r; dx <= r; dx++)
                {
                    if (System.Math.Abs(dx) != r && System.Math.Abs(dz) != r) continue;
                    int nx = startGx + dx;
                    if (nx < 0 || nx >= grid.GridDim) continue;
                    double wx = -grid.HalfExtent + (nx + 0.5) * grid.CellSize;
                    double wz = -grid.HalfExtent + (nz + 0.5) * grid.CellSize;
                    if (grid.IsFootprintWalkable(wx, wz, entityRadius))
                        return ClampToMap(mapId, wx, wz);
                }
            }
        }
        return ClampToMap(mapId, prevX, prevZ);
    }

    private sealed class StaticColliderGrid
    {
        public readonly StaticCollider[] All;
        private readonly double _origin;
        private readonly int _dim;
        private readonly int[]?[] _cells;

        public StaticColliderGrid(List<StaticCollider> colliders, double halfExtent)
        {
            All = colliders.ToArray();
            var ext = System.Math.Max(ColliderCellSize, halfExtent + ColliderCellSize);
            _origin = -ext;
            _dim = System.Math.Max(1, (int)System.Math.Ceiling((ext * 2.0) / ColliderCellSize));
            var buckets = new List<int>[_dim * _dim];

            for (int i = 0; i < All.Length; i++)
            {
                var col = All[i];
                double minX, maxX, minZ, maxZ;
                if (col.Kind == "box")
                {
                    minX = col.MinX;
                    maxX = col.MaxX;
                    minZ = col.MinZ;
                    maxZ = col.MaxZ;
                }
                else
                {
                    minX = col.X - col.Radius;
                    maxX = col.X + col.Radius;
                    minZ = col.Z - col.Radius;
                    maxZ = col.Z + col.Radius;
                }

                int cx0 = ToCell(minX);
                int cx1 = ToCell(maxX);
                int cz0 = ToCell(minZ);
                int cz1 = ToCell(maxZ);
                for (int cz = cz0; cz <= cz1; cz++)
                {
                    int rowOffset = cz * _dim;
                    for (int cx = cx0; cx <= cx1; cx++)
                    {
                        int idx = rowOffset + cx;
                        var b = buckets[idx];
                        if (b is null)
                        {
                            b = new List<int>(4);
                            buckets[idx] = b;
                        }
                        b.Add(i);
                    }
                }
            }

            _cells = new int[_dim * _dim][];
            for (int i = 0; i < buckets.Length; i++)
            {
                if (buckets[i] is { Count: > 0 } list)
                    _cells[i] = list.ToArray();
            }
        }

        public int ToCell(double v)
        {
            int c = (int)System.Math.Floor((v - _origin) / ColliderCellSize);
            return System.Math.Clamp(c, 0, _dim - 1);
        }

        public int[]? GetCell(int cx, int cz) => _cells[cz * _dim + cx];
    }

    private static StaticColliderGrid GetColliderGrid(string mapId)
    {
        return ColliderGrids.GetOrAdd(mapId, static id =>
        {
            var cat = GameDataCatalog.Shared;
            var colliders = cat.GetMapStaticColliders(id);
            var ext = cat.Maps.TryGetValue(id, out var cfg) ? cfg.HalfExtent : 320.0;
            return new StaticColliderGrid(colliders, ext);
        });
    }
    public static IsoWorldPoint ClampToMap(string mapId, double x, double z, double margin = 2.0)
    {
        var ext = GameDataCatalog.Shared.Maps.TryGetValue(mapId, out var cfg) ? cfg.HalfExtent : 320.0;
        var limit = System.Math.Max(1.0, ext - margin);
        return new IsoWorldPoint(System.Math.Clamp(x, -limit, limit), System.Math.Clamp(z, -limit, limit));
    }

    public static bool IsInsideSafeZone(string mapId, double x, double z)
    {
        if (!GameDataCatalog.Shared.Maps.TryGetValue(mapId, out var cfg)) return false;
        return IsoProjection.Distance2D(x, z, cfg.SafeZone.X, cfg.SafeZone.Z) <= cfg.SafeZone.Radius;
    }

    public static double GetStarterVillageWallSignedDist(double x, double z)
    {
        var cat = GameDataCatalog.Shared;
        var ax = System.Math.Abs(x);
        var az = System.Math.Abs(z);
        var dBox = System.Math.Max(ax, az) - cat.StarterVillageWallHalf;
        var dDiag = (ax + az - cat.StarterVillageWallDiag) * (1.0 / System.Math.Sqrt(2.0));
        return System.Math.Max(dBox, dDiag);
    }

    public static CreekSamplePoint GetStarterVillageCreekEdges(double z)
    {
        var samples = GameDataCatalog.Shared.StarterVillageCreek;
        if (samples.Count == 0)
            return new CreekSamplePoint { Z = z, CenterX = 210, LeftX = 204, RightX = 216 };
        var cz = System.Math.Clamp(z, samples[0].Z, samples[^1].Z);
        var idxF = (cz - samples[0].Z) / 2.0;
        var i0 = System.Math.Clamp((int)System.Math.Floor(idxF), 0, samples.Count - 1);
        var i1 = System.Math.Min(samples.Count - 1, i0 + 1);
        var t = idxF - i0;
        var a = samples[i0];
        var b = samples[i1];
        return new CreekSamplePoint
        {
            Z = cz,
            CenterX = a.CenterX + (b.CenterX - a.CenterX) * t,
            LeftX = a.LeftX + (b.LeftX - a.LeftX) * t,
            RightX = a.RightX + (b.RightX - a.RightX) * t,
        };
    }

    public static double GetStarterVillageCreekCenterX(double z) => GetStarterVillageCreekEdges(z).CenterX;

    public static (double Dist, double Nx, double Nz, double NearestX, double NearestZ, double SegT) GetPolylineNearest(
        IReadOnlyList<Point2D> poly,
        double x,
        double z)
    {
        if (poly.Count == 0) return (double.PositiveInfinity, 1, 0, x, z, 0);
        if (poly.Count == 1)
        {
            var dx0 = x - poly[0].X;
            var dz0 = z - poly[0].Z;
            var d0 = System.Math.Sqrt(dx0 * dx0 + dz0 * dz0);
            return (d0, d0 > 1e-6 ? dx0 / d0 : 1, d0 > 1e-6 ? dz0 / d0 : 0, poly[0].X, poly[0].Z, 0);
        }

        double bestDistSq = double.PositiveInfinity;
        double bestX = poly[0].X;
        double bestZ = poly[0].Z;
        double bestSeg = 0;

        for (int i = 0; i < poly.Count - 1; i++)
        {
            var a = poly[i];
            var b = poly[i + 1];
            var abx = b.X - a.X;
            var abz = b.Z - a.Z;
            var abLenSq = abx * abx + abz * abz;
            var t = abLenSq > 1e-9 ? System.Math.Clamp(((x - a.X) * abx + (z - a.Z) * abz) / abLenSq, 0.0, 1.0) : 0.0;
            var px = a.X + abx * t;
            var pz = a.Z + abz * t;
            var dx = x - px;
            var dz = z - pz;
            var dSq = dx * dx + dz * dz;
            if (dSq < bestDistSq)
            {
                bestDistSq = dSq;
                bestX = px;
                bestZ = pz;
                bestSeg = (i + t) / (poly.Count - 1);
            }
        }

        var dist = System.Math.Sqrt(bestDistSq);
        var nx = dist > 1e-6 ? (x - bestX) / dist : 1.0;
        var nz = dist > 1e-6 ? (z - bestZ) / dist : 0.0;
        return (dist, nx, nz, bestX, bestZ, bestSeg);
    }

    public static bool IsPointInsideStaticCollider(string mapId, double x, double z, double padding = 0)
    {
        var grid = GetColliderGrid(mapId);
        if (grid.All.Length == 0) return false;

        int minCx = grid.ToCell(x - padding);
        int maxCx = grid.ToCell(x + padding);
        int minCz = grid.ToCell(z - padding);
        int maxCz = grid.ToCell(z + padding);
        double padSq = padding * padding;

        for (int cz = minCz; cz <= maxCz; cz++)
        {
            for (int cx = minCx; cx <= maxCx; cx++)
            {
                var cell = grid.GetCell(cx, cz);
                if (cell is null) continue;
                for (int k = 0; k < cell.Length; k++)
                {
                    var col = grid.All[cell[k]];
                    if (col.Kind == "box")
                    {
                        var clampedX = System.Math.Clamp(x, col.MinX, col.MaxX);
                        var clampedZ = System.Math.Clamp(z, col.MinZ, col.MaxZ);
                        var dx = x - clampedX;
                        var dz = z - clampedZ;
                        if (dx * dx + dz * dz < padSq) return true;
                    }
                    else
                    {
                        var dx = x - col.X;
                        var dz = z - col.Z;
                        var minD = col.Radius + padding;
                        if (dx * dx + dz * dz < minD * minD) return true;
                    }
                }
            }
        }
        return false;
    }

    public static IsoWorldPoint ResolveMapMovement(
        string mapId,
        double prevX,
        double prevZ,
        double targetX,
        double targetZ,
        double entityRadius = 0.55)
    {
        var cat = GameDataCatalog.Shared;
        if (cat.IsoMaps.TryGetValue(mapId, out var isoData) && !string.IsNullOrEmpty(isoData.Painted?.CollisionGrid))
        {
            return ResolveGridMovement(mapId, isoData, prevX, prevZ, targetX, targetZ, entityRadius);
        }
        var clampedStart = ClampToMap(mapId, targetX, targetZ);
        var x = clampedStart.X;
        var z = clampedStart.Z;

        var grid = GetColliderGrid(mapId);
        if (grid.All.Length > 0)
        {
            double radiusSq = entityRadius * entityRadius;
            Span<int> seen = stackalloc int[64];
            for (int iter = 0; iter < 3; iter++)
            {
                bool pushed = false;
                int minCx = grid.ToCell(x - entityRadius);
                int maxCx = grid.ToCell(x + entityRadius);
                int minCz = grid.ToCell(z - entityRadius);
                int maxCz = grid.ToCell(z + entityRadius);
                bool singleCell = minCx == maxCx && minCz == maxCz;
                int seenCount = 0;

                for (int cz = minCz; cz <= maxCz; cz++)
                {
                    for (int cx = minCx; cx <= maxCx; cx++)
                    {
                        var cell = grid.GetCell(cx, cz);
                        if (cell is null) continue;
                        for (int k = 0; k < cell.Length; k++)
                        {
                            int cIdx = cell[k];
                            if (!singleCell)
                            {
                                bool dup = false;
                                for (int s = 0; s < seenCount; s++)
                                {
                                    if (seen[s] == cIdx) { dup = true; break; }
                                }
                                if (dup) continue;
                                if (seenCount < seen.Length) seen[seenCount++] = cIdx;
                            }

                            var col = grid.All[cIdx];
                            if (col.Kind == "box")
                            {
                                var cxp = System.Math.Clamp(x, col.MinX, col.MaxX);
                                var czp = System.Math.Clamp(z, col.MinZ, col.MaxZ);
                                var dx = x - cxp;
                                var dz = z - czp;
                                var distSq = dx * dx + dz * dz;
                                if (distSq >= radiusSq) continue;

                                pushed = true;
                                var dist = System.Math.Sqrt(distSq);
                                if (dist > 1e-5)
                                {
                                    var push = entityRadius - dist;
                                    x += (dx / dist) * push;
                                    z += (dz / dist) * push;
                                }
                                else
                                {
                                    if (prevZ > col.MaxZ) z = col.MaxZ + entityRadius;
                                    else if (prevZ < col.MinZ) z = col.MinZ - entityRadius;
                                    else if (prevX < col.MinX) x = col.minXSafe(entityRadius);
                                    else if (prevX > col.MaxX) x = col.MaxX + entityRadius;
                                    else
                                    {
                                        var dLeft = x - col.MinX;
                                        var dRight = col.MaxX - x;
                                        var dTop = z - col.MinZ;
                                        var dBottom = col.MaxZ - z;
                                        var minD = System.Math.Min(System.Math.Min(dLeft, dRight), System.Math.Min(dTop, dBottom));
                                        if (minD == dLeft) x = col.MinX - entityRadius;
                                        else if (minD == dRight) x = col.MaxX + entityRadius;
                                        else if (minD == dTop) z = col.MinZ - entityRadius;
                                        else z = col.MaxZ + entityRadius;
                                    }
                                }
                            }
                            else
                            {
                                var dx = x - col.X;
                                var dz = z - col.Z;
                                var minDist = col.Radius + entityRadius;
                                var distSq = dx * dx + dz * dz;
                                if (distSq >= minDist * minDist) continue;

                                pushed = true;
                                var dist = System.Math.Sqrt(distSq);
                                if (dist > 1e-5)
                                {
                                    var push = minDist - dist;
                                    x += (dx / dist) * push;
                                    z += (dz / dist) * push;
                                }
                                else
                                {
                                    var pdx = prevX - col.X;
                                    var pdz = prevZ - col.Z;
                                    var pDist = System.Math.Sqrt(pdx * pdx + pdz * pdz);
                                    if (pDist > 1e-5)
                                    {
                                        x = col.X + (pdx / pDist) * minDist;
                                        z = col.Z + (pdz / pDist) * minDist;
                                    }
                                    else
                                    {
                                        z = col.Z + minDist;
                                    }
                                }
                            }
                        }
                    }
                }
                if (!pushed) break;
            }
        }

        if (mapId == "starter_village")
        {
            var invSqrt2 = 1.0 / System.Math.Sqrt(2.0);
            var halfBand = cat.StarterVillageWallThicknessHalf + entityRadius;
            var prevD = GetStarterVillageWallSignedDist(prevX, prevZ);
            var pushInward = prevD < 0;
            var targetD = pushInward ? -halfBand : halfBand;
            for (int iter = 0; iter < 2; iter++)
            {
                if (System.Math.Abs(x) < cat.StarterVillageWallGateHalf || System.Math.Abs(z) < cat.StarterVillageWallGateHalf)
                    break;
                var ax = System.Math.Abs(x);
                var az = System.Math.Abs(z);
                var dBox = System.Math.Max(ax, az) - cat.StarterVillageWallHalf;
                var dDiag = (ax + az - cat.StarterVillageWallDiag) * invSqrt2;
                var dOct = System.Math.Max(dBox, dDiag);
                var crossedWall = (pushInward && dOct > -halfBand) || (!pushInward && dOct < halfBand);
                if (!crossedWall) break;
                if (dBox >= dDiag)
                {
                    if (ax >= az)
                    {
                        var sx = x != 0 ? System.Math.Sign(x) : (prevX != 0 ? System.Math.Sign(prevX) : 1);
                        x = sx * (cat.StarterVillageWallHalf + targetD);
                    }
                    else
                    {
                        var sz = z != 0 ? System.Math.Sign(z) : (prevZ != 0 ? System.Math.Sign(prevZ) : 1);
                        z = sz * (cat.StarterVillageWallHalf + targetD);
                    }
                }
                else
                {
                    var delta = (targetD - dDiag) * invSqrt2;
                    var sx = x != 0 ? System.Math.Sign(x) : (prevX != 0 ? System.Math.Sign(prevX) : 1);
                    var sz = z != 0 ? System.Math.Sign(z) : (prevZ != 0 ? System.Math.Sign(prevZ) : 1);
                    x += sx * delta;
                    z += sz * delta;
                }
            }

            // 东清溪阻挡与三座木拱桥放行
            double? nearBridgeZ = null;
            foreach (var bz in cat.StarterVillageBridgeZs)
            {
                if (System.Math.Abs(z - bz) < cat.StarterVillageBridgeRailOuterZ)
                {
                    nearBridgeZ = bz;
                    break;
                }
            }
            var edges = GetStarterVillageCreekEdges(z);
            var minSafeX = edges.LeftX - entityRadius;
            var maxSafeX = edges.RightX + entityRadius;
            var inRiverX = x > minSafeX && x < maxSafeX;

            if (nearBridgeZ.HasValue)
            {
                var bz = nearBridgeZ.Value;
                var deckLimit = cat.StarterVillageBridgeDeckHalfZ - entityRadius * 0.4;
                var onBridgeDeckX = System.Math.Abs(x - edges.CenterX) <= cat.StarterVillageBridgeHalfX;
                if (onBridgeDeckX && System.Math.Abs(z - bz) > deckLimit)
                {
                    var prevOnBridgeX = System.Math.Abs(prevX - GetStarterVillageCreekEdges(prevZ).CenterX) <= cat.StarterVillageBridgeHalfX;
                    if (prevOnBridgeX && System.Math.Abs(prevZ - bz) <= deckLimit)
                    {
                        z = bz + (z >= bz ? deckLimit : -deckLimit);
                    }
                    else if (inRiverX)
                    {
                        var railOut = cat.StarterVillageBridgeRailOuterZ;
                        z = z >= bz ? bz + railOut : bz - railOut;
                    }
                }
            }
            else if (inRiverX)
            {
                var prevEdges = GetStarterVillageCreekEdges(prevZ);
                if (prevX <= prevEdges.CenterX) x = minSafeX;
                else x = maxSafeX;
            }
        }
        else if (mapId == "taoxi_road")
        {
            // 双青峰山寨四面闭合木栅围墙
            foreach (var sh in cat.TaoxiStrongholds)
            {
                var prevIn = System.Math.Abs(prevX - sh.Cx) < sh.Half && System.Math.Abs(prevZ - sh.Cz) < sh.Half;
                var southGate = System.Math.Abs(x - sh.Cx) < sh.GateGapHalf && z > sh.Cz;
                var thick = 1.0 + entityRadius;
                if (southGate) continue;
                var minX = sh.Cx - sh.Half;
                var maxX = sh.Cx + sh.Half;
                var minZ = sh.Cz - sh.Half;
                var maxZ = sh.Cz + sh.Half;
                if (prevIn)
                {
                    if (x < minX + thick) x = minX + thick;
                    if (x > maxX - thick) x = maxX - thick;
                    if (z < minZ + thick) z = minZ + thick;
                    if (z > maxZ - thick) z = maxZ - thick;
                }
                else if (x > minX - thick && x < maxX + thick && z > minZ - thick && z < maxZ + thick)
                {
                    var dL = System.Math.Abs(x - (minX - thick));
                    var dR = System.Math.Abs(maxX + thick - x);
                    var dT = System.Math.Abs(z - (minZ - thick));
                    var dB = System.Math.Abs(maxZ + thick - z);
                    var m = System.Math.Min(System.Math.Min(dL, dR), System.Math.Min(dT, dB));
                    if (m == dL) x = minX - thick;
                    else if (m == dR) x = maxX + thick;
                    else if (m == dT) z = minZ - thick;
                    else z = maxZ + thick;
                }
            }

            // 桃溪曲线河道与三座拱桥
            var poly = cat.TaoxiCreekPolyline;
            if (poly.Count >= 2)
            {
                var onBridge = false;
                foreach (var br in cat.TaoxiBridges)
                {
                    var dAlong = System.Math.Abs(br.Axis == "ew" ? x - br.X : z - br.Z);
                    var dAcross = System.Math.Abs(br.Axis == "ew" ? z - br.Z : x - br.X);
                    if (dAlong <= br.HalfAlong && dAcross <= br.DeckHalfAcross)
                    {
                        onBridge = true;
                        break;
                    }
                }
                if (!onBridge)
                {
                    var nearest = GetPolylineNearest(poly, x, z);
                    var safeDist = cat.TaoxiCreekHalfWidth + entityRadius;
                    if (nearest.Dist < safeDist)
                    {
                        var prevNearest = GetPolylineNearest(poly, prevX, prevZ);
                        var nx = prevNearest.Dist > 1e-4 ? prevNearest.Nx : nearest.Nx;
                        var nz = prevNearest.Dist > 1e-4 ? prevNearest.Nz : nearest.Nz;
                        x = nearest.NearestX + nx * safeDist;
                        z = nearest.NearestZ + nz * safeDist;
                    }
                }
            }
        }
        else
        {
            var river = cat.GetMapRiverSpec(mapId);
            if (river is not null && river.ControlPoints.Count >= 2)
            {
                var poly = cat.GetMapRiverPolyline(mapId);
                if (poly.Count < 2) poly = river.ControlPoints;
                var onBridge = false;
                foreach (var br in river.Bridges)
                {
                    var dAlong = System.Math.Abs(br.Axis == "ew" ? x - br.X : z - br.Z);
                    var dAcross = System.Math.Abs(br.Axis == "ew" ? z - br.Z : x - br.X);
                    if (dAlong <= br.HalfAlong && dAcross <= br.DeckHalfAcross)
                    {
                        onBridge = true;
                        break;
                    }
                }
                if (!onBridge)
                {
                    var nearest = GetPolylineNearest(poly, x, z);
                    var safeDist = river.HalfWidth + entityRadius;
                    if (nearest.Dist < safeDist)
                    {
                        var prevNearest = GetPolylineNearest(poly, prevX, prevZ);
                        var nx = prevNearest.Dist > 1e-4 ? prevNearest.Nx : nearest.Nx;
                        var nz = prevNearest.Dist > 1e-4 ? prevNearest.Nz : nearest.Nz;
                        x = nearest.NearestX + nx * safeDist;
                        z = nearest.NearestZ + nz * safeDist;
                    }
                }
            }
        }

        return ClampToMap(mapId, x, z);
    }

    public static double GetTerrainHeight(string mapId, double x, double z)
    {
        if (IsInsideSafeZone(mapId, x, z)) return 0;
        if (!GameDataCatalog.Shared.Maps.TryGetValue(mapId, out var cfg)) return 0;
        var distFromSafe = IsoProjection.Distance2D(x, z, cfg.SafeZone.X, cfg.SafeZone.Z) - cfg.SafeZone.Radius;
        var blend = System.Math.Clamp(distFromSafe / 28.0, 0.0, 1.0);

        if (mapId == "starter_village")
        {
            var wave = System.Math.Sin(x * 0.022) * System.Math.Cos(z * 0.022) * 0.32 + System.Math.Sin((x + z) * 0.012) * 0.18;
            var southWet = (1 - IsoProjection.SmoothStep(55, 85, System.Math.Abs(x))) * IsoProjection.SmoothStep(115, 130, z) * (1 - IsoProjection.SmoothStep(175, 200, z));
            var eastWet = IsoProjection.SmoothStep(135, 148, x) * (1 - IsoProjection.SmoothStep(192, 215, x)) * (1 - IsoProjection.SmoothStep(60, 88, System.Math.Abs(z)));
            var westWet = IsoProjection.SmoothStep(-132, -145, x) * (1 - IsoProjection.SmoothStep(-192, -218, x)) * (1 - IsoProjection.SmoothStep(60, 88, System.Math.Abs(z)));
            var wetlandMask = System.Math.Min(1.0, southWet + eastWet + westWet);
            var mapleSlope = IsoProjection.SmoothStep(-112, -145, z) * (1 - IsoProjection.SmoothStep(-215, -245, z)) * IsoProjection.SmoothStep(-115, -75, x) * (1 - IsoProjection.SmoothStep(225, 260, x)) * 0.88;
            var westHighland = IsoProjection.SmoothStep(-165, -235, x) * 1.15;
            var northHighland = IsoProjection.SmoothStep(-185, -255, z) * 1.25;
            var neHighland = IsoProjection.SmoothStep(155, 215, x) * IsoProjection.SmoothStep(-165, -225, z) * 1.1;
            var h = (wave * (1 - wetlandMask * 0.72) + mapleSlope + westHighland + northHighland + neHighland) * blend;
            return System.Math.Round(h, 3);
        }
        if (cfg.TerrainParadigm == "C")
        {
            var t = System.Math.Clamp((162 - z) / 332.0, 0.0, 1.0);
            var slope = t * t * (3 - 2 * t) * 11.5;
            var plateau = z <= -165 ? 0 : System.Math.Sin(x * 0.025) * System.Math.Cos(z * 0.022) * 0.35;
            return System.Math.Round((slope + plateau) * blend, 3);
        }
        if (cfg.TerrainParadigm == "paragon")
        {
            var radial = System.Math.Clamp((System.Math.Sqrt(x * x + z * z) - cfg.SafeZone.Radius) / 70.0, 0.0, 1.0);
            return System.Math.Round((radial * 1.8 + System.Math.Sin(x * 0.03) * System.Math.Cos(z * 0.03) * 0.35) * blend, 3);
        }
        return System.Math.Round((System.Math.Sin(x * 0.024) * System.Math.Cos(z * 0.024) * 0.65 + System.Math.Sin((x + z) * 0.013) * 0.35) * blend, 3);
    }

    private static double minXSafe(this StaticCollider col, double radius) => col.MinX - radius;
}
