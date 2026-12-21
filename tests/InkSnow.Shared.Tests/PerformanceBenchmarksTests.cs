using System.Diagnostics;
using InkSnow.Shared.Data;
using InkSnow.Shared.Math;
using Xunit;
using Xunit.Abstractions;

namespace InkSnow.Shared.Tests;

public sealed class PerformanceBenchmarksTests
{
    private readonly ITestOutputHelper _output;

    public PerformanceBenchmarksTests(ITestOutputHelper output)
    {
        _output = output;
    }

    [Fact]
    public void MapCollision_ResolveMapMovement_FastPathBenchmark()
    {
        // Warm up static spatial grid cache
        _ = MapCollision.ResolveMapMovement("starter_village", 0, 0, 1, 1);

        const int iterations = 100_000;
        var sw = Stopwatch.StartNew();
        double acc = 0;
        for (int i = 0; i < iterations; i++)
        {
            double x = ((i * 37) % 400) - 200;
            double z = ((i * 53) % 400) - 200;
            var pt = MapCollision.ResolveMapMovement("starter_village", x, z, x + 0.5, z + 0.5);
            acc += pt.X + pt.Z;
        }
        sw.Stop();
        _output.WriteLine($"MapCollision {iterations:N0} ops: {sw.Elapsed.TotalMilliseconds:F2} ms (checksum={acc:F1})");
        Assert.True(sw.Elapsed.TotalMilliseconds < 200, $"Expected < 200ms, got {sw.Elapsed.TotalMilliseconds:F2}ms");
    }

    [Fact]
    public void IsoNavGrid_FindPath_ZeroAllocationReuseBenchmark()
    {
        var mapData = GameDataCatalog.Shared.IsoMaps["starter_village"];
        var nav = new IsoNavGrid(mapData);

        // Warm up buffers
        for (int i = 0; i < 20; i++)
            _ = nav.FindPath(-30, -30, 30, 30);

        long allocBefore = GC.GetAllocatedBytesForCurrentThread();
        var sw = Stopwatch.StartNew();
        int totalPoints = 0;
        for (int i = 0; i < 100; i++)
        {
            var path = i % 2 == 0
                ? nav.FindPath(-25, 0, 25, 0)
                : nav.FindPath(-140, -140, 140, 140);
            Assert.NotEmpty(path);
            totalPoints += path.Count;
        }
        sw.Stop();
        long allocBytes = GC.GetAllocatedBytesForCurrentThread() - allocBefore;
        double avgKb = allocBytes / 100.0 / 1024.0;
        _output.WriteLine($"IsoNavGrid 100 FindPath ops: {sw.Elapsed.TotalMilliseconds:F2} ms | alloc={allocBytes:N0} B ({avgKb:F2} KB/op) | pts={totalPoints}");
        Assert.True(avgKb < 64.0, $"Expected < 64 KB/op (was ~1330 KB/op), got {avgKb:F2} KB/op");
    }
}
