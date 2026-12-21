using InkSnow.Shared.Data;

namespace InkSnow.Shared.MapPaint;

public sealed class ExclusionCircle
{
    public double X { get; set; }
    public double Z { get; set; }
    public double R { get; set; } = 3.0;
}

public sealed class ManualSpec
{
    public List<IsoPropSpec> Props { get; set; } = [];
    public List<IsoGameObjectSpec> GameObjects { get; set; } = [];
    public List<IsoZoneRegion> Zones { get; set; } = [];
    public List<ExclusionCircle> Exclusions { get; set; } = [];
}
