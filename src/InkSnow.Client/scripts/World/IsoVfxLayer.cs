using Godot;
using InkSnow.Client.Ui;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Client.World;

/// <summary>
/// 2.5D 战斗特效层：单节点 _Draw 批处理渲染飘字、双层刀光扇弧、升空光柱、击打火星、地裂射线与扩散光环（0 额外节点分配）。
/// </summary>
public sealed partial class IsoVfxLayer
{
    private enum VfxKind : byte
    {
        FloatingText,
        RingBurst,
        SlashArc,
        LightPillar,
        Spark,
        ShockLine,
    }

    private struct VfxItem
    {
        public VfxKind Kind;
        public Vector2 Pos;
        public Vector2 Vel;
        public float Life;
        public float MaxLife;
        public float MaxRadius;
        public float Angle;
        public float Sweep;
        public float Width;
        public int FontSize;
        public Color Color;
        public Color AccentColor;
        public string Text;
    }

    private sealed partial class VfxBatchDrawNode : Node2D
    {
        public readonly List<VfxItem> Items = new(128);
        private static readonly Vector2[] UnitRing = BuildUnitRing();
        private readonly Vector2[] _ringBuf = new Vector2[25];
        private readonly Vector2[] _arcBuf = new Vector2[13];
        private Font? _font;

        private static Vector2[] BuildUnitRing()
        {
            var pts = new Vector2[25];
            for (int i = 0; i <= 24; i++)
            {
                float a = i / 24f * Mathf.Tau;
                pts[i] = new Vector2(MathF.Cos(a), MathF.Sin(a) * 0.5f);
            }
            return pts;
        }

        public override void _Draw()
        {
            if (Items.Count == 0) return;
            _font ??= WuxiaTheme.CreateChineseFont(true);
            for (int i = 0; i < Items.Count; i++)
            {
                var it = Items[i];
                float t = Math.Clamp(it.Life / it.MaxLife, 0f, 1f);
                float alpha = 1f - t * t;
                if (alpha <= 0.01f) continue;

                switch (it.Kind)
                {
                    case VfxKind.FloatingText:
                    {
                        var col = new Color(it.Color.R, it.Color.G, it.Color.B, alpha);
                        var outline = new Color(0f, 0f, 0f, alpha);
                        var drawPos = it.Pos + new Vector2(-60f, 0f);
                        DrawStringOutline(_font, drawPos, it.Text, HorizontalAlignment.Center, 120f, it.FontSize, 4, outline);
                        DrawString(_font, drawPos, it.Text, HorizontalAlignment.Center, 120f, it.FontSize, col);
                        break;
                    }
                    case VfxKind.RingBurst:
                    {
                        float r = it.MaxRadius * (0.35f + t * 0.75f);
                        for (int k = 0; k < UnitRing.Length; k++)
                            _ringBuf[k] = it.Pos + UnitRing[k] * r;
                        DrawPolyline(_ringBuf, new Color(it.Color.R, it.Color.G, it.Color.B, alpha), it.Width > 0 ? it.Width : 3.0f);
                        break;
                    }
                    case VfxKind.SlashArc:
                    {
                        float r = it.MaxRadius * (0.72f + t * 0.42f);
                        float startA = it.Angle - it.Sweep * 0.5f + t * 0.35f;
                        for (int k = 0; k < _arcBuf.Length; k++)
                        {
                            float a = startA + it.Sweep * (k / (float)(_arcBuf.Length - 1));
                            _arcBuf[k] = it.Pos + new Vector2(MathF.Cos(a) * r, MathF.Sin(a) * r * 0.62f);
                        }
                        DrawPolyline(_arcBuf, new Color(it.Color.R, it.Color.G, it.Color.B, alpha * 0.90f), 7.5f * (1f - t * 0.5f), true);
                        DrawPolyline(_arcBuf, new Color(it.AccentColor.R, it.AccentColor.G, it.AccentColor.B, alpha), 3.0f * (1f - t * 0.4f), true);
                        break;
                    }
                    case VfxKind.LightPillar:
                    {
                        float h = it.MaxRadius * Math.Clamp(t * 2.8f, 0.25f, 1.0f);
                        float w = it.Width * (1f - t * 0.45f);
                        var outer = new Color(it.Color.R, it.Color.G, it.Color.B, alpha * 0.38f);
                        var inner = new Color(it.AccentColor.R, it.AccentColor.G, it.AccentColor.B, alpha * 0.72f);
                        DrawRect(new Rect2(it.Pos.X - w * 0.5f, it.Pos.Y - h, w, h), outer, true);
                        DrawRect(new Rect2(it.Pos.X - w * 0.22f, it.Pos.Y - h * 0.96f, w * 0.44f, h * 0.96f), inner, true);
                        break;
                    }
                    case VfxKind.Spark:
                    {
                        var tail = it.Pos - it.Vel * 0.038f;
                        DrawLine(tail, it.Pos, new Color(it.Color.R, it.Color.G, it.Color.B, alpha), it.Width > 0 ? it.Width : 2.2f, true);
                        break;
                    }
                    case VfxKind.ShockLine:
                    {
                        float r0 = it.MaxRadius * (0.20f + t * 0.45f);
                        float r1 = it.MaxRadius * (0.55f + t * 0.65f);
                        var dir = new Vector2(MathF.Cos(it.Angle), MathF.Sin(it.Angle) * 0.52f);
                        DrawLine(it.Pos + dir * r0, it.Pos + dir * r1, new Color(it.Color.R, it.Color.G, it.Color.B, alpha), 3.0f * (1f - t * 0.5f), true);
                        break;
                    }
                }
            }
        }
    }

