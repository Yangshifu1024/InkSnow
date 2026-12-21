using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

/// <summary>
/// 合并 角色面板 (基础 + 进阶武学属性) + 固定 60 格背包面板 (角标/对比/双击/批量分解) = BagWorkspaceOverlay。
/// </summary>
public sealed partial class CharacterAndBagModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private VBoxContainer _equipList = null!;
    private Label _statsHeaderLbl = null!;
    private VBoxContainer _coreStatsBox = null!;
    private VBoxContainer _martialStatsBox = null!;
    private Label _goldLbl = null!;
    private GridContainer _bagGrid = null!;
    private VBoxContainer _detailBox = null!;
    private TextureRect _previewTex = null!;
    private Button _cloakBtn = null!;
    private readonly Dictionary<string, Button> _filterBtns = new(StringComparer.Ordinal);
    private readonly Dictionary<ItemRarity, Button> _salvageRarityBtns = new();
    private CheckBox _otherSectCheck = null!;
    private Label _salvagePreviewLbl = null!;
    private Button _salvageBtn = null!;
    private HBoxContainer _salvageConfirmRow = null!;
    private Button _salvageConfirmBtn = null!;
    private bool _confirmingSalvage;
    private ItemRarity _salvageMaxRarity = ItemRarity.Common;
    private bool _salvageOtherSectOnly;

    private string? _pinnedItemUid;
    private string? _hoveredItemUid;
    private string? _lastStatsHeader;
    private string? _lastGoldText;
    private int _lastBagFingerprint = int.MinValue;
    private int _lastStatsFingerprint = int.MinValue;
    private bool _hasBagSnapshot;
    private bool _hasStatsSnapshot;
    private readonly BagSlotView[] _bagSlots = new BagSlotView[GameConstants.MaxInventorySlots];
    private readonly List<ItemInstance?> _slotItems = new(GameConstants.MaxInventorySlots);
    private static readonly Dictionary<(Color Bg, Color Border, int Width), StyleBoxFlat> SlotStyleCache = new();
    private static StyleBoxFlat? _emptySlotStyle;
    private static StyleBoxFlat? _emptySlotHoverStyle;

    private sealed class BagSlotView
    {
        public required Button Btn { get; init; }
        public required TextureRect IconRect { get; init; }
        public required Label EnhanceLbl { get; init; }
        public required Label LockLbl { get; init; }
        public required Label CompareLbl { get; init; }
        public required Label QtyLbl { get; init; }
        public required ColorRect PoolBg { get; init; }
        public required ColorRect PoolFill { get; init; }
        public int SlotIndex;
        public string? BoundUid;
        public string? BoundItemId;
        public bool Occupied;
        public Color BoundBg;
        public Color BoundBorder;
        public int BoundBorderW;
    }

    private string _filter = "all";

    public CharacterAndBagModal(GameClientSession session)
        : base("侠客行囊 · 经脉装备", "囊", new Vector2(960, 620))
    {
        _session = session;
    }

    public override void _Ready()
    {
        var split = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        split.AddThemeConstantOverride("separation", 14);
        Body.AddChild(split);

        // 左侧：角色预览 + 基础/进阶属性 + 披风开关 + 6 格已穿戴
        var leftVb = new VBoxContainer { CustomMinimumSize = new Vector2(316, 0) };
        leftVb.AddThemeConstantOverride("separation", 6);
        split.AddChild(leftVb);

        var previewRow = new HBoxContainer();
        previewRow.AddThemeConstantOverride("separation", 8);
        _previewTex = new TextureRect { CustomMinimumSize = new Vector2(92, 102), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered };
        previewRow.AddChild(_previewTex);
        _statsHeaderLbl = new Label { SizeFlagsHorizontal = SizeFlags.ExpandFill, VerticalAlignment = VerticalAlignment.Center, AutowrapMode = TextServer.AutowrapMode.Word };
        _statsHeaderLbl.AddThemeFontSizeOverride("font_size", 12);
        previewRow.AddChild(_statsHeaderLbl);
        leftVb.AddChild(previewRow);

        _cloakBtn = new Button { Text = "披风：已显示（点击隐藏）" };
        _cloakBtn.AddThemeFontSizeOverride("font_size", 11);
        _cloakBtn.Pressed += () =>
        {
            var s = _session.Self.Value;
            if (s is not null) _session.Send(PacketType.SetHideCloak, new BoolTogglePacket { Enabled = !s.HideCloak });
        };
        leftVb.AddChild(_cloakBtn);

        var statsScroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill, CustomMinimumSize = new Vector2(0, 175) };
        var statsInner = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        statsInner.AddThemeConstantOverride("separation", 4);
        statsInner.AddChild(WuxiaTheme.MakeTitleLabel("基础属性", 13, WuxiaTheme.BambooDark));
        _coreStatsBox = new VBoxContainer();
        _coreStatsBox.AddThemeConstantOverride("separation", 2);
        statsInner.AddChild(_coreStatsBox);
        statsInner.AddChild(WuxiaTheme.MakeTitleLabel("进阶武学", 13, WuxiaTheme.CeladonDeep));
        _martialStatsBox = new VBoxContainer();
        _martialStatsBox.AddThemeConstantOverride("separation", 2);
        statsInner.AddChild(_martialStatsBox);
        statsScroll.AddChild(statsInner);
        leftVb.AddChild(statsScroll);

        leftVb.AddChild(WuxiaTheme.MakeTitleLabel("已穿戴（6 槽）", 13));
        _equipList = new VBoxContainer();
        _equipList.AddThemeConstantOverride("separation", 3);
        leftVb.AddChild(_equipList);

        // 右侧：筛选栏 + 固定 60 格背包 + 批量分解栏 + 富物品详情与对比卡
        var rightVb = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        rightVb.AddThemeConstantOverride("separation", 7);
        split.AddChild(rightVb);

        var topBar = new HBoxContainer();
        topBar.AddThemeConstantOverride("separation", 6);
        foreach (var (key, label) in new[] { ("all", "全部"), ("equip", "装备"), ("consumable", "丹药"), ("material", "材料") })
        {
            var b = new Button { Text = label };
            b.AddThemeFontSizeOverride("font_size", 11);
            b.Pressed += () => { _filter = key; RefreshFilterHighlight(); Refresh(); };
            _filterBtns[key] = b;
            topBar.AddChild(b);
        }
        RefreshFilterHighlight();
        var sellJunkBtn = new Button { Text = "一键卖白装" };
        sellJunkBtn.AddThemeFontSizeOverride("font_size", 11);
        WuxiaTheme.StyleGoldButton(sellJunkBtn);
        sellJunkBtn.Pressed += () => _session.SendEmpty(PacketType.BatchSellJunk);
        topBar.AddChild(sellJunkBtn);
        _goldLbl = new Label { SizeFlagsHorizontal = SizeFlags.ExpandFill, HorizontalAlignment = HorizontalAlignment.Right };
        _goldLbl.AddThemeFontSizeOverride("font_size", 12);
        topBar.AddChild(_goldLbl);
        rightVb.AddChild(topBar);

        var bagScroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill, CustomMinimumSize = new Vector2(0, 290) };
        _bagGrid = new GridContainer { Columns = 6 };
        _bagGrid.AddThemeConstantOverride("h_separation", 6);
        _bagGrid.AddThemeConstantOverride("v_separation", 6);
        bagScroll.AddChild(_bagGrid);
        rightVb.AddChild(bagScroll);

        BuildBagSlotPool();
        BuildBatchSalvageBar(rightVb);

        var detailPanel = new PanelContainer { CustomMinimumSize = new Vector2(0, 152) };
        detailPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperMid, new Color(WuxiaTheme.Bamboo, 0.50f), 1, 8));
        var dScroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill, CustomMinimumSize = new Vector2(0, 138) };
        _detailBox = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _detailBox.AddThemeConstantOverride("separation", 5);
        dScroll.AddChild(_detailBox);
        detailPanel.AddChild(dScroll);
        rightVb.AddChild(detailPanel);

        Refresh();
    }

    private void BuildBagSlotPool()
    {
        _emptySlotStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperDeep, 0.45f), new Color(WuxiaTheme.Bamboo, 0.25f), 1, 6);
        _emptySlotHoverStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperMid, 0.72f), new Color(WuxiaTheme.Celadon, 0.55f), 1, 6);

        for (int i = 0; i < _bagSlots.Length; i++)
        {
            var btn = new Button
            {
                CustomMinimumSize = new Vector2(64, 54),
                MouseDefaultCursorShape = CursorShape.PointingHand,
            };
            btn.AddThemeStyleboxOverride("normal", _emptySlotStyle);
            btn.AddThemeStyleboxOverride("hover", _emptySlotHoverStyle);

            var iconRect = new TextureRect
            {
                Position = new Vector2(14, 7),
                Size = new Vector2(36, 36),
                ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
                StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
                MouseFilter = MouseFilterEnum.Ignore,
                Visible = false,
            };
            btn.AddChild(iconRect);

            var enhanceLbl = new Label { Position = new Vector2(3, 1), Visible = false, MouseFilter = MouseFilterEnum.Ignore };
            enhanceLbl.AddThemeFontSizeOverride("font_size", 9);
            enhanceLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
            enhanceLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
            enhanceLbl.AddThemeConstantOverride("outline_size", 2);
            btn.AddChild(enhanceLbl);

            var lockLbl = new Label { Text = "🔒", Position = new Vector2(3, 35), Visible = false, MouseFilter = MouseFilterEnum.Ignore };
            lockLbl.AddThemeFontSizeOverride("font_size", 9);
            btn.AddChild(lockLbl);

            var cmpLbl = new Label { Position = new Vector2(48, 1), Visible = false, MouseFilter = MouseFilterEnum.Ignore };
            cmpLbl.AddThemeFontSizeOverride("font_size", 10);
            cmpLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
            cmpLbl.AddThemeConstantOverride("outline_size", 2);
            btn.AddChild(cmpLbl);

            var qtyLbl = new Label
            {
                HorizontalAlignment = HorizontalAlignment.Right,
                Position = new Vector2(20, 35),
                Size = new Vector2(40, 16),
                Visible = false,
                MouseFilter = MouseFilterEnum.Ignore,
            };
            qtyLbl.AddThemeFontSizeOverride("font_size", 10);
            qtyLbl.AddThemeColorOverride("font_color", Colors.White);
            qtyLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
            qtyLbl.AddThemeConstantOverride("outline_size", 2);
            btn.AddChild(qtyLbl);

            var poolBg = new ColorRect { Position = new Vector2(6, 48), Size = new Vector2(52, 4), Color = new Color(0.05f, 0.08f, 0.1f, 0.85f), Visible = false, MouseFilter = MouseFilterEnum.Ignore };
            var poolFill = new ColorRect { Size = new Vector2(52, 4), Color = WuxiaTheme.VermilionBright, MouseFilter = MouseFilterEnum.Ignore };
            poolBg.AddChild(poolFill);
            btn.AddChild(poolBg);

            var sv = new BagSlotView
            {
                Btn = btn,
                IconRect = iconRect,
                EnhanceLbl = enhanceLbl,
                LockLbl = lockLbl,
                CompareLbl = cmpLbl,
                QtyLbl = qtyLbl,
                PoolBg = poolBg,
                PoolFill = poolFill,
                SlotIndex = i,
            };

            btn.MouseEntered += () =>
            {
                if (_pinnedItemUid is not null || string.IsNullOrEmpty(sv.BoundUid)) return;
                _hoveredItemUid = sv.BoundUid;
                var cur = _session.Self.Value;
                if (cur is null) return;
                var hit = cur.Inventory.FirstOrDefault(x => x.Uid == sv.BoundUid);
                if (hit is not null) RefreshDetail(cur, hit, pinned: false);
            };
            btn.MouseExited += () =>
            {
                if (_hoveredItemUid == sv.BoundUid) _hoveredItemUid = null;
            };
            btn.Pressed += () =>
            {
                var cur = _session.Self.Value;
                if (cur is null) return;
                if (string.IsNullOrEmpty(sv.BoundUid))
                {
                    _pinnedItemUid = null;
                    _lastBagFingerprint = int.MinValue;
                    Refresh();
                    return;
                }
                _pinnedItemUid = _pinnedItemUid == sv.BoundUid ? null : sv.BoundUid;
                _lastBagFingerprint = int.MinValue;
                Refresh();
            };
            btn.GuiInput += ev =>
            {
                if (ev is not InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left, DoubleClick: true }) return;
                var cur = _session.Self.Value;
                if (cur is null || string.IsNullOrEmpty(sv.BoundUid)) return;
                var hit = cur.Inventory.FirstOrDefault(x => x.Uid == sv.BoundUid);
                if (hit is null) return;
                if (hit.SlotType == ItemCategory.Consumable)
                    _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = hit.Uid, Quantity = 1 });
                else if (hit.SlotType.IsEquipment())
                    _session.Send(PacketType.EquipItem, new StringIdPacket { Id = hit.Uid });
            };

            _bagSlots[i] = sv;
            _bagGrid.AddChild(btn);
        }
    }

    private void BuildBatchSalvageBar(VBoxContainer parent)
    {
        var bar = new PanelContainer();
        var bs = WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperDeep, 0.72f), new Color(WuxiaTheme.Bamboo, 0.35f), 1, 6);
        bs.ContentMarginLeft = 8; bs.ContentMarginRight = 8; bs.ContentMarginTop = 5; bs.ContentMarginBottom = 5;
        bar.AddThemeStyleboxOverride("panel", bs);
        var vb = new VBoxContainer();
        vb.AddThemeConstantOverride("separation", 3);
        bar.AddChild(vb);

        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 5);
        foreach (var (r, lbl) in new[] { (ItemRarity.Common, "白"), (ItemRarity.Uncommon, "≤绿"), (ItemRarity.Rare, "≤蓝") })
        {
            var b = new Button { Text = lbl };
            b.AddThemeFontSizeOverride("font_size", 10);
            b.Pressed += () => { _salvageMaxRarity = r; _confirmingSalvage = false; RefreshSalvageBar(); };
            _salvageRarityBtns[r] = b;
            row.AddChild(b);
        }

        _otherSectCheck = new CheckBox { Text = "仅异派" };
        _otherSectCheck.AddThemeFontSizeOverride("font_size", 10);
        _otherSectCheck.Toggled += on => { _salvageOtherSectOnly = on; _confirmingSalvage = false; RefreshSalvageBar(); };
        row.AddChild(_otherSectCheck);
        row.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });

        _salvageBtn = new Button { Text = "一键分解" };
        _salvageBtn.AddThemeFontSizeOverride("font_size", 10);
        WuxiaTheme.StyleGoldButton(_salvageBtn);
        _salvageBtn.Pressed += () => { _confirmingSalvage = true; RefreshSalvageBar(); };
        row.AddChild(_salvageBtn);

        _salvageConfirmRow = new HBoxContainer { Visible = false };
        _salvageConfirmRow.AddThemeConstantOverride("separation", 4);
        _salvageConfirmBtn = new Button { Text = "确认" };
        _salvageConfirmBtn.AddThemeFontSizeOverride("font_size", 10);
        WuxiaTheme.StyleDangerButton(_salvageConfirmBtn);
        _salvageConfirmBtn.Pressed += () =>
        {
            _session.Send(PacketType.BatchSalvage, new BatchSalvagePacket { MaxRarity = _salvageMaxRarity, OtherSectOnly = _salvageOtherSectOnly });
            _confirmingSalvage = false;
            RefreshSalvageBar();
        };
        var cancelBtn = new Button { Text = "取消" };
        cancelBtn.AddThemeFontSizeOverride("font_size", 10);
        cancelBtn.Pressed += () => { _confirmingSalvage = false; RefreshSalvageBar(); };
        _salvageConfirmRow.AddChild(_salvageConfirmBtn);
        _salvageConfirmRow.AddChild(cancelBtn);
        row.AddChild(_salvageConfirmRow);
        vb.AddChild(row);

        _salvagePreviewLbl = new Label { Text = "无可分解低阶装（锁/+1强化/紫橙保护）" };
        _salvagePreviewLbl.AddThemeFontSizeOverride("font_size", 10);
        _salvagePreviewLbl.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
        vb.AddChild(_salvagePreviewLbl);
        parent.AddChild(bar);
    }

    public override void Refresh()
    {
        var s = _session.Self.Value;
        if (s is null) return;
        var sheet = IsoAssetRegistry.Shared.GetCharacterSheet(s.Sect, s.Gender, s.JobTier, s.Faction);
        _previewTex.Texture = sheet?.GetStateFrame(0, "idle", 0);

        var header = $"{s.Name}\nLv.{s.Level} · {s.JobTier}转 · {GameDataCatalog.Shared.SectLabels.GetValueOrDefault(s.Sect, s.Sect)}";
        if (header != _lastStatsHeader) { _lastStatsHeader = header; _statsHeaderLbl.Text = header; }

        var goldText = $"碎银: {s.Gold:N0}  ({s.Inventory.Count}/{GameConstants.MaxInventorySlots})";
        if (goldText != _lastGoldText) { _lastGoldText = goldText; _goldLbl.Text = goldText; }
        _cloakBtn.Text = s.HideCloak ? "披风：已隐藏（点击显示）" : "披风：已显示（点击隐藏）";

        RefreshStatsPanel(s);

        int fp = ComputeBagFingerprint(s, _filter, _pinnedItemUid);
        if (_hasBagSnapshot && fp == _lastBagFingerprint) return;
        _hasBagSnapshot = true;
        _lastBagFingerprint = fp;

        RefreshEquipList(s);
        RefreshBagGrid(s);
        RefreshSalvageBar();

        var activeUid = _pinnedItemUid ?? _hoveredItemUid;
        var sel = !string.IsNullOrEmpty(activeUid)
            ? s.Inventory.FirstOrDefault(i => i.Uid == activeUid) ?? s.Equipped.Values.FirstOrDefault(i => i.Uid == activeUid)
            : null;
        if (sel is not null) RefreshDetail(s, sel, pinned: activeUid == _pinnedItemUid);
        else ShowEmptyDetailHint();
    }

    private void RefreshStatsPanel(PlayerSelfSnapshot s)
    {
        var st = s.Stats;
        var fp = new HashCode();
        fp.Add(s.Hp); fp.Add(s.Mp); fp.Add(st.MaxHp); fp.Add(st.MaxMp);
        fp.Add(st.AtkMin); fp.Add(st.AtkMax); fp.Add(st.Def);
        fp.Add(st.Hit); fp.Add(st.Dodge); fp.Add(st.CritRate); fp.Add(st.CritDamage);
        fp.Add(st.MoveSpeed); fp.Add(st.ComboChance); fp.Add(st.DamageReduction);
        fp.Add(st.CooldownReduction); fp.Add(st.SkillDamageBonus); fp.Add(st.ArmorPenChance);
        fp.Add(st.LifestealPct); fp.Add(st.ReflectChance); fp.Add(st.RageGainMult);
        fp.Add(st.RageDurationBonusSec); fp.Add(st.GoldBonusPct); fp.Add(st.DropBonusPct);
        int hash = fp.ToHashCode();
        if (_hasStatsSnapshot && hash == _lastStatsFingerprint) return;
        _hasStatsSnapshot = true;
        _lastStatsFingerprint = hash;

        foreach (var c in _coreStatsBox.GetChildren()) c.QueueFree();
        foreach (var c in _martialStatsBox.GetChildren()) c.QueueFree();

        AddStatPairRow(_coreStatsBox, "气血", $"{s.Hp}/{st.MaxHp}", false, "内力", $"{s.Mp}/{st.MaxMp}", false);
        AddStatPairRow(_coreStatsBox, "攻击", $"{st.AtkMin}~{st.AtkMax}", false, "防御", $"{st.Def:F0}", false);
        AddStatPairRow(_coreStatsBox, "命中", $"{st.Hit}", false, "闪避", $"{st.Dodge}", false);
        AddStatPairRow(_coreStatsBox, "会心", $"{st.CritRate:F1}%", st.CritRate > 6, "爆伤", $"{st.CritDamage * 100:F0}%", st.CritDamage > 1.65);
        AddStatPairRow(_coreStatsBox, "移速", $"{st.MoveSpeed:F1}", st.MoveSpeed > 11.1, "连击", $"{st.ComboChance * 100:F1}%", st.ComboChance > 0);

        AddStatPairRow(_martialStatsBox, "伤减", $"{st.DamageReduction * 100:F1}%", st.DamageReduction > 0, "冷缩", $"{st.CooldownReduction * 100:F1}%", st.CooldownReduction > 0);
        AddStatPairRow(_martialStatsBox, "武增", $"+{st.SkillDamageBonus * 100:F1}%", st.SkillDamageBonus > 0, "破甲", $"{st.ArmorPenChance * 100:F1}%", st.ArmorPenChance > 0);
        AddStatPairRow(_martialStatsBox, "吸血", $"{st.LifestealPct * 100:F1}%", st.LifestealPct > 0, "反伤", $"{st.ReflectChance * 100:F1}%", st.ReflectChance > 0);
        AddStatPairRow(_martialStatsBox, "怒获", $"{st.RageGainMult * 100:F0}%", st.RageGainMult > 1.0, "怒延", $"+{st.RageDurationBonusSec:F1}s", st.RageDurationBonusSec > 0);
        AddStatPairRow(_martialStatsBox, "碎银", $"+{st.GoldBonusPct:F1}%", st.GoldBonusPct > 0, "掉宝", $"+{st.DropBonusPct:F1}%", st.DropBonusPct > 0);
    }

    private static void AddStatPairRow(VBoxContainer parent, string l1, string v1, bool h1, string l2, string v2, bool h2)
    {
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 6);
        foreach (var (lbl, val, hl) in new[] { (l1, v1, h1), (l2, v2, h2) })
        {
            var box = new HBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
            var lk = new Label { Text = lbl, SizeFlagsHorizontal = SizeFlags.ExpandFill };
            lk.AddThemeFontSizeOverride("font_size", 11);
            lk.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
            var lv = new Label { Text = val };
            lv.AddThemeFontSizeOverride("font_size", 11);
            lv.AddThemeColorOverride("font_color", hl ? WuxiaTheme.CeladonDeep : WuxiaTheme.Ink);
            box.AddChild(lk);
            box.AddChild(lv);
            row.AddChild(box);
        }
        parent.AddChild(row);
    }

    private void RefreshEquipList(PlayerSelfSnapshot s)
    {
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
                btn.AddThemeFontSizeOverride("font_size", 11);
                btn.AddThemeColorOverride("font_color", WuxiaTheme.RarityColor(eq.Rarity.ToWireName()));
                btn.Pressed += () => { _pinnedItemUid = eq.Uid; RefreshDetail(s, eq, pinned: true); };
                row.AddChild(btn);
                var un = new Button { Text = "卸下" };
                un.AddThemeFontSizeOverride("font_size", 10);
                un.Pressed += () => _session.Send(PacketType.UnequipItem, new StringIdPacket { Id = slot });
                row.AddChild(un);
            }
            else
            {
                var lbl = new Label { Text = $"{slotName}: （未穿戴）" };
                lbl.AddThemeFontSizeOverride("font_size", 11);
                lbl.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
                row.AddChild(lbl);
            }
            _equipList.AddChild(row);
        }
    }

    private void RefreshBagGrid(PlayerSelfSnapshot s)
    {
        _slotItems.Clear();
        for (int i = 0; i < s.Inventory.Count; i++)
        {
            var it = s.Inventory[i];
            if (_filter == "equip") { if (!it.SlotType.IsEquipment()) continue; }
            else if (_filter != "all" && it.SlotType.ToWireName() != _filter) continue;
            _slotItems.Add(it);
        }

        var cat = GameDataCatalog.Shared;
        for (int i = 0; i < _bagSlots.Length; i++)
        {
            var sv = _bagSlots[i];
            if (i >= _slotItems.Count || _slotItems[i] is null)
            {
                if (sv.Occupied)
                {
                    sv.Occupied = false;
                    sv.BoundUid = null;
                    sv.BoundItemId = null;
                    sv.IconRect.Visible = false;
                    sv.EnhanceLbl.Visible = false;
                    sv.LockLbl.Visible = false;
                    sv.CompareLbl.Visible = false;
                    sv.QtyLbl.Visible = false;
                    sv.PoolBg.Visible = false;
                    sv.Btn.AddThemeStyleboxOverride("normal", _emptySlotStyle);
                    sv.Btn.AddThemeStyleboxOverride("hover", _emptySlotHoverStyle);
                    sv.Btn.TooltipText = "";
                }
                continue;
            }

            var it = _slotItems[i]!;
            sv.Occupied = true;
            sv.BoundUid = it.Uid;

            var tpl = cat.Items.GetValueOrDefault(it.ItemId);
            var displayName = cat.GetItemDisplayName(it.ItemId, s.Faction);
            var unusableReason = tpl is not null ? ItemComparisonHelper.GetUnusableReason(tpl, s.Sect, s.Level) : null;
            bool isUnusable = unusableReason is not null;
            bool isPinned = it.Uid == _pinnedItemUid;

            if (it.ItemId != sv.BoundItemId)
            {
                sv.BoundItemId = it.ItemId;
                sv.IconRect.Texture = IsoAssetRegistry.Shared.GetItemIcon(it.ItemId, it.SlotType.ToWireName(), s.Faction);
            }
            sv.IconRect.Visible = sv.IconRect.Texture is not null;
            sv.Btn.TooltipText = isUnusable ? $"{displayName}（{unusableReason}）" : displayName;

            sv.EnhanceLbl.Visible = it.EnhanceLevel > 0;
            if (it.EnhanceLevel > 0) sv.EnhanceLbl.Text = $"+{it.EnhanceLevel}";

            sv.LockLbl.Visible = it.Locked;

            var cmp = isUnusable ? null : ItemComparisonHelper.CompareToEquipped(it, s.Sect, s.Equipped);
            if (cmp == ItemComparisonHelper.CompareVerdict.Better)
            {
                sv.CompareLbl.Text = "▲";
                sv.CompareLbl.AddThemeColorOverride("font_color", Color.FromHtml("#4ade80"));
                sv.CompareLbl.Visible = true;
            }
            else if (cmp == ItemComparisonHelper.CompareVerdict.Worse)
            {
                sv.CompareLbl.Text = "▼";
                sv.CompareLbl.AddThemeColorOverride("font_color", Color.FromHtml("#f87171"));
                sv.CompareLbl.Visible = true;
            }
            else
            {
                sv.CompareLbl.Visible = false;
            }

            sv.QtyLbl.Visible = it.Quantity > 1;
            if (it.Quantity > 1) sv.QtyLbl.Text = it.Quantity.ToString();

            bool hasPool = tpl?.PoolCapacity is > 0 && (tpl.ConsumableEffect is "hp_pool" or "mp_pool");
            sv.PoolBg.Visible = hasPool;
            if (hasPool && tpl is not null)
            {
                int cap = tpl.PoolCapacity!.Value;
                int rem = Math.Clamp(it.PoolRemaining ?? cap, 0, cap);
                sv.PoolFill.Size = new Vector2(52f * rem / cap, 4f);
                sv.PoolFill.Color = tpl.ConsumableEffect == "hp_pool" ? Color.FromHtml("#ef5d4f") : Color.FromHtml("#45bae0");
            }

            var rarityCol = WuxiaTheme.RarityColor(it.Rarity.ToWireName());
            var bg = isUnusable ? new Color(0.88f, 0.42f, 0.36f, 0.30f)
                : isPinned ? Color.FromHtml("#f4dfb0")
                : WuxiaTheme.PaperBg;
            var border = isUnusable ? WuxiaTheme.VermilionBright
                : isPinned ? WuxiaTheme.Gold
                : new Color(rarityCol, 0.72f);
            int bw = isPinned ? 2 : 1;
            if (bg != sv.BoundBg || border != sv.BoundBorder || bw != sv.BoundBorderW)
            {
                sv.BoundBg = bg;
                sv.BoundBorder = border;
                sv.BoundBorderW = bw;
                sv.Btn.AddThemeStyleboxOverride("normal", GetSlotStyle(bg, border, bw));
                sv.Btn.AddThemeStyleboxOverride("hover", GetSlotStyle(bg.Lightened(0.05f), WuxiaTheme.Gold, 2));
            }
        }
    }

    private void RefreshSalvageBar()
    {
        foreach (var (r, b) in _salvageRarityBtns)
        {
            if (r == _salvageMaxRarity) WuxiaTheme.StylePrimaryButton(b);
            else { b.RemoveThemeStyleboxOverride("normal"); b.RemoveThemeColorOverride("font_color"); }
        }
        var s = _session.Self.Value;
        if (s is null) return;
        var preview = ItemComparisonHelper.ComputeBatchSalvagePreview(s, _salvageMaxRarity, _salvageOtherSectOnly);
        _salvagePreviewLbl.Text = preview.Count > 0
            ? $"预计：{preview.YieldSummary}（锁/+1强化/紫橙保护）"
            : "无可分解低阶装（锁/+1强化/紫橙保护）";
        _salvageBtn.Text = preview.Count > 0 ? $"一键分解 ({preview.Count})" : "一键分解";
        _salvageBtn.Disabled = preview.Count == 0;
        _salvageBtn.Visible = !(_confirmingSalvage && preview.Count > 0);
        _salvageConfirmRow.Visible = _confirmingSalvage && preview.Count > 0;
        _salvageConfirmBtn.Text = $"确认({preview.Count})";
    }

    private static int ComputeBagFingerprint(PlayerSelfSnapshot s, string filter, string? pinnedUid)
    {
        var h = new HashCode();
        h.Add(filter, StringComparer.Ordinal);
        h.Add(pinnedUid, StringComparer.Ordinal);
        h.Add(s.Faction, StringComparer.Ordinal);
        h.Add(s.Level);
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
            h.Add(it.PoolRemaining);
        }
        return h.ToHashCode();
    }

    private static StyleBoxFlat GetSlotStyle(Color bg, Color border, int borderW)
    {
        var key = (bg, border, borderW);
        if (!SlotStyleCache.TryGetValue(key, out var sb))
        {
            sb = WuxiaTheme.MakePaperButtonStyle(bg, border, borderW, 6);
            SlotStyleCache[key] = sb;
        }
        return sb;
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
