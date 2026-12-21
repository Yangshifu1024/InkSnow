using InkSnow.Shared.Data;

namespace InkSnow.Shared.MapPaint;

public sealed class ScatterAssetEntry
{
    public string Key { get; set; } = string.Empty;
    public int Weight { get; set; } = 1;
}

public sealed class ScatterRule
{
    public double Spacing { get; set; } = 8.0;
    public double Chance { get; set; } = 0.5;
    public List<ScatterAssetEntry> Assets { get; set; } = [];
}

public sealed class DenseForestScatterRule
{
    public int EdgeBand { get; set; } = 3;
    public double EdgeSpacing { get; set; } = 3.4;
    public double InteriorSpacing { get; set; } = 8.0;
    public List<ScatterAssetEntry> Assets { get; set; } = [];
}

public sealed class BiomeScatterSpec
{
    public ScatterRule? Grass { get; set; }
    public ScatterRule? GrassB { get; set; }
    public ScatterRule? GrassC { get; set; }
    public ScatterRule? SparseForest { get; set; }
    public ScatterRule? SparseForestB { get; set; }
    public ScatterRule? SparseForestC { get; set; }
    public DenseForestScatterRule? DenseForest { get; set; }
    public DenseForestScatterRule? DenseForestB { get; set; }
    public DenseForestScatterRule? DenseForestC { get; set; }
    public ScatterRule? Shore { get; set; }
    public ScatterRule? CliffEdge { get; set; }
    public ScatterRule? CliffInterior { get; set; }
}

public sealed class BiomeMetaSpec
{
    public string Name { get; set; } = string.Empty;
    public string Subtitle { get; set; } = string.Empty;
    public MapThemePalette Theme { get; set; } = new();
    public IsoAmbientLight AmbientLight { get; set; } = new();
}

public sealed class BiomeSpec
{
    public int Seed { get; set; }
    public BiomeMetaSpec Meta { get; set; } = new();
    public IsoPaintedMaterials Materials { get; set; } = new();
    public string TintHex { get; set; } = "#ffffff";
    public string ForestShadeHex { get; set; } = "#2f5d3a";
    public List<string> LegacyFeatures { get; set; } = [];
    public int MaxAutoProps { get; set; } = 1500;
    public BiomeScatterSpec Scatter { get; set; } = new();
}
