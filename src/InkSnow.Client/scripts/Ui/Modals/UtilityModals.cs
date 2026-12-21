using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class AutoHuntSettingsModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private CheckBox _enableCb = null!, _pickupCb = null!, _skillsCb = null!, _burstCb = null!, _returnLowHpCb = null!;
    private SpinBox _hpSpin = null!, _mpSpin = null!, _radiusSpin = null!, _returnHpSpin = null!;
    private CheckBox _pkCommon = null!, _pkUncommon = null!, _pkRare = null!, _pkEpic = null!, _pkLegend = null!, _pkMat = null!, _pkPot = null!;
    private CheckBox _sellCommon = null!, _salCommon = null!, _salUncommon = null!, _salOtherSect = null!;

    public AutoHuntSettingsModal(GameClientSession session) : base("挂机调息设置", "挂", new Vector2(520, 560)) => _session = session;

    public override void _Ready()
    {
        var cfg = _session.Self.Value?.AutoSettings ?? new();
        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        var vb = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        vb.AddThemeConstantOverride("separation", 6);
        scroll.AddChild(vb);
        Body.AddChild(scroll);

        vb.AddChild(WuxiaTheme.MakeTitleLabel("基础策略", 14, WuxiaTheme.BambooDark));
        _enableCb = new CheckBox { Text = "开启自动挂机打怪", ButtonPressed = cfg.Enabled };
        _pickupCb = new CheckBox { Text = "自动拾取掉落", ButtonPressed = cfg.AutoPickup };
        _skillsCb = new CheckBox { Text = "自动释放武功技能", ButtonPressed = cfg.UseSkills };
        _burstCb = new CheckBox { Text = "满怒自动爆发", ButtonPressed = cfg.UseBurst };
        _returnLowHpCb = new CheckBox { Text = "无红药低血停挂回城", ButtonPressed = cfg.ReturnWhenLowHp };
        _radiusSpin = new SpinBox { MinValue = 10, MaxValue = 100, Value = cfg.Radius };
        _hpSpin = new SpinBox { MinValue = 10, MaxValue = 95, Value = cfg.HpPotionPct };
        _mpSpin = new SpinBox { MinValue = 10, MaxValue = 95, Value = cfg.MpPotionPct };
        _returnHpSpin = new SpinBox { MinValue = 5, MaxValue = 60, Value = cfg.ReturnHpPct };

        vb.AddChild(_enableCb);
        vb.AddChild(_pickupCb);
        vb.AddChild(_skillsCb);
        vb.AddChild(_burstCb);
        vb.AddChild(_returnLowHpCb);
        vb.AddChild(Row("索敌半径 (m)", _radiusSpin));
        vb.AddChild(Row("自动喝红药血线 (%)", _hpSpin));
        vb.AddChild(Row("自动喝蓝药蓝线 (%)", _mpSpin));
        vb.AddChild(Row("低血回城阈值 (%)", _returnHpSpin));

        vb.AddChild(WuxiaTheme.MakeTitleLabel("自动拾取过滤", 14, WuxiaTheme.CeladonDeep));
        var pickGrid = new GridContainer { Columns = 2 };
        pickGrid.AddThemeConstantOverride("h_separation", 12);
        pickGrid.AddThemeConstantOverride("v_separation", 4);
        _pkCommon = new CheckBox { Text = "拾取普通（白装）", ButtonPressed = cfg.PickupCommon };
        _pkUncommon = new CheckBox { Text = "拾取精良（绿装）", ButtonPressed = cfg.PickupUncommon };
        _pkRare = new CheckBox { Text = "拾取稀有（蓝装）", ButtonPressed = cfg.PickupRare };
        _pkEpic = new CheckBox { Text = "拾取史诗（紫装）", ButtonPressed = cfg.PickupEpic };
        _pkLegend = new CheckBox { Text = "拾取绝世（橙装）", ButtonPressed = cfg.PickupLegendary };
        _pkMat = new CheckBox { Text = "拾取材料", ButtonPressed = cfg.PickupMaterials };
        _pkPot = new CheckBox { Text = "拾取丹药", ButtonPressed = cfg.PickupPotions };
        pickGrid.AddChild(_pkCommon); pickGrid.AddChild(_pkUncommon);
        pickGrid.AddChild(_pkRare); pickGrid.AddChild(_pkEpic);
        pickGrid.AddChild(_pkLegend); pickGrid.AddChild(_pkMat);
        pickGrid.AddChild(_pkPot);
        vb.AddChild(pickGrid);

        vb.AddChild(WuxiaTheme.MakeTitleLabel("入包自动清理", 14, WuxiaTheme.Brass));
        _sellCommon = new CheckBox { Text = "自动出售白装（未锁未强化）", ButtonPressed = cfg.AutoSellCommon };
        _salCommon = new CheckBox { Text = "自动分解白装（未锁未强化）", ButtonPressed = cfg.AutoSalvageCommon };
        _salUncommon = new CheckBox { Text = "自动分解绿装及以下", ButtonPressed = cfg.AutoSalvageUncommon };
        _salOtherSect = new CheckBox { Text = "自动分解仅处理异门派/异护甲装备", ButtonPressed = cfg.AutoSalvageOtherSect };
        vb.AddChild(_sellCommon);
        vb.AddChild(_salCommon);
        vb.AddChild(_salUncommon);
        vb.AddChild(_salOtherSect);

        var saveBtn = new Button { Text = "保存并应用", CustomMinimumSize = new Vector2(0, 38) };
        WuxiaTheme.StylePrimaryButton(saveBtn);
        saveBtn.Pressed += () =>
        {
            var next = _session.Self.Value?.AutoSettings ?? new();
            next.Enabled = _enableCb.ButtonPressed;
            next.AutoPickup = _pickupCb.ButtonPressed;
            next.UseSkills = _skillsCb.ButtonPressed;
            next.UseBurst = _burstCb.ButtonPressed;
            next.ReturnWhenLowHp = _returnLowHpCb.ButtonPressed;
            next.Radius = (int)_radiusSpin.Value;
            next.HpPotionPct = (int)_hpSpin.Value;
            next.MpPotionPct = (int)_mpSpin.Value;
            next.ReturnHpPct = (int)_returnHpSpin.Value;
            next.PickupCommon = _pkCommon.ButtonPressed;
            next.PickupUncommon = _pkUncommon.ButtonPressed;
            next.PickupRare = _pkRare.ButtonPressed;
            next.PickupEpic = _pkEpic.ButtonPressed;
            next.PickupLegendary = _pkLegend.ButtonPressed;
            next.PickupMaterials = _pkMat.ButtonPressed;
            next.PickupPotions = _pkPot.ButtonPressed;
            next.AutoSellCommon = _sellCommon.ButtonPressed;
            next.AutoSalvageCommon = _salCommon.ButtonPressed;
            next.AutoSalvageUncommon = _salUncommon.ButtonPressed;
            next.AutoSalvageOtherSect = _salOtherSect.ButtonPressed;
            _session.Send(PacketType.UpdateAutoSettings, next);
            CloseModal();
        };
        Body.AddChild(saveBtn);
    }

    private static HBoxContainer Row(string label, Control c)
    {
        var r = new HBoxContainer();
        r.AddChild(new Label { Text = label, SizeFlagsHorizontal = SizeFlags.ExpandFill });
        r.AddChild(c);
        return r;
    }
}

