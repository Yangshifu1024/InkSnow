using Godot;
using InkSnow.Client.Net;
using InkSnow.Shared.Data;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class SkillsModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private VBoxContainer _list = null!;
    public SkillsModal(GameClientSession session) : base("门派武功秘籍", "武", new Vector2(680, 480)) => _session = session;

    public override void _Ready()
    {
        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _list.AddThemeConstantOverride("separation", 6);
        scroll.AddChild(_list);
        Body.AddChild(scroll);
        Refresh();
    }

    public override void Refresh()
    {
        var s = _session.Self.Value;
        if (s is null) return;
        foreach (var c in _list.GetChildren()) c.QueueFree();
        if (!GameDataCatalog.Shared.SkillOrderBySect.TryGetValue(s.Sect, out var order)) return;
        foreach (var id in order)
        {
            if (!GameDataCatalog.Shared.Skills.TryGetValue(id, out var sk)) continue;
            bool unlocked = GameFormulas.IsSkillUnlocked(sk, s.Level, s.JobTier);
            var card = new PanelContainer();
            card.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(unlocked ? WuxiaTheme.PaperBg : WuxiaTheme.PaperDeep, unlocked ? WuxiaTheme.Celadon : WuxiaTheme.Bamboo, 1, 8));
            var vb = new VBoxContainer();
            var h = new HBoxContainer();
            h.AddThemeConstantOverride("separation", 6);
            var tLbl = WuxiaTheme.MakeTitleLabel($"[{(sk.Hotkey == "A" ? "普攻 · 右键" : sk.Hotkey)}] {sk.Name}  {(unlocked ? "已习得" : $"Lv.{sk.UnlockLevel}/{sk.RequiredJobTier}转解锁")}", 15, unlocked ? WuxiaTheme.Ink : WuxiaTheme.InkMuted);
            tLbl.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            h.AddChild(tLbl);
            if (unlocked && !sk.IsToggle && !sk.IsBurst)
            {
                var eqHint = new Label { Text = "装配:" };
                eqHint.AddThemeFontSizeOverride("font_size", 11);
                eqHint.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
                h.AddChild(eqHint);
                for (int slotIdx = 0; slotIdx < 5; slotIdx++)
                {
                    int capIdx = slotIdx;
                    bool equippedHere = slotIdx < s.Hotbar.Slots.Count && s.Hotbar.Slots[slotIdx] == sk.Id;
                    var sBtn = new Button { Text = (slotIdx + 1).ToString(), CustomMinimumSize = new Vector2(28, 24) };
                    sBtn.AddThemeFontSizeOverride("font_size", 11);
                    if (equippedHere) WuxiaTheme.StylePrimaryButton(sBtn, WuxiaTheme.Celadon);
                    sBtn.Pressed += () =>
                    {
                        var curHb = _session.Self.Value?.Hotbar;
                        if (curHb is null) return;
                        var nextSlots = new List<string?>(curHb.Slots);
                        while (nextSlots.Count < 5) nextSlots.Add(string.Empty);
                        nextSlots[capIdx] = sk.Id;
                        _session.Send(PacketType.UpdateHotbar, new InkSnow.Shared.Domain.HotbarConfig
                        {
                            Slots = nextSlots,
                            HpPotionItemId = curHb.HpPotionItemId,
                            MpPotionItemId = curHb.MpPotionItemId,
                        });
                    };
                    h.AddChild(sBtn);
                }
            }
            vb.AddChild(h);
            vb.AddChild(new Label { Text = $"{sk.Description}\n耗蓝: {sk.MpCost}  冷却: {sk.CooldownSec}s  射程: {sk.Range}m  倍率: {sk.Multiplier * 100:F0}%", AutowrapMode = TextServer.AutowrapMode.Word });
            card.AddChild(vb);
            _list.AddChild(card);
        }
    }
}

public sealed partial class QigongModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private Label _ptsLbl = null!;
    private GridContainer _grid = null!;
    private Button _resetBtn = null!, _resetCancelBtn = null!;
    private bool _confirmReset;
    public QigongModal(GameClientSession session) : base("内功心法 · 十二气功", "气", new Vector2(760, 520)) => _session = session;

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
        _ptsLbl.Text = $"可用气功点：{s.QigongPoints}（0~5 转每级 1/2/3/4/5/6 点）";
        foreach (var c in _grid.GetChildren()) c.QueueFree();
        if (!GameDataCatalog.Shared.QigongOrderBySect.TryGetValue(s.Sect, out var order)) return;
        foreach (var qId in order)
        {
            if (!GameDataCatalog.Shared.Qigongs.TryGetValue(qId, out var q)) continue;
            int cur = s.Qigong.GetValueOrDefault(qId);
            bool unlocked = s.Level >= q.UnlockLevel && s.JobTier >= q.RequiredJobTier;
            bool hasBonus = cur > 0 && s.Stats.ExtraQigongLevels > 0;
            var card = new PanelContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
            card.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(
                unlocked ? WuxiaTheme.PaperBg : WuxiaTheme.PaperDeep,
                hasBonus ? WuxiaTheme.Gold : unlocked ? WuxiaTheme.Bamboo : new Color(WuxiaTheme.Bamboo, 0.4f),
                hasBonus ? 2 : 1, 8));
            var vb = new VBoxContainer();
            var h = new HBoxContainer();
            h.AddThemeConstantOverride("separation", 4);
            var levelText = !unlocked
                ? $"{q.Name} (Lv.{q.UnlockLevel}/{q.RequiredJobTier}转解锁)"
                : hasBonus
                    ? $"{q.Name} ({cur}+{s.Stats.ExtraQigongLevels}/{q.MaxLevel})"
                    : $"{q.Name} ({cur}/{q.MaxLevel})";
            var titleLbl = WuxiaTheme.MakeTitleLabel(levelText, 14, !unlocked ? WuxiaTheme.InkMuted : hasBonus ? WuxiaTheme.Brass : WuxiaTheme.Ink);
            titleLbl.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            h.AddChild(titleLbl);
            var add1 = new Button { Text = "+1" };
            add1.Disabled = !unlocked || s.QigongPoints <= 0 || cur >= q.MaxLevel;
            add1.Pressed += () => _session.Send(PacketType.AllocateQigong, new AllocateStatPacket { Key = qId, Amount = 1 });
            var add5 = new Button { Text = "+5" };
            add5.Disabled = !unlocked || s.QigongPoints <= 0 || cur >= q.MaxLevel;
            add5.Pressed += () => _session.Send(PacketType.AllocateQigong, new AllocateStatPacket { Key = qId, Amount = 5 });
            h.AddChild(add1);
            h.AddChild(add5);
            vb.AddChild(h);
            var desc = new Label { Text = q.Description, AutowrapMode = TextServer.AutowrapMode.Word };
            desc.AddThemeFontSizeOverride("font_size", 11);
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
