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
    private Button _cloakBtn = null!;
    private readonly Dictionary<string, Button> _filterBtns = new(StringComparer.Ordinal);
    private string? _selectedItemUid;
    private string? _lastStatsText;
    private string? _lastGoldText;
    private int _lastBagFingerprint = int.MinValue;
    private bool _hasBagSnapshot;
    private readonly List<BagSlotView> _bagSlots = new(48);
    private static readonly Dictionary<(Color Border, int Width), StyleBoxFlat> SlotStyleCache = new();

    private sealed class BagSlotView
    {
        public required Button Btn { get; init; }
        public string? BoundUid;
        public string? BoundItemId;
        public string? BoundText;
        public Color BoundBorder;
        public int BoundBorderW;
    }

    private static int ComputeBagFingerprint(PlayerSelfSnapshot s, string filter, string? selectedUid)
    {
        var h = new HashCode();
        h.Add(filter, StringComparer.Ordinal);
        h.Add(selectedUid, StringComparer.Ordinal);
        h.Add(s.Faction, StringComparer.Ordinal);
        h.Add(s.Equipped.Count);
        foreach (var kv in s.Equipped)
        {
            h.Add(kv.Key, StringComparer.Ordinal);
            h.Add(kv.Value.Uid, StringComparer.Ordinal);
            h.Add(kv.Value.EnhanceLevel);
            h.Add(kv.Value.Locked);
        }
        h.Add(s.Inventory.Count);
        for (int i = 0; i < s.Inventory.Count; i++)
        {
            var it = s.Inventory[i];
            h.Add(it.Uid, StringComparer.Ordinal);
            h.Add(it.Quantity);
            h.Add(it.EnhanceLevel);
            h.Add(it.Locked);
            h.Add(it.Rarity);
        }
        return h.ToHashCode();
    }

    private static StyleBoxFlat GetSlotStyle(Color border, int borderW)
    {
        var key = (border, borderW);
        if (!SlotStyleCache.TryGetValue(key, out var sb))
        {
            sb = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, border, borderW, 6);
            SlotStyleCache[key] = sb;
        }
        return sb;
    }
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

        _cloakBtn = new Button { Text = "披风：已显示（点击隐藏）" };
        _cloakBtn.Pressed += () =>
        {
            var s = _session.Self.Value;
            if (s is not null) _session.Send(PacketType.SetHideCloak, new BoolTogglePacket { Enabled = !s.HideCloak });
        };
        leftVb.AddChild(_cloakBtn);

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
            b.Pressed += () => { _filter = key; RefreshFilterHighlight(); Refresh(); };
            _filterBtns[key] = b;
            topBar.AddChild(b);
        }
        RefreshFilterHighlight();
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
        var statsText = $"{s.Name}  Lv.{s.Level} ({s.JobTier}转)\n气血: {s.Hp}/{st.MaxHp}\n内力: {s.Mp}/{st.MaxMp}\n攻击: {st.AtkMin}~{st.AtkMax}\n防御: {st.Def:F0}  命中: {st.Hit}\n闪避: {st.Dodge}  会心: {st.CritRate:F1}%\n爆伤: {st.CritDamage * 100:F0}%  移速: {st.MoveSpeed:F1}";
        if (statsText != _lastStatsText)
        {
            _lastStatsText = statsText;
            _statsLbl.Text = statsText;
        }
        var goldText = $"碎银: {s.Gold}  ({s.Inventory.Count}/{GameConstants.MaxInventorySlots})";
        if (goldText != _lastGoldText)
        {
            _lastGoldText = goldText;
            _goldLbl.Text = goldText;
        }
        _cloakBtn.Text = s.HideCloak ? "披风：已隐藏（点击显示）" : "披风：已显示（点击隐藏）";

        // 指纹节流：血/蓝/怒气/经验变动不会重建装备栏与 48 格背包
        int fp = ComputeBagFingerprint(s, _filter, _selectedItemUid);
        if (_hasBagSnapshot && fp == _lastBagFingerprint) return;
        _hasBagSnapshot = true;
        _lastBagFingerprint = fp;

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
                btn.AddThemeColorOverride("font_color", WuxiaTheme.RarityColor(eq.Rarity.ToWireName()));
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

        int shown = 0;
        for (int i = 0; i < s.Inventory.Count; i++)
        {
            var it = s.Inventory[i];
            if (_filter == "equip") { if (!it.SlotType.IsEquipment()) continue; }
            else if (_filter != "all" && it.SlotType.ToWireName() != _filter) continue;

            if (shown >= _bagSlots.Count)
            {
                var btn = new Button { CustomMinimumSize = new Vector2(88, 60), ExpandIcon = true };
                btn.AddThemeFontSizeOverride("font_size", 11);
                var sv = new BagSlotView { Btn = btn };
                btn.Pressed += () =>
                {
                    var curSelf = _session.Self.Value;
                    if (curSelf is null || string.IsNullOrEmpty(sv.BoundUid)) return;
                    _selectedItemUid = sv.BoundUid;
                    var hit = curSelf.Inventory.FirstOrDefault(x => x.Uid == sv.BoundUid);
                    if (hit is not null) RefreshDetail(curSelf, hit);
                };
                _bagSlots.Add(sv);
                _bagGrid.AddChild(btn);
            }

            var slotView = _bagSlots[shown++];
            slotView.BoundUid = it.Uid;
            var txt = $"{(it.Locked ? "🔒" : "")}{(it.EnhanceLevel > 0 ? $"+{it.EnhanceLevel} " : "")}×{it.Quantity}";
            if (txt != slotView.BoundText)
            {
                slotView.BoundText = txt;
                slotView.Btn.Text = txt;
            }
            if (it.ItemId != slotView.BoundItemId)
            {
                slotView.BoundItemId = it.ItemId;
                slotView.Btn.Icon = IsoAssetRegistry.Shared.GetItemIcon(it.ItemId, it.SlotType.ToWireName());
                var name = GameDataCatalog.Shared.GetItemDisplayName(it.ItemId, s.Faction);
                slotView.Btn.TooltipText = $"{name} ×{it.Quantity}";
            }
            var border = WuxiaTheme.RarityColor(it.Rarity.ToWireName());
            int bw = it.Uid == _selectedItemUid ? 2 : 1;
            if (border != slotView.BoundBorder || bw != slotView.BoundBorderW)
            {
                slotView.BoundBorder = border;
                slotView.BoundBorderW = bw;
                slotView.Btn.AddThemeStyleboxOverride("normal", GetSlotStyle(border, bw));
            }
            if (!slotView.Btn.Visible) slotView.Btn.Visible = true;
        }
        for (int i = shown; i < _bagSlots.Count; i++)
            if (_bagSlots[i].Btn.Visible) _bagSlots[i].Btn.Visible = false;

        var sel = s.Inventory.FirstOrDefault(i => i.Uid == _selectedItemUid) ?? s.Equipped.Values.FirstOrDefault(i => i.Uid == _selectedItemUid);
        if (sel is not null) RefreshDetail(s, sel);
    }

    private void RefreshDetail(PlayerSelfSnapshot s, ItemInstance it)
    {
        var cat = GameDataCatalog.Shared;
        var tpl = cat.Items.GetValueOrDefault(it.ItemId);
        var name = cat.GetItemDisplayName(it.ItemId, s.Faction);
        var affixStr = it.Affixes.Count > 0 ? " | 词条: " + string.Join("、", it.Affixes.Select(FormatAffix)) : "";
        var rarityKey = it.Rarity.ToWireName();
        _detailLbl.Text = $"{name} {(it.EnhanceLevel > 0 ? $"+{it.EnhanceLevel}" : "")} [{cat.RarityLabels.GetValueOrDefault(rarityKey, rarityKey)}]{affixStr}\n{tpl?.Description ?? ""}";
        foreach (var c in _detailActions.GetChildren()) c.QueueFree();

        if (it.EquippedSlot is null)
        {
            if (it.SlotType.IsEquipment())
            {
                var eqBtn = new Button { Text = "穿戴" };
                WuxiaTheme.StylePrimaryButton(eqBtn);
                eqBtn.Pressed += () => _session.Send(PacketType.EquipItem, new StringIdPacket { Id = it.Uid });
                _detailActions.AddChild(eqBtn);
            }
            if (it.SlotType == ItemCategory.Consumable)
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

    private void RefreshFilterHighlight()
    {
        foreach (var (k, b) in _filterBtns)
        {
            if (k == _filter) WuxiaTheme.StylePrimaryButton(b);
            else { b.RemoveThemeStyleboxOverride("normal"); b.RemoveThemeColorOverride("font_color"); }
        }
    }

    internal static string FormatAffix(Affix a) => a.Type switch
    {
        AffixType.Atk => $"攻击 +{a.Value}",
        AffixType.Def => $"防御 +{a.Value}",
        AffixType.Hp => $"气血 +{a.Value}",
        AffixType.Hit => $"命中 +{a.Value}",
        AffixType.Dodge => $"闪避 +{a.Value}",
        AffixType.CritRate => $"会心 +{a.Value}%",
        AffixType.CritDmg => $"爆伤 +{a.Value}%",
        AffixType.MoveSpeed => $"移速 +{a.Value}%",
        AffixType.DropBonus => $"掉宝 +{a.Value}%",
        _ => $"{a.Type} +{a.Value}",
    };
}