public sealed partial class PlayerInspectModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private VBoxContainer _content = null!;
    public PlayerInspectModal(GameClientSession session) : base("侠客档案", "侠", new Vector2(580, 480)) => _session = session;

    public override void _Ready()
    {
        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _content = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _content.AddThemeConstantOverride("separation", 8);
        scroll.AddChild(_content);
        Body.AddChild(scroll);
        Refresh();
    }

    private static readonly (string Key, string Label)[] Slots =
    [
        ("weapon", "兵器"),
        ("armor", "衣甲"),
        ("gloves", "护腕"),
        ("boots", "战靴"),
        ("accessory", "护心玉"),
        ("cloak", "披风"),
    ];

    public override void Refresh()
    {
        foreach (var c in _content.GetChildren()) c.QueueFree();
        var p = _session.InspectedPlayer.Value;
        if (p is null)
        {
            _content.AddChild(new Label { Text = "正在读取侠客资料..." });
            return;
        }
        TitleLbl.Text = $"侠客档案 · {p.Name}";

        var cat = GameDataCatalog.Shared;
        var summary = new Label
        {
            Text = $"{p.Name}  Lv.{p.Level} ({p.JobTier}转 · {cat.SectLabels.GetValueOrDefault(p.Sect, p.Sect)})\n" +
                   $"阵营：{cat.FactionLabels.GetValueOrDefault(p.Faction, p.Faction)}  |  帮派：{p.GuildName ?? "无"}  |  称号：{(string.IsNullOrEmpty(p.ActiveTitle) ? "初涉江湖" : p.ActiveTitle)}\n" +
                   $"气血：{p.Hp}/{p.MaxHp}  |  内力：{p.Mp}/{p.MaxMp}  |  攻击：{p.Stats.AtkMin}~{p.Stats.AtkMax}  |  防御：{p.Stats.Def:F0}  |  会心：{p.Stats.CritRate:F1}%",
            AutowrapMode = TextServer.AutowrapMode.Word,
        };
        summary.AddThemeFontSizeOverride("font_size", 12);
        _content.AddChild(summary);

        var actRow = new HBoxContainer();
        actRow.AddThemeConstantOverride("separation", 8);
        var invBtn = new Button { Text = "邀请组队" };
        WuxiaTheme.StylePrimaryButton(invBtn);
        invBtn.Pressed += () => _session.Send(PacketType.PartyInvite, new StringIdPacket { Id = p.CharacterId });
        var frBtn = new Button { Text = "加为好友" };
        frBtn.Pressed += () => _session.Send(PacketType.FriendAdd, new StringIdPacket { Id = p.Name });
        actRow.AddChild(invBtn);
        actRow.AddChild(frBtn);
        if (!string.IsNullOrEmpty(p.StallTitle))
        {
            var stBtn = new Button { Text = $"查看摊位「{p.StallTitle}」" };
            WuxiaTheme.StyleGoldButton(stBtn);
            stBtn.Pressed += () => _session.Send(PacketType.InspectStall, new StringIdPacket { Id = p.CharacterId });
            actRow.AddChild(stBtn);
        }
        _content.AddChild(actRow);

        _content.AddChild(WuxiaTheme.MakeTitleLabel("穿戴神兵（6 槽）", 14));
        foreach (var (slotKey, slotLabel) in Slots)
        {
            var card = new PanelContainer();
            var cs = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, new Color(WuxiaTheme.Bamboo, 0.35f), 1, 6);
            cs.ContentMarginLeft = 8; cs.ContentMarginRight = 8; cs.ContentMarginTop = 5; cs.ContentMarginBottom = 5;
            card.AddThemeStyleboxOverride("panel", cs);
            var row = new HBoxContainer();
            row.AddThemeConstantOverride("separation", 8);
            if (p.Equipped.TryGetValue(slotKey, out var eq))
            {
                var icon = new TextureRect
                {
                    Texture = IsoAssetRegistry.Shared.GetItemIcon(eq.ItemId, eq.SlotType.ToWireName(), p.Faction),
                    CustomMinimumSize = new Vector2(30, 30),
                    ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
                    StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
                };
                row.AddChild(icon);
                var col = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
                var nm = new Label { Text = $"[{slotLabel}] {cat.GetItemDisplayName(eq.ItemId, p.Faction)}{(eq.EnhanceLevel > 0 ? $" +{eq.EnhanceLevel}" : "")}" };
                nm.AddThemeFontSizeOverride("font_size", 12);
                nm.AddThemeColorOverride("font_color", WuxiaTheme.RarityColor(eq.Rarity.ToWireName()));
                col.AddChild(nm);
                if (eq.Affixes.Count > 0)
                {
                    var af = new Label { Text = string.Join("、", eq.Affixes.Select(CharacterAndBagModal.FormatAffix)), AutowrapMode = TextServer.AutowrapMode.Word };
                    af.AddThemeFontSizeOverride("font_size", 10);
                    af.AddThemeColorOverride("font_color", WuxiaTheme.CeladonDeep);
                    col.AddChild(af);
                }
                row.AddChild(col);
            }
            else
            {
                var empty = new Label { Text = $"[{slotLabel}] （未穿戴）" };
                empty.AddThemeFontSizeOverride("font_size", 11);
                empty.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
                row.AddChild(empty);
            }
            card.AddChild(row);
            _content.AddChild(card);
        }
    }
}