    private readonly VfxBatchDrawNode _drawNode;

    public IsoVfxLayer(Node2D vfxRoot)
    {
        _drawNode = new VfxBatchDrawNode { Name = "VfxBatchDrawNode" };
        vfxRoot.AddChild(_drawNode);
    }

    public void Clear()
    {
        _drawNode.Items.Clear();
        RequestRedraw();
    }

    private void RequestRedraw()
    {
        if (GodotObject.IsInstanceValid(_drawNode))
            _drawNode.QueueRedraw();
    }

    public void SpawnCombatEvent(CombatEventDto ev)
    {
        var pos = IsoMapRenderer.ToIso(ev.X, ev.Z);
        if (ev.Kind == CombatEventKind.Damage)
        {
            string txt = ev.IsMiss ? "闪避" : ev.IsCrit ? $"暴击 -{ev.Amount}" : $"-{ev.Amount}";
            var col = ev.IsMiss ? Colors.LightGray : ev.IsCrit ? Color.FromHtml("#fde047") : Color.FromHtml("#ff8a65");
            SpawnFloatingText(pos + new Vector2(0, -68), txt, col, ev.IsCrit ? 22 : 16);
            if (!ev.IsMiss)
                SpawnSparks(pos + new Vector2(0, -34), ev.IsCrit ? 9 : 5, ev.IsCrit ? Color.FromHtml("#fde047") : Color.FromHtml("#ffb74d"));
        }
        else if (ev.Kind == CombatEventKind.Heal)
        {
            SpawnFloatingText(pos + new Vector2(0, -68), $"+{ev.Amount}", Color.FromHtml("#4ade80"), 17);
            SpawnRingBurst(pos, 34f, Color.FromHtml("#4ade80"), 2.2f, 0.42f);
        }
        else if (ev.Kind == CombatEventKind.Levelup)
        {
            SpawnFloatingText(pos + new Vector2(0, -104), $"突破 {ev.Label}", WuxiaTheme.GoldSoft, 24);
            SpawnLightPillar(pos, 165f, 44f, WuxiaTheme.Gold, Color.FromHtml("#fffbeb"), 0.85f);
            SpawnRingBurst(pos, 82f, WuxiaTheme.GoldSoft, 3.6f, 0.52f);
            SpawnRingBurst(pos, 52f, Color.FromHtml("#fff8e1"), 2.4f, 0.38f);
        }
        else if (ev.Kind == CombatEventKind.Death)
        {
            SpawnRingBurst(pos, 46f, new Color(0.82f, 0.80f, 0.76f, 0.65f), 5.0f, 0.48f);
        }
        else if (ev.Kind == CombatEventKind.Skill)
        {
            var (mainCol, accentCol) = ev.Faction switch
            {
                "evil" => (Color.FromHtml("#ff5722"), Color.FromHtml("#fde047")),
                "righteous" => (Color.FromHtml("#38bdf8"), Color.FromHtml("#e0f2fe")),
                _ => (Color.FromHtml("#f2cf82"), Color.FromHtml("#fff8e1")),
            };

            var sk = !string.IsNullOrEmpty(ev.SkillId) ? GameDataCatalog.Shared.Skills.GetValueOrDefault(ev.SkillId) : null;
            float baseR = Math.Max(46f, (ev.Radius ?? 2f) * 24f);
            if (sk is { IsBurst: true })
            {
                SpawnLightPillar(pos, 156f, 48f, mainCol, accentCol, 0.75f);
                SpawnRingBurst(pos, 96f, mainCol, 4.2f, 0.46f);
                SpawnRingBurst(pos, 64f, accentCol, 2.8f, 0.36f);
                SpawnSparks(pos + new Vector2(0, -32), 10, accentCol);
            }
            else if (sk is { AoeRadius: >= 3.0 })
            {
                SpawnRingBurst(pos, baseR, mainCol, 3.6f, 0.40f);
                SpawnRingBurst(pos, baseR * 0.68f, accentCol, 2.2f, 0.30f);
                for (int i = 0; i < 6; i++)
                    SpawnShockLine(pos, baseR * 0.95f, i * Mathf.Tau / 6f + 0.25f, accentCol);
            }
            else
            {
                float angle = (float)(Random.Shared.NextDouble() * Math.PI - Math.PI * 0.5);
                SpawnSlashArc(pos + new Vector2(0, -34), 48f, angle, 1.85f, mainCol, accentCol);
                SpawnRingBurst(pos, baseR * 0.78f, mainCol, 2.4f, 0.30f);
                SpawnSparks(pos + new Vector2(0, -34), 4, accentCol);
            }
        }
    }

