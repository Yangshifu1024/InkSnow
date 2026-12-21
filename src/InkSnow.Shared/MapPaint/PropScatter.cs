using InkSnow.Shared.Data;

namespace InkSnow.Shared.MapPaint;

public static class PropScatter
{
    private struct XorShift64
    {
        private ulong _state;

        public XorShift64(ulong seed)
        {
            _state = seed == 0 ? 0x9E3779B97F4A7C15UL : seed;
        }

        public ulong NextU64()
        {
            ulong x = _state;
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            _state = x;
            return x;
        }

        public double NextDouble() => (NextU64() >> 11) * (1.0 / (1UL << 53));

        public bool NextBool() => (NextU64() & 1UL) == 1UL;
    }

    public static ulong Fnv1a64(string text)
    {
        const ulong offset = 14695981039346656037UL;
        const ulong prime = 1099511628211UL;
        ulong hash = offset;
        foreach (char c in text)
        {
            hash ^= (byte)(c & 0xFF);
            hash *= prime;
            hash ^= (byte)((c >> 8) & 0xFF);
            hash *= prime;
        }
        return hash;
    }

    private sealed class SpatialPoints
    {
        private readonly double _cellSize;
        private readonly double _origin;
        private readonly int _dim;
        private readonly List<(double X, double Z)>?[] _buckets;

        public SpatialPoints(double halfExtent, double cellSize)
        {
            _cellSize = System.Math.Max(1.0, cellSize);
            _origin = -halfExtent;
            _dim = System.Math.Max(1, (int)System.Math.Ceiling(halfExtent * 2.0 / _cellSize));
            _buckets = new List<(double X, double Z)>?[_dim * _dim];
        }

        private int ToIdx(double v) => System.Math.Clamp((int)System.Math.Floor((v - _origin) / _cellSize), 0, _dim - 1);

        public bool CanPlace(double x, double z, double minDist)
        {
            double minSq = minDist * minDist;
            int minX = ToIdx(x - minDist);
            int maxX = ToIdx(x + minDist);
            int minZ = ToIdx(z - minDist);
            int maxZ = ToIdx(z + minDist);
            for (int cz = minZ; cz <= maxZ; cz++)
            {
                int row = cz * _dim;
                for (int cx = minX; cx <= maxX; cx++)
                {
                    var b = _buckets[row + cx];
                    if (b is null) continue;
                    for (int i = 0; i < b.Count; i++)
                    {
                        double dx = x - b[i].X;
                        double dz = z - b[i].Z;
                        if (dx * dx + dz * dz < minSq) return false;
                    }
                }
            }
            return true;
        }

        public void Add(double x, double z)
        {
            int idx = ToIdx(z) * _dim + ToIdx(x);
            var b = _buckets[idx];
            if (b is null)
            {
                b = new List<(double X, double Z)>(4);
                _buckets[idx] = b;
            }
            b.Add((x, z));
        }
    }

    private sealed record CandidateProp(string Region, string AssetKey, bool IsLandmark, double X, double Z, double Scale, bool FlipX);