public sealed partial class GmModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private LineEdit _cmdEdit = null!;
    public GmModal(GameClientSession session) : base("GM 调试控制台", "令", new Vector2(560, 380), darkLacquer: true) => _session = session;

    public override void _Ready()
    {
        _cmdEdit = new LineEdit { PlaceholderText = "如 /lv 20、/gold 50000、/item enhance_stone 20、/tp taoxi_road、/heal" };
        _cmdEdit.TextSubmitted += t => { _session.Send(PacketType.GmCommand, new GmCommandPacket { Command = t }); _cmdEdit.Text = ""; };
        Body.AddChild(_cmdEdit);

        var grid = new GridContainer { Columns = 3 };
        grid.AddThemeConstantOverride("h_separation", 8);
        grid.AddThemeConstantOverride("v_separation", 8);
        foreach (var (lbl, cmd) in new[]
        {
            ("满血满蓝满怒", "/heal"),
            ("碎银 +50,000", "/gold 50000"),
            ("升至 Lv.10", "/lv 10"),
            ("升至 Lv.40", "/lv 40"),
            ("升至 Lv.100", "/lv 100"),
            ("淬锋石 ×20", "/item enhance_stone 20"),
            ("精炼玄铁 ×10", "/item refined_iron 10"),
            ("寒玉晶 ×10", "/item cold_crystal 10"),
            ("清所有冷却", "/clearcd"),
            ("回青墨镇", "/tp starter_village"),
            ("去桃溪古道", "/tp taoxi_road"),
            ("去映雪绝巅", "/tp snow_summit"),
        })
        {
            var b = new Button { Text = lbl, SizeFlagsHorizontal = SizeFlags.ExpandFill };
            WuxiaTheme.StyleLacquerButton(b);
            b.Pressed += () => _session.Send(PacketType.GmCommand, new GmCommandPacket { Command = cmd });
            grid.AddChild(b);
        }
        Body.AddChild(grid);
    }
}
