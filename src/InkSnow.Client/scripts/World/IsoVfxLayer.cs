using Godot;
using InkSnow.Client.Ui;
using InkSnow.Shared.Domain;

namespace InkSnow.Client.World;

/// <summary>
/// 2.5D 战斗特效层：单节点 _Draw 批处理渲染所有飘字与扩散光环（0 Node2D/Label/Line2D 分配与销毁）。
/// </summary>
public sealed partial class IsoVfxLayer
{
    private struct VfxItem
    {
        public bool IsText;
        public Vector2 Pos;
        public Vector2 Vel;
        public float Life;
        public float MaxLife;
        public float MaxRadius;
        public int FontSize;
        public Color Color;
        public string Text;
    }

    private sealed partial class VfxBatchDrawNode : Node2D
    {
        public readonly List<VfxItem> Items = new(64);
        private static readonly Vector2[] UnitRing = BuildUnitRing();
        private readonly Vector2[] _ringBuf = new Vector2[25];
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

                if (it.IsText)
                {
                    var col = new Color(it.Color.R, it.Color.G, it.Color.B, alpha);
                    var outline = new Color(0f, 0f, 0f, alpha);
                    var drawPos = it.Pos + new Vector2(-60f, 0f);
                    DrawStringOutline(_font, drawPos, it.Text, HorizontalAlignment.Center, 120f, it.FontSize, 4, outline);
                    DrawString(_font, drawPos, it.Text, HorizontalAlignment.Center, 120f, it.FontSize, col);
                }
                else
                {
                    float r = it.MaxRadius * (0.35f + t * 0.75f);
                    for (int k = 0; k < UnitRing.Length; k++)
                        _ringBuf[k] = it.Pos + UnitRing[k] * r;
                    DrawPolyline(_ringBuf, new Color(it.Color.R, it.Color.G, it.Color.B, alpha), 3.2f);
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

    public void SpawnCombatEvent(CombatEventDto ev)
    {
        var pos = IsoMapRenderer.ToIso(ev.X, ev.Z);
        if (ev.Kind == CombatEventKind.Damage)
        {
            string txt = ev.IsMiss ? "闪避" : ev.IsCrit ? $"暴击 {ev.Amount}" : $"{ev.Amount}";
            var col = ev.IsMiss ? Colors.LightGray : ev.IsCrit ? Color.FromHtml("#fde047") : Color.FromHtml("#ff8a65");
            SpawnFloatingText(pos + new Vector2(0, -68), txt, col, ev.IsCrit ? 22 : 16);
        }
        else if (ev.Kind == CombatEventKind.Heal)
        {
            SpawnFloatingText(pos + new Vector2(0, -68), $"+{ev.Amount}", Color.FromHtml("#4ade80"), 17);
        }
        else if (ev.Kind == CombatEventKind.Levelup)
        {
            SpawnFloatingText(pos + new Vector2(0, -96), $"突破 {ev.Label}", WuxiaTheme.GoldSoft, 24);
            SpawnRingBurst(pos, 72f, WuxiaTheme.GoldSoft);
        }
        else if (ev.Kind == CombatEventKind.Skill)
        {
            var col = ev.Faction == "evil" ? Color.FromHtml("#ff5722") : Color.FromHtml("#38bdf8");
            SpawnRingBurst(pos, Math.Max(42f, (ev.Radius ?? 2f) * 24f), col);
        }
    }

    private void SpawnFloatingText(Vector2 pos, string text, Color color, int fontSize)
    {
        _drawNode.Items.Add(new VfxItem
        {
            IsText = true,
            Pos = pos,
            Vel = new Vector2(0, -48f),
            Life = 0f,
            MaxLife = 0.9f,
            FontSize = fontSize,
            Color = color,
            Text = text,
        });
        _drawNode.QueueRedraw();
    }

    private void SpawnRingBurst(Vector2 pos, float maxRadius, Color color)
    {
        _drawNode.Items.Add(new VfxItem
        {
            IsText = false,
            Pos = pos,
            Vel = Vector2.Zero,
            Life = 0f,
            MaxLife = 0.36f,
            MaxRadius = maxRadius,
            Color = color,
            Text = string.Empty,
        });
        _drawNode.QueueRedraw();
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
                items[i] = it;
            }
        }
        _drawNode.QueueRedraw();
    }
}
