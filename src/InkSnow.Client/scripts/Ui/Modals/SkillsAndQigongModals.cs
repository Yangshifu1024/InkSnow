using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;
using static InkSnow.Client.Ui.Modals.ModalUi;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class SkillsModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private readonly VBoxContainer _list = Column(5);
    private readonly VBoxContainer _detail = Column(12);
    private readonly Dictionary<string, Button> _entries = [];
    private string? _selected;
    private int? _lastSkills;

    public SkillsModal(GameClientSession session) : base("门派武功", "武", new Vector2(864, 642)) => _session = session;

    public override void _Ready()
    {
        var split = Row(16);
        split.SizeFlagsVertical = SizeFlags.ExpandFill;
        var scroll = Scroll(_list);
        scroll.CustomMinimumSize = new Vector2(340, 0);
        split.AddChild(scroll);
        var panel = Panel(Leaf, Rule, 18, 15);
        panel.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        panel.AddChild(_detail);
        split.AddChild(panel);
        Body.AddChild(split);
        Refresh();
    }

    public override void Refresh()
    {
        var s = _session.Self.Value;
        var cat = GameDataCatalog.Shared;
        if (s == null || !cat.SkillOrderBySect.TryGetValue(s.Sect, out var order)) return;
        var hash = new HashCode();
        hash.Add(s.Sect);
        hash.Add(s.Level);
        hash.Add(s.JobTier);
        foreach (var id in s.Hotbar.Slots) hash.Add(id);
        if (_lastSkills == hash.ToHashCode()) return;
        _lastSkills = hash.ToHashCode();
        TitleLbl.Text = $"{cat.SectLabels.GetValueOrDefault(s.Sect, s.Sect)}  ·  武功秘籍";
        Clear(_list);
        _entries.Clear();
        _selected ??= s.Hotbar.Slots.FirstOrDefault(id => id != null && order.Contains(id)) ?? order.FirstOrDefault();
        foreach (var id in order)
        {
            if (!cat.Skills.TryGetValue(id, out var skill)) continue;
            bool learned = GameFormulas.IsSkillUnlocked(skill, s.Level, s.JobTier);
            int bound = s.Hotbar.Slots.IndexOf(id);
            string status = !learned ? $"{skill.UnlockLevel} 级 · {skill.RequiredJobTier} 转"
                : skill.IsBurst ? "怒气爆发" : skill.IsToggle ? "切换" : skill.Hotkey == "A" ? "右键普攻"
                : bound >= 0 ? $"已装配  {bound + 1}" : "已习得";
            var button = Button($"{skill.Name}     ·     {status}", () => Select(skill, s), 0, 54);
            button.Alignment = HorizontalAlignment.Left;
            button.Icon = IsoAssetRegistry.Shared.GetSkillIcon(id);
            button.AddThemeConstantOverride("icon_max_width", 39);
            button.AddThemeConstantOverride("h_separation", 14);
            button.AddThemeColorOverride("icon_normal_color", learned ? Colors.White : new Color(1, 1, 1, 0.48f));
            _entries[id] = button;
            _list.AddChild(button);
        }
        if (_selected != null && cat.Skills.TryGetValue(_selected, out var current)) Select(current, s);
    }

    private void Select(SkillDef skill, PlayerSelfSnapshot s)
    {
        _selected = skill.Id;
        foreach (var (id, button) in _entries) Tab(button, id == skill.Id);
        Clear(_detail);
        var info = Column(12);
        _detail.AddChild(Scroll(info));
        var head = Row(16);
        var icon = Panel(Pine, WuxiaTheme.Brass, 5, 5);
        icon.AddChild(Image(IsoAssetRegistry.Shared.GetSkillIcon(skill.Id), 72, 72));
        head.AddChild(icon);
        var heading = Column(6);
        heading.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        heading.AddChild(Text(skill.Name, 23, Pine, true));
        bool learned = GameFormulas.IsSkillUnlocked(skill, s.Level, s.JobTier);
        heading.AddChild(Text(learned ? "已习得" : $"达到 {skill.UnlockLevel} 级、{skill.RequiredJobTier} 转后习得", 15, learned ? Jade : Rust));
        head.AddChild(heading);
        info.AddChild(head);
        info.AddChild(Line());
        info.AddChild(Text(skill.Description, 17, wrap: true));
        var cost = s.JobTier >= 4 ? skill.MpCostTier4 ?? skill.MpCost : skill.MpCost;
        var facts = new (string Label, string Value)[]
        {
            ("内力消耗", $"{cost:0.#} 点"), ("冷却时间", $"{skill.CooldownSec:0.##} 秒"),
            ("施展距离", $"{skill.Range:0.#} 米"), ("招式倍率", $"{skill.Multiplier * 100:0.#}%")
        };
        foreach (var (label, value) in facts)
        {
            var row = Row();
            var key = Text(label, 15, Muted);
            key.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            row.AddChild(key);
            row.AddChild(Text(value, 16, Jade, true));
            info.AddChild(row);
        }

        _detail.AddChild(Line());
        var canEquip = learned && !skill.IsToggle && !skill.IsBurst;
        _detail.AddChild(Text(canEquip ? "选择装配位置" : "当前快捷栏", 16, Pine, true));
        var slots = Row(8);
        for (int index = 0; index < 5; index++)
        {
            int slot = index;
            var current = s.Hotbar.Slots.ElementAtOrDefault(slot);
            var button = Button((slot + 1).ToString(), () => Bind(slot, skill.Id), 0, 54);
            button.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            if (!string.IsNullOrEmpty(current) && GameDataCatalog.Shared.Skills.TryGetValue(current, out var equipped))
            {
                button.Icon = IsoAssetRegistry.Shared.GetSkillIcon(current);
                button.AddThemeConstantOverride("icon_max_width", 33);
                button.TooltipText = equipped.Name;
            }
            Tab(button, current == skill.Id);
            button.Disabled = !canEquip;
            slots.AddChild(button);
        }
        _detail.AddChild(slots);
    }

    private void Bind(int slot, string id)
    {
        if (_session.Self.Value?.Hotbar is not { } hotbar) return;
        var slots = new List<string?>(hotbar.Slots);
        while (slots.Count < 5) slots.Add(null);
        slots[slot] = id;
        _session.Send(PacketType.UpdateHotbar, new HotbarConfig
        {
            Slots = slots,
            HpPotionItemId = hotbar.HpPotionItemId,
            MpPotionItemId = hotbar.MpPotionItemId
        });
    }
}

