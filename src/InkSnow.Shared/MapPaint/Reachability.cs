using InkSnow.Shared.Data;
using InkSnow.Shared.Math;

namespace InkSnow.Shared.MapPaint;

public sealed record ReachabilityTarget(string Kind, string Id, double X, double Z);

public sealed record ReachabilityFinding(string Severity, string Message, double X, double Z);

public sealed record ReachabilityReport(
    int OriginGx,
    int OriginGz,
    int ReachableCells,
    int TotalWalkableCells,
    List<ReachabilityFinding> Findings,
    List<(int Gx, int Gz)> UnreachablePoints)
{
    public bool Ok => Findings.All(f => f.Severity != "error");
}

public static class Reachability
{
    private static readonly (int Dx, int Dz)[] Neighbors8 =
    [
        (1, 0), (-1, 0), (0, 1), (0, -1),
        (1, 1), (-1, 1), (1, -1), (-1, -1),
    ];

    public static ReachabilityReport Check(
        IsoMapData mapData,
        byte[] terrain,
        byte[] collision,
        GameDataCatalog? catalog = null)
    {
        int dim = mapData.GridDim;
        double cellSize = mapData.CellSize;
        double ext = mapData.HalfExtent;

        (int Gx, int Gz) WorldToCell(double wx, double wz)
        {
            int gx = System.Math.Clamp((int)System.Math.Floor((wx + ext) / cellSize), 0, dim - 1);
            int gz = System.Math.Clamp((int)System.Math.Floor((wz + ext) / cellSize), 0, dim - 1);
            return (gx, gz);
        }

        (double X, double Z) CellToWorld(int gx, int gz) =>
            (-ext + (gx + 0.5) * cellSize, -ext + (gz + 0.5) * cellSize);

        bool IsWalkable(int gx, int gz)
        {
            if (gx < 0 || gx >= dim || gz < 0 || gz >= dim) return false;
            return (collision[gz * dim + gx] & IsoCellFlag.Blocked) == 0;
        }

        (int Gx, int Gz)? FindNearestWalkable(int gx, int gz, int maxR = 16)
        {
            if (IsWalkable(gx, gz)) return (gx, gz);
            for (int r = 1; r <= maxR; r++)
            {
                for (int dz = -r; dz <= r; dz++)
                {
                    for (int dx = -r; dx <= r; dx++)
                    {
                        if (System.Math.Abs(dx) != r && System.Math.Abs(dz) != r) continue;
                        int nx = gx + dx, nz = gz + dz;
                        if (IsWalkable(nx, nz)) return (nx, nz);
                    }
                }
            }
            return null;
        }

        var findings = new List<ReachabilityFinding>();
        var unreachablePts = new List<(int Gx, int Gz)>();

        // Determine BFS origin: safe zone center -> catalog spawn point -> (0,0)
        double originX = 0, originZ = 0;
        var safeZone = mapData.Zones.FirstOrDefault(z => z.IsSafe);
        if (safeZone is not null)
        {
            originX = safeZone.X;
            originZ = safeZone.Z;
        }
        else if (catalog is not null && catalog.Maps.TryGetValue(mapData.MapId, out var mapCfg))
        {
            originX = mapCfg.SafeZone.Radius > 0 ? mapCfg.SafeZone.X : mapCfg.SpawnPoint.X;
            originZ = mapCfg.SafeZone.Radius > 0 ? mapCfg.SafeZone.Z : mapCfg.SpawnPoint.Z;
        }

        var rawOrigin = WorldToCell(originX, originZ);
        var origin = FindNearestWalkable(rawOrigin.Gx, rawOrigin.Gz, 24);
        if (origin is null)
        {
            findings.Add(new ReachabilityFinding("error", $"Origin ({originX:F1}, {originZ:F1}) has no nearby walkable cell.", originX, originZ));
            return new ReachabilityReport(rawOrigin.Gx, rawOrigin.Gz, 0, 0, findings, [rawOrigin]);
        }
        if (origin.Value != rawOrigin)
        {
            findings.Add(new ReachabilityFinding("warn", $"Origin ({originX:F1}, {originZ:F1}) is blocked; nudged to walkable cell ({origin.Value.Gx}, {origin.Value.Gz}).", originX, originZ));
        }

        // 8-neighbor BFS over walkable cells
        int totalCells = dim * dim;
        var visited = new bool[totalCells];
        var queue = new int[totalCells];
        int head = 0, tail = 0;
        int startIdx = origin.Value.Gz * dim + origin.Value.Gx;
        visited[startIdx] = true;
        queue[tail++] = startIdx;

        while (head < tail)
        {
            int idx = queue[head++];
            int cx = idx % dim;
            int cz = idx / dim;
            for (int i = 0; i < 8; i++)
            {
                int nx = cx + Neighbors8[i].Dx;
                int nz = cz + Neighbors8[i].Dz;
                if (nx < 0 || nx >= dim || nz < 0 || nz >= dim) continue;
                int nIdx = nz * dim + nx;
                if (visited[nIdx]) continue;
                if ((collision[nIdx] & IsoCellFlag.Blocked) != 0) continue;
                visited[nIdx] = true;
                queue[tail++] = nIdx;
            }
        }

        int totalWalkable = 0;
        for (int i = 0; i < totalCells; i++)
        {
            if ((collision[i] & IsoCellFlag.Blocked) == 0) totalWalkable++;
        }

        // Gather targets
        var targets = new List<ReachabilityTarget>();
        foreach (var go in mapData.GameObjects)
        {
            targets.Add(new ReachabilityTarget("gameObject", go.Id, go.X, go.Z));
            if (go.TargetMapId == mapData.MapId && go.TargetX.HasValue && go.TargetZ.HasValue)
                targets.Add(new ReachabilityTarget("portalEntry", $"{mapData.MapId}:{go.Id}", go.TargetX.Value, go.TargetZ.Value));
        }

        if (catalog is not null)
        {
            if (catalog.Maps.TryGetValue(mapData.MapId, out var cfg))
                targets.Add(new ReachabilityTarget("spawnPoint", mapData.MapId, cfg.SpawnPoint.X, cfg.SpawnPoint.Z));

            foreach (var npc in catalog.GetNpcsForMap(mapData.MapId).OrderBy(n => n.Id, StringComparer.Ordinal))
                targets.Add(new ReachabilityTarget("npc", npc.Id, npc.X, npc.Z));

            foreach (var sz in catalog.GetSpawnZonesForMap(mapData.MapId).OrderBy(z => z.Id, StringComparer.Ordinal))
                targets.Add(new ReachabilityTarget("spawnZone", sz.Id, (sz.XMin + sz.XMax) * 0.5, (sz.ZMin + sz.ZMax) * 0.5));

            foreach (var (otherMapId, otherData) in catalog.IsoMaps.OrderBy(kv => kv.Key, StringComparer.Ordinal))
            {
                if (otherMapId == mapData.MapId) continue;
                foreach (var go in otherData.GameObjects)
                {
                    if (go.TargetMapId == mapData.MapId && go.TargetX.HasValue && go.TargetZ.HasValue)
                        targets.Add(new ReachabilityTarget("portalEntry", $"{otherMapId}:{go.Id}", go.TargetX.Value, go.TargetZ.Value));
                }
            }
        }

        // Exit terrain connected component centroids
        var exitVisited = new bool[totalCells];
        int exitCompId = 0;
        var exitQueue = new List<int>(64);
        for (int gz = 0; gz < dim; gz++)
        {
            for (int gx = 0; gx < dim; gx++)
            {
                int idx = gz * dim + gx;
                if (exitVisited[idx] || terrain[idx] != (byte)PaintTerrainId.Exit) continue;
                exitQueue.Clear();
                exitVisited[idx] = true;
                exitQueue.Add(idx);
                long sumX = 0, sumZ = 0;
                for (int q = 0; q < exitQueue.Count; q++)
                {
                    int cur = exitQueue[q];
                    int cx = cur % dim;
                    int cz = cur / dim;
                    sumX += cx;
                    sumZ += cz;
                    for (int i = 0; i < 8; i++)
                    {
                        int nx = cx + Neighbors8[i].Dx;
                        int nz = cz + Neighbors8[i].Dz;
                        if (nx < 0 || nx >= dim || nz < 0 || nz >= dim) continue;
                        int nIdx = nz * dim + nx;
                        if (exitVisited[nIdx] || terrain[nIdx] != (byte)PaintTerrainId.Exit) continue;
                        exitVisited[nIdx] = true;
                        exitQueue.Add(nIdx);
                    }
                }
                double meanGx = (double)sumX / exitQueue.Count;
                double meanGz = (double)sumZ / exitQueue.Count;
                var w = CellToWorld((int)System.Math.Round(meanGx), (int)System.Math.Round(meanGz));
                targets.Add(new ReachabilityTarget("exit", $"exit_{exitCompId++}", w.X, w.Z));
            }
        }

        // Check every target
        foreach (var tgt in targets)
        {
            var rawCell = WorldToCell(tgt.X, tgt.Z);
            var cell = rawCell;
            if (!IsWalkable(rawCell.Gx, rawCell.Gz))
            {
                var nudged = FindNearestWalkable(rawCell.Gx, rawCell.Gz, 16);
                if (nudged is null)
                {
                    findings.Add(new ReachabilityFinding("error", $"{tgt.Kind} '{tgt.Id}' at ({tgt.X:F1}, {tgt.Z:F1}) is blocked with no walkable cell within 16 cells.", tgt.X, tgt.Z));
                    unreachablePts.Add(rawCell);
                    continue;
                }
                findings.Add(new ReachabilityFinding("warn", $"{tgt.Kind} '{tgt.Id}' at ({tgt.X:F1}, {tgt.Z:F1}) is on a blocked cell; checked nearest walkable ({nudged.Value.Gx}, {nudged.Value.Gz}).", tgt.X, tgt.Z));
                cell = nudged.Value;
            }
            if (!visited[cell.Gz * dim + cell.Gx])
            {
                findings.Add(new ReachabilityFinding("error", $"{tgt.Kind} '{tgt.Id}' at ({tgt.X:F1}, {tgt.Z:F1}) is unreachable from safe zone origin.", tgt.X, tgt.Z));
                unreachablePts.Add(cell);
            }
        }

        return new ReachabilityReport(origin.Value.Gx, origin.Value.Gz, tail, totalWalkable, findings, unreachablePts);
    }
}
