using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

/// <summary>
/// 合并 角色面板 (CharacterPanel, C) + 60 格背包面板 (InventoryPanel, B) = BagWorkspaceOverlay。
/// </summary>
public sealed partial class CharacterAndBagModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private VBoxContainer _equipList = null!;
    private Label _statsLbl = null!;
    private Label _goldLbl = null!;
    private GridContainer _bagGrid = null!;
    private Label _detailLbl = null!;
    private HBoxContainer _detailActions = null!;
    private TextureRect _previewTex = null!;
    private string? _selectedItemUid;
    private string _filter = "all";

    public CharacterAndBagModal(GameClientSession session)
        : base("侠客行囊 · 经脉装备", "囊", new Vector2(880, 560))
    {
        _session = session;
    }

    public override void _Ready()
    {
        var split = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        split.AddThemeConstantOverride("separation", 16);
        Body.AddChild(split);

        // Left: CharacterPanel (preview, 6 equip slots, stats, cloak toggle)
        var leftVb = new VBoxContainer { CustomMinimumSize = new Vector2(310, 0) };
        leftVb.AddThemeConstantOverride("separation", 8);
        split.AddChild(leftVb);

        var previewRow = new HBoxContainer();
        _previewTex = new TextureRect { CustomMinimumSize = new Vector2(110, 120), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered };
        previewRow.AddChild(_previewTex);
        _statsLbl = new Label { SizeFlagsHorizontal = SizeFlags.ExpandFill, AutowrapMode = TextServer.AutowrapMode.Word };
        _statsLbl.AddThemeFontSizeOverride("font_size", 12);
        previewRow.AddChild(_statsLbl);
        leftVb.AddChild(previewRow);

        var cloakBtn = new Button { Text = "切换披风显隐" };
        cloakBtn.Pressed += () =>
        {
            var s = _session.Self.Value;
            if (s is not null) _session.Send(PacketType.SetHideCloak, new BoolTogglePacket { Enabled = !s.HideCloak });
        };
        leftVb.AddChild(cloakBtn);

        leftVb.AddChild(WuxiaTheme.MakeTitleLabel("已穿戴（6 槽）", 14));
        _equipList = new VBoxContainer();
        _equipList.AddThemeConstantOverride("separation", 4);
        leftVb.AddChild(_equipList);

        // Right: InventoryPanel (60 slots, filters, actions)
        var rightVb = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        rightVb.AddThemeConstantOverride("separation", 8);
        split.AddChild(rightVb);

        var topBar = new HBoxContainer();
        topBar.AddThemeConstantOverride("separation", 6);
        foreach (var (key, label) in new[] { ("all", "全部"), ("equip", "装备"), ("consumable", "丹药"), ("material", "材料") })
        {
            var b = new Button { Text = label };
            b.Pressed += () => { _filter = key; Refresh(); };
            topBar.AddChild(b);
        }
        var sellJunkBtn = new Button { Text = "一键卖白装" };
        WuxiaTheme.StyleGoldButton(sellJunkBtn);
        sellJunkBtn.Pressed += () => _session.SendEmpty(PacketType.BatchSellJunk);
        topBar.AddChild(sellJunkBtn);
        _goldLbl = new Label { SizeFlagsHorizontal = SizeFlags.ExpandFill, HorizontalAlignment = HorizontalAlignment.Right };
        topBar.AddChild(_goldLbl);
        rightVb.AddChild(topBar);

        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill, CustomMinimumSize = new Vector2(0, 310) };
        _bagGrid = new GridContainer { Columns = 6 };
        _bagGrid.AddThemeConstantOverride("h_separation", 6);
        _bagGrid.AddThemeConstantOverride("v_separation", 6);
        scroll.AddChild(_bagGrid);
        rightVb.AddChild(scroll);

        var detailPanel = new PanelContainer();
        detailPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperMid, new Color(WuxiaTheme.Bamboo, 0.45f), 1, 8));
        var dVb = new VBoxContainer();
        _detailLbl = new Label { Text = "点击任意物品查看详情与操作", AutowrapMode = TextServer.AutowrapMode.Word };
        _detailLbl.AddThemeFontSizeOverride("font_size", 12);
        _detailActions = new HBoxContainer();
        _detailActions.AddThemeConstantOverride("separation", 6);
        dVb.AddChild(_detailLbl);
        dVb.AddChild(_detailActions);
        detailPanel.AddChild(dVb);
        rightVb.AddChild(detailPanel);

        Refresh();
    }

    public override void Refresh()
    {
        var s = _session.Self.Value;
        if (s is null) return;
        var sheet = IsoAssetRegistry.Shared.GetCharacterSheet(s.Sect, s.Gender, s.JobTier, s.Faction);
        _previewTex.Texture = sheet?.GetStateFrame(0, "idle", 0);

        var st = s.Stats;
        _statsLbl.Text = $"{s.Name}  Lv.{s.Level} ({s.JobTier}转)\n气血: {s.Hp}/{st.MaxHp}\n内力: {s.Mp}/{st.MaxMp}\n攻击: {st.AtkMin}~{st.AtkMax}\n防御: {st.Def:F0}  命中: {st.Hit}\n闪避: {st.Dodge}  会心: {st.CritRate:F1}%\n爆伤: {st.CritDamage * 100:F0}%  移速: {st.MoveSpeed:F1}";
        _goldLbl.Text = $"碎银: {s.Gold}  ({s.Inventory.Count}/{GameConstants.MaxInventorySlots})";

        foreach (var c in _equipList.GetChildren()) c.QueueFree();
        foreach (var (slot, slotName) in new[] { ("weapon", "兵器"), ("armor", "衣甲"), ("gloves", "护腕"), ("boots", "战靴"), ("accessory", "护心玉"), ("cloak", "披风") })
        {
            var row = new HBoxContainer();
            if (s.Equipped.TryGetValue(slot, out var eq))
            {
                var name = GameDataCatalog.Shared.GetItemDisplayName(eq.ItemId, s.Faction);
                var btn = new Button
                {
                    Text = $"{slotName}: {name}{(eq.EnhanceLevel > 0 ? $" +{eq.EnhanceLevel}" : "")}",
                    SizeFlagsHorizontal = SizeFlags.ExpandFill,
                    Alignment = HorizontalAlignment.Left,
                };
                btn.AddThemeColorOverride("font_color", WuxiaTheme.RarityColor(eq.Rarity));
                btn.Pressed += () => { _selectedItemUid = eq.Uid; RefreshDetail(s, eq); };
                row.AddChild(btn);
                var un = new Button { Text = "卸下" };
                un.Pressed += () => _session.Send(PacketType.UnequipItem, new StringIdPacket { Id = slot });
                row.AddChild(un);
            }
            else
            {
                var lbl = new Label { Text = $"{slotName}: （未穿戴）" };
                lbl.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
                row.AddChild(lbl);
            }
            _equipList.AddChild(row);
        }

        foreach (var c in _bagGrid.GetChildren()) c.QueueFree();
        var filtered = s.Inventory.Where(it =>
        {
            if (_filter == "all") return true;
            if (_filter == "equip") return it.SlotType is "weapon" or "armor" or "gloves" or "boots" or "accessory" or "cloak";
            return it.SlotType == _filter;
        }).ToList();

        foreach (var it in filtered)
        {
            var name = GameDataCatalog.Shared.GetItemDisplayName(it.ItemId, s.Faction);
            var cell = new Button
            {
                CustomMinimumSize = new Vector2(88, 60),
                Text = $"{(it.Locked ? "🔒" : "")}{(it.EnhanceLevel > 0 ? $"+{it.EnhanceLevel} " : "")}×{it.Quantity}",
                Icon = IsoAssetRegistry.Shared.GetItemIcon(it.ItemId, it.SlotType),
                ExpandIcon = true,
                TooltipText = $"{name} ×{it.Quantity}",
            };
            cell.AddThemeFontSizeOverride("font_size", 11);
            cell.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, WuxiaTheme.RarityColor(it.Rarity), it.Uid == _selectedItemUid ? 2 : 1, 6));
            cell.Pressed += () => { _selectedItemUid = it.Uid; RefreshDetail(s, it); };
            _bagGrid.AddChild(cell);
        }
        var sel = s.Inventory.FirstOrDefault(i => i.Uid == _selectedItemUid) ?? s.Equipped.Values.FirstOrDefault(i => i.Uid == _selectedItemUid);
        if (sel is not null) RefreshDetail(s, sel);
    }

    private void RefreshDetail(PlayerSelfSnapshot s, ItemInstance it)
    {
        var cat = GameDataCatalog.Shared;
        var tpl = cat.Items.GetValueOrDefault(it.ItemId);
        var name = cat.GetItemDisplayName(it.ItemId, s.Faction);
        var affixStr = it.Affixes.Count > 0 ? " | 词条: " + string.Join("、", it.Affixes.Select(a => $"{a.Type}+{a.Value}")) : "";
        _detailLbl.Text = $"{name} {(it.EnhanceLevel > 0 ? $"+{it.EnhanceLevel}" : "")} [{cat.RarityLabels.GetValueOrDefault(it.Rarity, it.Rarity)}]{affixStr}\n{tpl?.Description ?? ""}";
        foreach (var c in _detailActions.GetChildren()) c.QueueFree();

        if (it.EquippedSlot is null)
        {
            if (it.SlotType is "weapon" or "armor" or "gloves" or "boots" or "accessory" or "cloak")
            {
                var eqBtn = new Button { Text = "穿戴" };
                WuxiaTheme.StylePrimaryButton(eqBtn);
                eqBtn.Pressed += () => _session.Send(PacketType.EquipItem, new StringIdPacket { Id = it.Uid });
                _detailActions.AddChild(eqBtn);
            }
            if (it.SlotType == "consumable")
            {
                var useBtn = new Button { Text = "使用" };
                WuxiaTheme.StylePrimaryButton(useBtn);
                useBtn.Pressed += () => _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = it.Uid, Quantity = 1 });
                _detailActions.AddChild(useBtn);
            }
            var sellBtn = new Button { Text = "出售" };
            sellBtn.Pressed += () => _session.Send(PacketType.SellItem, new SellItemPacket { ItemUid = it.Uid, Quantity = it.Quantity });
            _detailActions.AddChild(sellBtn);
        }
        var lockBtn = new Button { Text = it.Locked ? "解锁" : "锁定" };
        lockBtn.Pressed += () => _session.Send(PacketType.ToggleLockItem, new StringIdPacket { Id = it.Uid });
        _detailActions.AddChild(lockBtn);
    }
}