public sealed partial class QigongModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private Label _ptsLbl = null!;
    private GridContainer _grid = null!;
    private Button _resetBtn = null!, _resetCancelBtn = null!;
    private bool _confirmReset;
    private int? _lastQigong;
    public QigongModal(GameClientSession session) : base("内功心法 · 十二气功", "气", new Vector2(968, 652)) => _session = session;

    public override void _Ready()
    {
        var top = new HBoxContainer();
        top.AddThemeConstantOverride("separation", 6);
        _ptsLbl = new Label { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _resetBtn = new Button { Text = "洗点重置" };
        WuxiaTheme.StyleDangerButton(_resetBtn);
        _resetBtn.Pressed += () =>
        {
            if (!_confirmReset)
            {
                _confirmReset = true;
                _resetBtn.Text = "确认洗点";
                _resetCancelBtn.Visible = true;
                return;
            }
            _confirmReset = false;
            _resetBtn.Text = "洗点重置";
            _resetCancelBtn.Visible = false;
            _session.SendEmpty(PacketType.ResetQigong);
        };
        _resetCancelBtn = new Button { Text = "取消", Visible = false };
        _resetCancelBtn.Pressed += () =>
        {
            _confirmReset = false;
            _resetBtn.Text = "洗点重置";
            _resetCancelBtn.Visible = false;
        };
        top.AddChild(_ptsLbl);
        top.AddChild(_resetBtn);
        top.AddChild(_resetCancelBtn);
        Body.AddChild(top);

        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _grid = new GridContainer { Columns = 2, SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _grid.AddThemeConstantOverride("h_separation", 8);
        _grid.AddThemeConstantOverride("v_separation", 8);
        scroll.AddChild(_grid);
        Body.AddChild(scroll);
        Refresh();
    }

    public override void Refresh()
    {
        var s = _session.Self.Value;
        if (s is null) return;
        if (!GameDataCatalog.Shared.QigongOrderBySect.TryGetValue(s.Sect, out var order)) return;
        var hash = new HashCode();
        hash.Add(s.Level);
        hash.Add(s.JobTier);
        hash.Add(s.QigongPoints);
        hash.Add(s.Stats.ExtraQigongLevels);
        foreach (var id in order) hash.Add(s.Qigong.GetValueOrDefault(id));
        if (_lastQigong == hash.ToHashCode()) return;
        _lastQigong = hash.ToHashCode();
        _ptsLbl.Text = $"可用气功点   {s.QigongPoints}      ·      每次升级获得 {GameFormulas.QigongPointsPerLevel(s.JobTier)} 点";
        _ptsLbl.AddThemeColorOverride("font_color", Jade);
        _ptsLbl.AddThemeFontSizeOverride("font_size", 17);
        Clear(_grid);
        foreach (var qId in order)
        {
            if (!GameDataCatalog.Shared.Qigongs.TryGetValue(qId, out var q)) continue;
            int cur = s.Qigong.GetValueOrDefault(qId);
            bool unlocked = s.Level >= q.UnlockLevel && s.JobTier >= q.RequiredJobTier;
            bool hasBonus = cur > 0 && s.Stats.ExtraQigongLevels > 0;
            var card = Panel(unlocked ? Leaf : WuxiaTheme.PaperMid, hasBonus ? WuxiaTheme.Gold : cur > 0 ? Jade : Rule, 13, 9);
            card.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            var vb = Column(6);
            var h = new HBoxContainer();
            h.AddThemeConstantOverride("separation", 4);
            var levelText = !unlocked
                ? $"{q.Name} (Lv.{q.UnlockLevel}/{q.RequiredJobTier}转解锁)"
                : hasBonus
                    ? $"{q.Name} ({cur}+{s.Stats.ExtraQigongLevels}/{q.MaxLevel})"
                    : $"{q.Name} ({cur}/{q.MaxLevel})";
            var titleLbl = WuxiaTheme.MakeTitleLabel(levelText, 16, !unlocked ? WuxiaTheme.InkMuted : hasBonus ? WuxiaTheme.Brass : WuxiaTheme.Ink);
            titleLbl.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            h.AddChild(titleLbl);
            var add1 = new Button { Text = "+1" };
            add1.Disabled = !unlocked || s.QigongPoints <= 0 || cur >= q.MaxLevel;
            add1.Pressed += () => _session.Send(PacketType.AllocateQigong, new AllocateStatPacket { Key = qId, Amount = 1 });
            var add5 = new Button { Text = "+5" };
            add5.Disabled = !unlocked || s.QigongPoints <= 0 || cur >= q.MaxLevel;
            add5.Pressed += () => _session.Send(PacketType.AllocateQigong, new AllocateStatPacket { Key = qId, Amount = 5 });
            if (unlocked) WuxiaTheme.StylePrimaryButton(add1, Jade);
            h.AddChild(add1);
            h.AddChild(add5);
            vb.AddChild(h);
            var desc = new Label { Text = q.Description, AutowrapMode = TextServer.AutowrapMode.Word };
            desc.AddThemeFontSizeOverride("font_size", 14);
            desc.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
            vb.AddChild(desc);
            card.AddChild(vb);
            _grid.AddChild(card);
        }
    }
}

public sealed partial class ParagonModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private Label _ptsLbl = null!;
    private VBoxContainer _nodes = null!;
    private readonly Button[] _tierBtns = new Button[5];
    private int _selectedTier = 1;
    public ParagonModal(GameClientSession session) : base("无极雪境 · 巅峰星盘", "巅", new Vector2(620, 440), darkLacquer: true) => _session = session;

    public override void _Ready()
    {
        _ptsLbl = WuxiaTheme.MakeTitleLabel("", 16, WuxiaTheme.GoldSoft);
        Body.AddChild(_ptsLbl);
        _nodes = new VBoxContainer();
        _nodes.AddThemeConstantOverride("separation", 8);
        Body.AddChild(_nodes);

        Body.AddChild(new HSeparator());
        var realmRow = new HBoxContainer();
        realmRow.AddThemeConstantOverride("separation", 6);
        var tierLbl = new Label { Text = "挑战无极雪境层数：" };
        tierLbl.AddThemeColorOverride("font_color", WuxiaTheme.TextLight);
        realmRow.AddChild(tierLbl);
        for (int t = 1; t <= 5; t++)
        {
            int tier = t;
            var tb = new Button { Text = $"T{t}", CustomMinimumSize = new Vector2(36, 28) };
            tb.Pressed += () => { _selectedTier = tier; Refresh(); };
            _tierBtns[t - 1] = tb;
            realmRow.AddChild(tb);
        }
        var enterBtn = new Button { Text = "前往雪境" };
        WuxiaTheme.StyleGoldButton(enterBtn);
        enterBtn.Pressed += () =>
        {
            _session.Send(PacketType.RequestMapTransfer, new MapTransferPacket { TargetMapId = "paragon_realm", ParagonTier = _selectedTier });
            CloseModal();
        };
        realmRow.AddChild(enterBtn);
        Body.AddChild(realmRow);
        Refresh();
    }

    public override void Refresh()
    {
        var s = _session.Self.Value;
        if (s is null) return;
        _ptsLbl.Text = $"巅峰等级：{s.ParagonLevel}   可用星盘点：{s.ParagonPoints}   当前选择层数：T{_selectedTier}";
        for (int i = 0; i < _tierBtns.Length; i++)
        {
            if (i + 1 == _selectedTier) WuxiaTheme.StyleGoldButton(_tierBtns[i]);
            else WuxiaTheme.StyleLacquerButton(_tierBtns[i]);
        }
        foreach (var c in _nodes.GetChildren()) c.QueueFree();
        foreach (var (key, label, desc, val) in new[]
        {
            ("vitality", "磐石体魄", "每点 +45 气血、+3 防御、+0.1% 减伤", s.Paragon.Vitality),
            ("might", "破军锋芒", "每点 +3~4 攻击、+0.3% 爆伤", s.Paragon.Might),
            ("fortune", "福泽气运", "每点 +1.5% 碎银、+0.8% 掉宝", s.Paragon.Fortune),
        })
        {
            var row = new HBoxContainer();
            var lbl = new Label { Text = $"{label}（已点 {val}）— {desc}", SizeFlagsHorizontal = SizeFlags.ExpandFill };
            lbl.AddThemeColorOverride("font_color", WuxiaTheme.TextLight);
            var add1 = new Button { Text = "+1", Disabled = s.ParagonPoints <= 0 };
            add1.Pressed += () => _session.Send(PacketType.AllocateParagon, new AllocateStatPacket { Key = key, Amount = 1 });
            row.AddChild(lbl);
            row.AddChild(add1);
            _nodes.AddChild(row);
        }
    }
}
