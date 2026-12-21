using Godot;
using InkSnow.Client.Net;
using InkSnow.Shared.Data;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class AutoHuntSettingsModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private CheckBox _enableCb = null!, _pickupCb = null!, _skillsCb = null!;
    private SpinBox _hpSpin = null!, _mpSpin = null!, _radiusSpin = null!;

    public AutoHuntSettingsModal(GameClientSession session) : base("挂机调息设置", "挂", new Vector2(460, 380)) => _session = session;

    public override void _Ready()
    {
        var cfg = _session.Self.Value?.AutoSettings ?? new();
        _enableCb = new CheckBox { Text = "开启自动挂机打怪", ButtonPressed = cfg.Enabled };
        _pickupCb = new CheckBox { Text = "自动拾取掉落", ButtonPressed = cfg.AutoPickup };
        _skillsCb = new CheckBox { Text = "自动释放武功技能", ButtonPressed = cfg.UseSkills };
        _radiusSpin = new SpinBox { MinValue = 10, MaxValue = 100, Value = cfg.Radius };
        _hpSpin = new SpinBox { MinValue = 10, MaxValue = 95, Value = cfg.HpPotionPct };
        _mpSpin = new SpinBox { MinValue = 10, MaxValue = 95, Value = cfg.MpPotionPct };

        Body.AddChild(_enableCb);
        Body.AddChild(_pickupCb);
        Body.AddChild(_skillsCb);
        Body.AddChild(Row("索敌半径 (m)", _radiusSpin));
        Body.AddChild(Row("自动喝红药血线 (%)", _hpSpin));
        Body.AddChild(Row("自动喝蓝药蓝线 (%)", _mpSpin));

        var saveBtn = new Button { Text = "保存并应用", CustomMinimumSize = new Vector2(0, 38) };
        WuxiaTheme.StylePrimaryButton(saveBtn);
        saveBtn.Pressed += () =>
        {
            var next = _session.Self.Value?.AutoSettings ?? new();
            next.Enabled = _enableCb.ButtonPressed;
            next.AutoPickup = _pickupCb.ButtonPressed;
            next.UseSkills = _skillsCb.ButtonPressed;
            next.Radius = (int)_radiusSpin.Value;
            next.HpPotionPct = (int)_hpSpin.Value;
            next.MpPotionPct = (int)_mpSpin.Value;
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
    private Label _infoLbl = null!;
    public PlayerInspectModal(GameClientSession session) : base("侠客档案", "侠", new Vector2(520, 420)) => _session = session;

    public override void _Ready()
    {
        _infoLbl = new Label { AutowrapMode = TextServer.AutowrapMode.Word };
        Body.AddChild(_infoLbl);
        Refresh();
    }

    private static string SlotToCn(string key) => key switch
    {
        "weapon" => "兵器",
        "armor" => "衣甲",
        "gloves" => "护腕",
        "boots" => "战靴",
        "accessory" => "护心玉",
        "cloak" => "披风",
        _ => key,
    };

    public override void Refresh()
    {
        var p = _session.InspectedPlayer.Value;
        if (p is null) { _infoLbl.Text = "正在读取侠客资料..."; return; }
        var eqText = p.Equipped.Count == 0
            ? "  （暂未穿戴装备）"
            : string.Join("\n", p.Equipped.Select(kv => $"  [{SlotToCn(kv.Key)}] {GameDataCatalog.Shared.GetItemDisplayName(kv.Value.ItemId, p.Faction)} +{kv.Value.EnhanceLevel}"));
        _infoLbl.Text = $"{p.Name}  Lv.{p.Level} ({p.JobTier}转 · {GameDataCatalog.Shared.SectLabels.GetValueOrDefault(p.Sect, p.Sect)})\n" +
                        $"阵营：{GameDataCatalog.Shared.FactionLabels.GetValueOrDefault(p.Faction, p.Faction)}  帮派：{p.GuildName ?? "无"}\n" +
                        $"气血：{p.Hp}/{p.MaxHp}  内力：{p.Mp}/{p.MaxMp}\n" +
                        $"攻击：{p.Stats.AtkMin}~{p.Stats.AtkMax}  防御：{p.Stats.Def:F0}  会心：{p.Stats.CritRate:F1}%\n\n穿戴装备：\n{eqText}";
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