    private void SpawnFloatingText(Vector2 pos, string text, Color color, int fontSize)
    {
        _drawNode.Items.Add(new VfxItem
        {
            Kind = VfxKind.FloatingText,
            Pos = pos,
            Vel = new Vector2(0, -52f),
            Life = 0f,
            MaxLife = 0.92f,
            FontSize = fontSize,
            Color = color,
            Text = text,
        });
        RequestRedraw();
    }

    private void SpawnRingBurst(Vector2 pos, float maxRadius, Color color, float width = 3.0f, float life = 0.36f)
    {
        _drawNode.Items.Add(new VfxItem
        {
            Kind = VfxKind.RingBurst,
            Pos = pos,
            Vel = Vector2.Zero,
            Life = 0f,
            MaxLife = life,
            MaxRadius = maxRadius,
            Width = width,
            Color = color,
            Text = string.Empty,
        });
        RequestRedraw();
    }

    private void SpawnSlashArc(Vector2 pos, float radius, float angle, float sweep, Color color, Color accent)
    {
        _drawNode.Items.Add(new VfxItem
        {
            Kind = VfxKind.SlashArc,
            Pos = pos,
            Vel = Vector2.Zero,
            Life = 0f,
            MaxLife = 0.24f,
            MaxRadius = radius,
            Angle = angle,
            Sweep = sweep,
            Color = color,
            AccentColor = accent,
            Text = string.Empty,
        });
        RequestRedraw();
    }

    private void SpawnLightPillar(Vector2 pos, float height, float width, Color color, Color accent, float life)
    {
        _drawNode.Items.Add(new VfxItem
        {
            Kind = VfxKind.LightPillar,
            Pos = pos,
            Vel = Vector2.Zero,
            Life = 0f,
            MaxLife = life,
            MaxRadius = height,
            Width = width,
            Color = color,
            AccentColor = accent,
            Text = string.Empty,
        });
        RequestRedraw();
    }

    private void SpawnSparks(Vector2 pos, int count, Color color)
    {
        var rng = Random.Shared;
        for (int i = 0; i < count; i++)
        {
            float a = (float)(rng.NextDouble() * Math.PI * 2.0);
            float spd = 85f + (float)rng.NextDouble() * 145f;
            _drawNode.Items.Add(new VfxItem
            {
                Kind = VfxKind.Spark,
                Pos = pos,
                Vel = new Vector2(MathF.Cos(a) * spd, MathF.Sin(a) * spd * 0.7f - 45f),
                Life = 0f,
                MaxLife = 0.22f + (float)rng.NextDouble() * 0.14f,
                Width = 2.0f + (float)rng.NextDouble() * 1.4f,
                Color = color,
                Text = string.Empty,
            });
        }
        RequestRedraw();
    }

    private void SpawnShockLine(Vector2 pos, float radius, float angle, Color color)
    {
        _drawNode.Items.Add(new VfxItem
        {
            Kind = VfxKind.ShockLine,
            Pos = pos,
            Vel = Vector2.Zero,
            Life = 0f,
            MaxLife = 0.30f,
            MaxRadius = radius,
            Angle = angle,
            Color = color,
            Text = string.Empty,
        });
        RequestRedraw();
    }

    public void Update(float dt)
    {
        var items = _drawNode.Items;
        if (items.Count == 0) return;

        for (int i = items.Count - 1; i >= 0; i--)
        {
            var it = items[i];
            it.Life += dt;
            if (it.Life >= it.MaxLife)
            {
                int last = items.Count - 1;
                items[i] = items[last];
                items.RemoveAt(last);
            }
            else
            {
                it.Pos += it.Vel * dt;
                if (it.Kind == VfxKind.Spark) it.Vel.Y += 280f * dt;
                items[i] = it;
            }
        }
        RequestRedraw();
    }
}
