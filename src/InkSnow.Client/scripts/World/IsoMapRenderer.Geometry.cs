using Godot;
using InkSnow.Client.Ui;
using InkSnow.Shared.Math;

namespace InkSnow.Client.World;

public sealed partial class IsoMapRenderer
{
    private sealed partial class NavPathDrawNode : Node2D
    {
        public List<Vector2> Points { get; set; } = [];
        public float Phase;
        public override void _Draw()
        {
            if (Points.Count < 2) return;
            for (int i = 0; i < Points.Count - 1; i++)
            {
                var a = Points[i];
                var b = Points[i + 1];
                var diff = b - a;
                float len = diff.Length();
                if (len < 1f) continue;
                var dir = diff / len;
                float period = 24f;
                float d = -(Phase % period);
                while (d < len)
                {
                    float s0 = Math.Max(0f, d);
                    float s1 = Math.Min(len, d + 14f);
                    if (s1 > s0 + 0.5f)
                    {
                        DrawLine(a + dir * s0, a + dir * s1, new Color(0.04f, 0.09f, 0.09f, 0.45f), 5.5f, true);
                        DrawLine(a + dir * s0, a + dir * s1, Color.FromHtml("#6ee7b7"), 2.8f, true);
                    }
                    d += period;
                }
            }
            var end = Points[^1];
            float pulse = 1f + MathF.Sin(Phase * 0.14f) * 0.08f;
            DrawArc(end, 16f * pulse, 0, Mathf.Tau, 28, Color.FromHtml("#6ee7b7"), 2.2f, true);
            DrawCircle(end, 5f * pulse, Color.FromHtml("#f2cf82"));
        }
    }

    private sealed partial class TargetRingNode : Node2D
    {
        public float Radius = 24f;
        public Color RingColor = Color.FromHtml("#facc15");
        public float PulseTime;
        public override void _Draw()
        {
            float p = 1f + MathF.Sin(PulseTime * 5.2f) * 0.07f;
            DrawSetTransform(Vector2.Zero, 0, new Vector2(1f, 0.5f));
            DrawArc(Vector2.Zero, Radius * p, 0, Mathf.Tau, 32, RingColor, 2.8f, true);
            DrawCircle(Vector2.Zero, Radius * 0.72f * p, new Color(RingColor, 0.15f));
        }
    }

    private static Shader? _waterShader;
    private static readonly Dictionary<(Color Color, float Alpha), ShaderMaterial> WaterMatCache = new();

    private static Shader GetWaterShader()
    {
        if (_waterShader is not null) return _waterShader;
        _waterShader = new Shader
        {
            Code = """
                shader_type canvas_item;
                uniform vec2 scroll_speed = vec2(-0.08, 0.04);
                uniform vec4 tint : source_color = vec4(0.75, 0.94, 0.98, 0.95);
                void fragment() {
                    vec2 uv = UV + TIME * scroll_speed;
                    float wave = sin(uv.y * 28.0 + TIME * 2.4) * 0.008;
                    vec4 c = texture(TEXTURE, vec2(uv.x + wave, uv.y));
                    float sparkle = smoothstep(0.72, 0.98, sin((uv.x * 18.0 + uv.y * 10.0) + TIME * 3.1) * 0.5 + 0.5) * 0.16;
                    COLOR = vec4(c.rgb * tint.rgb + sparkle, c.a * tint.a);
                }
                """,
        };
        return _waterShader;
    }

    private void AddWorldRectDecal(Node2D parent, double cx, double cz, double w, double d, Texture2D? tex, Color color, float tileScale, float scaleYFactor, float alpha, bool border)
    {
        double hw = w * 0.5, hd = d * 0.5;
        Vector2[] pts =
        [
            ToIso(cx - hw, cz - hd),
            ToIso(cx + hw, cz - hd),
            ToIso(cx + hw, cz + hd),
            ToIso(cx - hw, cz + hd),
        ];
        AddTexturedPoly(parent, pts, tex, color, tileScale, scaleYFactor, alpha);
        if (border)
        {
            parent.AddChild(new Line2D
            {
                Points = [.. pts, pts[0]],
                Width = 2.5f,
                DefaultColor = new Color(WuxiaTheme.Bamboo, 0.35f),
            });
        }
    }

    private Polygon2D MakeTexturedPoly(Vector2[] pts, Texture2D? tex, Color color, float tileScale, float scaleYFactor, float alpha, bool isWater = false)
    {
        var poly = new Polygon2D
        {
            Polygon = pts,
            Color = tex is not null && !isWater ? new Color(1, 1, 1, alpha) : new Color(color, alpha),
        };
        if (tex is not null)
        {
            poly.Texture = tex;
            poly.TextureRepeat = TextureRepeatEnum.Enabled;
            poly.TextureScale = new Vector2(1f / Math.Max(0.1f, tileScale), 1f / Math.Max(0.1f, tileScale * scaleYFactor));
        }
        if (isWater)
        {
            var key = (color, alpha);
            if (!WaterMatCache.TryGetValue(key, out var mat))
            {
                mat = new ShaderMaterial { Shader = GetWaterShader() };
                mat.SetShaderParameter("tint", new Color(color, alpha));
                WaterMatCache[key] = mat;
                _waterShaders.Add(mat);
            }
            poly.Material = mat;
        }
        return poly;
    }

    private void AddTexturedPoly(Node2D parent, Vector2[] pts, Texture2D? tex, Color color, float tileScale, float scaleYFactor, float alpha, bool isWater = false)
        => parent.AddChild(MakeTexturedPoly(pts, tex, color, tileScale, scaleYFactor, alpha, isWater));

    public static Vector2 ToIso(double x, double z)
    {
        var sp = IsoProjection.WorldToIsoScreen(x, z);
        return new Vector2((float)sp.Sx, (float)sp.Sy);
    }

    private static string ResolveBaseTileKey(string mapId) => mapId switch
    {
        "snow_summit" or "snowlisten_pass" or "paragon_realm" => "snow",
        "crimson_forge" => "barren_rock",
        "bamboo_mist" => "bamboo_moss",
        "redmaple_valley" => "autumn_leaf",
        "waterfall_plank" => "waterfall_stone",
        _ => "grass",
    };

    private static Vector2[] BuildEllipsePoly(double cx, double cz, double rx, double rz, int segs)
    {
        var pts = new Vector2[segs];
        for (int i = 0; i < segs; i++)
        {
            double a = i * Math.PI * 2 / segs;
            pts[i] = ToIso(cx + Math.Cos(a) * rx, cz + Math.Sin(a) * rz);
        }
        return pts;
    }

    private static Vector2[] BuildEllipseLocal(float rx, float ry, int segs)
    {
        var pts = new Vector2[segs];
        for (int i = 0; i < segs; i++)
        {
            float a = i * Mathf.Tau / segs;
            pts[i] = new Vector2(MathF.Cos(a) * rx, MathF.Sin(a) * ry);
        }
        return pts;
    }

    private static Vector2[] BuildCircle(float r) => BuildEllipseLocal(r, r, 10);

    private static void ClearLayer(Node2D layer)
    {
        foreach (var c in layer.GetChildren()) c.QueueFree();
    }
}