    public static (List<IsoPropSpec> Props, List<string> Warnings) Generate(
        string mapId,
        int gridDim,
        double cellSize,
        double halfExtent,
        byte[] terrain,
        BiomeSpec biome,
        ManualSpec manual)
    {
        var warnings = new List<string>();
        ulong seed = Fnv1a64(mapId) ^ (ulong)(uint)biome.Seed;
        var rng = new XorShift64(seed);

        bool IsForbiddenTerrain(byte t) => (PaintTerrainId)t is
            PaintTerrainId.Dirt or PaintTerrainId.Stone or PaintTerrainId.Exit or PaintTerrainId.Wall;

        bool IsWater(byte t) => (PaintTerrainId)t is PaintTerrainId.DeepWater or PaintTerrainId.ShallowWater;

        bool IsAdjacentTo(int gx, int gz, Func<byte, bool> pred)
        {
            for (int dz = -1; dz <= 1; dz++)
            {
                int nz = gz + dz;
                if (nz < 0 || nz >= gridDim) continue;
                for (int dx = -1; dx <= 1; dx++)
                {
                    if (dx == 0 && dz == 0) continue;
                    int nx = gx + dx;
                    if (nx < 0 || nx >= gridDim) continue;
                    if (pred(terrain[nz * gridDim + nx])) return true;
                }
            }
            return false;
        }

        // Precompute exclusion boxes from manual props expanded by 1.5 cells
        double pad = 1.5 * cellSize;
        var manualBoxes = new List<(double MinX, double MaxX, double MinZ, double MaxZ)>(manual.Props.Count);
        foreach (var mp in manual.Props)
        {
            double hw = System.Math.Max(cellSize * 0.5, mp.W * 0.5) + pad;
            double hd = System.Math.Max(cellSize * 0.5, mp.D * 0.5) + pad;
            manualBoxes.Add((mp.X - hw, mp.X + hw, mp.Z - hd, mp.Z + hd));
        }

        bool IsExcluded(double wx, double wz)
        {
            for (int i = 0; i < manual.Exclusions.Count; i++)
            {
                var ex = manual.Exclusions[i];
                double dx = wx - ex.X;
                double dz = wz - ex.Z;
                if (dx * dx + dz * dz <= ex.R * ex.R) return true;
            }
            for (int i = 0; i < manualBoxes.Count; i++)
            {
                var b = manualBoxes[i];
                if (wx >= b.MinX && wx <= b.MaxX && wz >= b.MinZ && wz <= b.MaxZ) return true;
            }
            return false;
        }

        // Precompute dense forest edge distance across the entire DenseForest family
        int edgeBand = System.Math.Max(1, new[]
        {
            biome.Scatter.DenseForest?.EdgeBand ?? 3,
            biome.Scatter.DenseForestB?.EdgeBand ?? 3,
            biome.Scatter.DenseForestC?.EdgeBand ?? 3,
        }.Max());
        var denseEdgeDist = new byte[gridDim * gridDim];
        for (int gz = 0; gz < gridDim; gz++)
        {
            for (int gx = 0; gx < gridDim; gx++)
            {
                int idx = gz * gridDim + gx;
                if (!PaintTerrain.IsDenseFamily(terrain[idx])) continue;
                byte minD = (byte)(edgeBand + 1);
                for (int r = 1; r <= edgeBand; r++)
                {
                    bool foundNonDense = false;
                    for (int dz = -r; dz <= r && !foundNonDense; dz++)
                    {
                        int nz = gz + dz;
                        for (int dx = -r; dx <= r; dx++)
                        {
                            if (System.Math.Abs(dx) != r && System.Math.Abs(dz) != r) continue;
                            int nx = gx + dx;
                            if (nx < 0 || nx >= gridDim || nz < 0 || nz >= gridDim ||
                                !PaintTerrain.IsDenseFamily(terrain[nz * gridDim + nx]))
                            {
                                foundNonDense = true;
                                break;
                            }
                        }
                    }
                    if (foundNonDense)
                    {
                        minD = (byte)r;
                        break;
                    }
                }
                denseEdgeDist[idx] = minD;
            }
        }

        var regionBuckets = new Dictionary<string, List<CandidateProp>>(StringComparer.Ordinal);
        List<CandidateProp> GetBucket(string name)
        {
            if (!regionBuckets.TryGetValue(name, out var list))
            {
                list = [];
                regionBuckets[name] = list;
            }
            return list;
        }

        static string PickWeighted(List<ScatterAssetEntry> assets, ref XorShift64 rng)
        {
            int total = 0;
            for (int i = 0; i < assets.Count; i++)
                total += System.Math.Max(1, assets[i].Weight);
            if (total <= 0) return string.Empty;
            int roll = (int)(rng.NextU64() % (ulong)total);
            for (int i = 0; i < assets.Count; i++)
            {
                roll -= System.Math.Max(1, assets[i].Weight);
                if (roll < 0) return assets[i].Key;
            }
            return assets[^1].Key;
        }

        void ScatterCells(string regionName, List<ScatterAssetEntry> assets, double spacing, double chance, bool isLandmark, Func<int, int, byte, bool> filter)
        {
            if (assets.Count == 0 || spacing <= 0 || chance <= 0) return;
            var placed = new SpatialPoints(halfExtent, System.Math.Max(2.0, spacing));
            var bucket = GetBucket(regionName);

            for (int gz = 0; gz < gridDim; gz++)
            {
                for (int gx = 0; gx < gridDim; gx++)
                {
                    byte t = terrain[gz * gridDim + gx];
                    if (!filter(gx, gz, t)) continue;
                    double wx = -halfExtent + (gx + 0.15 + rng.NextDouble() * 0.70) * cellSize;
                    double wz = -halfExtent + (gz + 0.15 + rng.NextDouble() * 0.70) * cellSize;
                    if (IsExcluded(wx, wz)) continue;
                    if (!placed.CanPlace(wx, wz, spacing)) continue;
                    if (rng.NextDouble() > chance) continue;
                    string key = PickWeighted(assets, ref rng);
                    if (string.IsNullOrEmpty(key)) continue;
                    placed.Add(wx, wz);
                    double scale = System.Math.Round(0.85 + rng.NextDouble() * 0.30, 3);
                    bool flipX = rng.NextBool();
                    bucket.Add(new CandidateProp(regionName, key, isLandmark, System.Math.Round(wx, 2), System.Math.Round(wz, 2), scale, flipX));
                }
            }
        }

        // Fixed deterministic order of regions
        (byte Id, string Region, DenseForestScatterRule? Rule)[] densePasses =
        [
            ((byte)PaintTerrainId.DenseForest, "denseForest", biome.Scatter.DenseForest),
            ((byte)PaintTerrainId.DenseForestB, "denseForestB", biome.Scatter.DenseForestB ?? biome.Scatter.DenseForest),
            ((byte)PaintTerrainId.DenseForestC, "denseForestC", biome.Scatter.DenseForestC ?? biome.Scatter.DenseForest),
        ];
        // Shared spatial grid across dense variants so trees don't overlap on variant boundaries
        double minDenseSpacing = 2.0;
        bool anyDense = false;
        foreach (var (_, _, dr) in densePasses)
        {
            if (dr is null || dr.Assets.Count == 0) continue;
            anyDense = true;
            minDenseSpacing = System.Math.Max(minDenseSpacing, System.Math.Min(dr.EdgeSpacing, dr.InteriorSpacing));
        }
        if (anyDense)
        {
            var placed = new SpatialPoints(halfExtent, minDenseSpacing);
            foreach (var (tid, rName, df) in densePasses)
            {
                if (df is null || df.Assets.Count == 0) continue;
                var bucket = GetBucket(rName);
                int rBand = System.Math.Max(1, df.EdgeBand);
                for (int pass = 0; pass < 2; pass++)
                {
                    bool edgePass = pass == 0;
                    double spacing = edgePass ? df.EdgeSpacing : df.InteriorSpacing;
                    if (spacing <= 0) continue;
                    for (int gz = 0; gz < gridDim; gz++)
                    {
                        for (int gx = 0; gx < gridDim; gx++)
                        {
                            int idx = gz * gridDim + gx;
                            if (terrain[idx] != tid) continue;
                            bool isEdge = denseEdgeDist[idx] <= rBand;
                            if (isEdge != edgePass) continue;
                            double wx = -halfExtent + (gx + 0.15 + rng.NextDouble() * 0.70) * cellSize;
                            double wz = -halfExtent + (gz + 0.15 + rng.NextDouble() * 0.70) * cellSize;
                            if (IsExcluded(wx, wz)) continue;
                            if (!placed.CanPlace(wx, wz, spacing)) continue;
                            string key = PickWeighted(df.Assets, ref rng);
                            if (string.IsNullOrEmpty(key)) continue;
                            placed.Add(wx, wz);
                            double scale = System.Math.Round(0.85 + rng.NextDouble() * 0.30, 3);
                            bucket.Add(new CandidateProp(rName, key, false, System.Math.Round(wx, 2), System.Math.Round(wz, 2), scale, rng.NextBool()));
                        }
                    }
                }
            }
        }

        if (biome.Scatter.CliffInterior is { } ci)
        {
            ScatterCells("cliffInterior", ci.Assets, ci.Spacing, ci.Chance, true,
                (_, _, t) => t == (byte)PaintTerrainId.Cliff);
        }

        if (biome.Scatter.CliffEdge is { } ce)
        {
            ScatterCells("cliffEdge", ce.Assets, ce.Spacing, ce.Chance, false,
                (gx, gz, t) => !IsForbiddenTerrain(t) && !IsWater(t) && t != (byte)PaintTerrainId.Cliff && !PaintTerrain.IsDenseFamily(t) &&
                               IsAdjacentTo(gx, gz, n => n == (byte)PaintTerrainId.Cliff));
        }

        if (biome.Scatter.Shore is { } sh)
        {
            ScatterCells("shore", sh.Assets, sh.Spacing, sh.Chance, false,
                (gx, gz, t) => !IsForbiddenTerrain(t) && !IsWater(t) && t != (byte)PaintTerrainId.Cliff && !PaintTerrain.IsDenseFamily(t) &&
                               IsAdjacentTo(gx, gz, IsWater));
        }

        (byte Id, string Region, ScatterRule? Rule)[] sparsePasses =
        [
            ((byte)PaintTerrainId.SparseForest, "sparseForest", biome.Scatter.SparseForest),
            ((byte)PaintTerrainId.SparseForestB, "sparseForestB", biome.Scatter.SparseForestB ?? biome.Scatter.SparseForest),
            ((byte)PaintTerrainId.SparseForestC, "sparseForestC", biome.Scatter.SparseForestC ?? biome.Scatter.SparseForest),
        ];
        foreach (var (tid, rName, sf) in sparsePasses)
        {
            if (sf is not null)
                ScatterCells(rName, sf.Assets, sf.Spacing, sf.Chance, false, (_, _, t) => t == tid);
        }

        (byte Id, string Region, ScatterRule? Rule)[] grassPasses =
        [
            ((byte)PaintTerrainId.Grass, "grass", biome.Scatter.Grass),
            ((byte)PaintTerrainId.GrassB, "grassB", biome.Scatter.GrassB ?? biome.Scatter.Grass),
            ((byte)PaintTerrainId.GrassC, "grassC", biome.Scatter.GrassC ?? biome.Scatter.Grass),
        ];
        foreach (var (tid, rName, gr) in grassPasses)
        {
            if (gr is not null)
                ScatterCells(rName, gr.Assets, gr.Spacing, gr.Chance, false, (_, _, t) => t == tid);
        }

        // Enforce maxAutoProps with proportional trimming across regions
        string[] regionOrder =
        [
            "denseForest", "denseForestB", "denseForestC",
            "cliffInterior", "cliffEdge", "shore",
            "sparseForest", "sparseForestB", "sparseForestC",
            "grass", "grassB", "grassC",
        ];
        int totalGenerated = regionBuckets.Values.Sum(b => b.Count);
        int maxProps = biome.MaxAutoProps > 0 ? biome.MaxAutoProps : 1500;
        var kept = new List<CandidateProp>(System.Math.Min(totalGenerated, maxProps));

        if (totalGenerated > maxProps)
        {
            warnings.Add($"Auto props count ({totalGenerated}) exceeded maxAutoProps ({maxProps}); proportionally trimmed per region.");
            double ratio = (double)maxProps / totalGenerated;
            foreach (var rName in regionOrder)
            {
                if (!regionBuckets.TryGetValue(rName, out var list) || list.Count == 0) continue;
                int target = (int)System.Math.Floor(list.Count * ratio);
                if (target <= 0) continue;
                // Deterministic stride downsampling
                for (int i = 0; i < target; i++)
                {
                    int pick = (int)((long)i * list.Count / target);
                    kept.Add(list[pick]);
                }
            }
        }
        else
        {
            foreach (var rName in regionOrder)
            {
                if (regionBuckets.TryGetValue(rName, out var list))
                    kept.AddRange(list);
            }
        }

        var result = new List<IsoPropSpec>(kept.Count);
        for (int i = 0; i < kept.Count; i++)
        {
            var c = kept[i];
            string kind = c.IsLandmark ? "terrain_landmark" : c.AssetKey;
            result.Add(new IsoPropSpec
            {
                Id = $"auto_{i}",
                Kind = kind,
                AssetKey = c.AssetKey,
                X = c.X,
                Z = c.Z,
                W = c.IsLandmark ? 6.0 : 2.0,
                D = c.IsLandmark ? 6.0 : 2.0,
                Scale = c.Scale,
                FlipX = c.FlipX,
            });
        }

        return (result, warnings);
    }
}
