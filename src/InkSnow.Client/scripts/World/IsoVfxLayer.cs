using Godot;
using InkSnow.Client.Ui;
using InkSnow.Shared.Domain;

namespace InkSnow.Client.World;

/// <summary>
/// 2.5D 战斗特效层：双盟色系（青云晴雪蓝 vs 赤霄墨焰红）刀光弧线、AOE 震波、治疗光环、暴击/普通/闪避/升级飘字。
/// </summary>
public sealed class IsoVfxLayer
{
    private readonly Node2D _vfxRoot;
    private readonly List<(Node2D Node, float Life, float MaxLife, Vector2 Vel)> _items = [];

    public IsoVfxLayer(Node2D vfxRoot)
    {
        _vfxRoot = vfxRoot;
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
        var node = new Node2D { Position = pos };
        var lbl = new Label { Text = text, Position = new Vector2(-50, -14), CustomMinimumSize = new Vector2(100, 24), HorizontalAlignment = HorizontalAlignment.Center };
        lbl.AddThemeFontOverride("font", WuxiaTheme.CreateChineseFont(true));
        lbl.AddThemeFontSizeOverride("font_size", fontSize);
        lbl.AddThemeColorOverride("font_color", color);
        lbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        lbl.AddThemeConstantOverride("outline_size", 4);
        node.AddChild(lbl);
        _vfxRoot.AddChild(node);
        _items.Add((node, 0f, 0.9f, new Vector2(0, -48f)));
    }

    private void SpawnRingBurst(Vector2 pos, float maxRadius, Color color)
    {
        var node = new Node2D { Position = pos };
        var pts = new Vector2[25];
        for (int i = 0; i <= 24; i++)
        {
            float a = i / 24f * Mathf.Tau;
            pts[i] = new Vector2(MathF.Cos(a) * maxRadius, MathF.Sin(a) * maxRadius * 0.5f);
        }
        node.AddChild(new Line2D { Points = pts, Width = 3.2f, DefaultColor = color });
        _vfxRoot.AddChild(node);
        _items.Add((node, 0f, 0.36f, Vector2.Zero));
    }

    public void Update(float dt)
    {
        for (int i = _items.Count - 1; i >= 0; i--)
        {
            var item = _items[i];
            float life = item.Life + dt;
            float t = life / item.MaxLife;
            if (t >= 1f)
            {
                item.Node.QueueFree();
                _items.RemoveAt(i);
            }
            else
            {
                item.Node.Position += item.Vel * dt;
                if (item.Vel == Vector2.Zero) item.Node.Scale = Vector2.One * (0.35f + t * 0.75f);
                var m = item.Node.Modulate;
                m.A = 1f - t * t;
                item.Node.Modulate = m;
                _items[i] = item with { Life = life };
            }
        }
    }
}
