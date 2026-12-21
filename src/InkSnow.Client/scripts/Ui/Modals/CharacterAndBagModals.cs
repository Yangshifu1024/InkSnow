using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;
using static InkSnow.Client.Ui.Modals.ModalUi;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class CharacterAndBagModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private readonly VBoxContainer _equipList = Column(6);
    private readonly VBoxContainer _coreStatsBox = Column(8);
    private readonly VBoxContainer _martialStatsBox = Column(8);
    private readonly Label _goldLbl = Text("", 16, Cream, true);
    private readonly Label _identity = Text("", 14, WuxiaTheme.GoldSoft);
    private readonly Label _capacity = Text("", 15, Muted);
    private readonly GridContainer _bagGrid = new() { Columns = 6 };
    private readonly VBoxContainer _detailBox = Column(9);
    private readonly VBoxContainer _actions = Column(8);
    private readonly HBoxContainer _tools = Row();
    private readonly ScrollContainer _details;
    private readonly ScrollContainer _items;
    private readonly Dictionary<string, Button> _filterBtns = new(StringComparer.Ordinal);
    private Button _cloakBtn = null!;
    private string? _pinnedItemUid;
    private string? _hoveredItemUid;
    private int? _lastSnapshot;
    private int _lastStatsFingerprint;
    private bool _hasStatsSnapshot;
    private ItemRarity _salvageMaxRarity = ItemRarity.Common;
    private bool _salvageOtherSectOnly;
    private bool _salvaging;
    private string _filter = "all";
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
        public string? BoundUid;
        public string? BoundItemId;
        public bool Occupied;
        public Color BoundBg;
        public Color BoundBorder;
        public int BoundBorderW;
    }

    public CharacterAndBagModal(GameClientSession session) : base("侠客行囊", "囊", new Vector2(1168, 692))
    {
        _session = session;
        _details = Scroll(_detailBox);
        _items = Scroll(_bagGrid);
    }

    public override void _Ready()
    {
        HeaderTools.AddChild(_goldLbl);
        var s = _session.Self.Value;
        var split = Row(16);
        split.SizeFlagsVertical = SizeFlags.ExpandFill;
        Body.AddChild(split);
        var left = Column(9);
        left.CustomMinimumSize = new Vector2(293, 0);
        split.AddChild(left);
        var art = s == null ? null : IsoAssetRegistry.Shared.GetPortraitTexture(s.Sect, s.Gender);
        var portrait = Portrait(art, s?.Name ?? "", "", false, _identity);
        portrait.CustomMinimumSize = new Vector2(0, 199);
        left.AddChild(portrait);
        var switches = Row();
        left.AddChild(switches);
        var equipped = Scroll(_equipList);
        var stats = Column(10);
        stats.AddChild(Text("基础属性", 16, Jade, true));
        stats.AddChild(_coreStatsBox);
        stats.AddChild(Line());
        stats.AddChild(Text("进阶武学", 16, Jade, true));
        stats.AddChild(_martialStatsBox);
        var attributes = Scroll(stats);
        left.AddChild(equipped);
        left.AddChild(attributes);
        var gearTab = Button("身上装备");
        var statsTab = Button("侠客属性");
        gearTab.Pressed += () => ShowStats(false);
        statsTab.Pressed += () => ShowStats(true);
        void ShowStats(bool show)
        {
            equipped.Visible = !show;
            attributes.Visible = show;
            Tab(gearTab, !show);
            Tab(statsTab, show);
        }
        gearTab.SizeFlagsHorizontal = statsTab.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        switches.AddChild(gearTab);
        switches.AddChild(statsTab);
        ShowStats(false);

        var middle = Column(10);
        middle.CustomMinimumSize = new Vector2(443, 0);
        split.AddChild(middle);
        var top = Row(6);
        foreach (var (key, label) in ItemPresentation.Filters)
        {
            var tab = Button(label, () =>
            {
                _filter = key;
                _items.ScrollVertical = 0;
                _pinnedItemUid = _hoveredItemUid = null;
                UpdateSelection();
            }, 66);
            _filterBtns[key] = tab;
            top.AddChild(tab);
        }
        _capacity.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _capacity.HorizontalAlignment = HorizontalAlignment.Right;
        top.AddChild(_capacity);
        middle.AddChild(top);

        var well = Panel(Color.FromHtml("#16292d"), WuxiaTheme.Brass, 11, 11, 7);
        well.SizeFlagsVertical = SizeFlags.ExpandFill;
        middle.AddChild(well);
        _bagGrid.AddThemeConstantOverride("h_separation", 6);
        _bagGrid.AddThemeConstantOverride("v_separation", 6);
        _bagGrid.SizeFlagsHorizontal = SizeFlags.ShrinkBegin;
        BuildBagSlotPool();
        well.AddChild(_items);
        middle.AddChild(_tools);
        var hint = Text("单击选定物品    ·    双击穿戴或使用", 14, Muted);
        hint.HorizontalAlignment = HorizontalAlignment.Center;
        middle.AddChild(hint);

        var detail = Panel(Leaf, Rule, 17, 16, 7);
        detail.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        split.AddChild(detail);
        var right = Column(10);
        detail.AddChild(right);
        right.AddChild(_details);
        right.AddChild(_actions);
        _cloakBtn = Button("", () =>
        {
            if (_session.Self.Value is { } self)
                _session.Send(PacketType.SetHideCloak, new BoolTogglePacket { Enabled = !self.HideCloak });
        });
        left.AddChild(_cloakBtn);
        Refresh();
    }

    private void UpdateSelection()
    {
        if (_session.Self.Value is not { } s) return;
        foreach (var (key, btn) in _filterBtns) Tab(btn, key == _filter);
        var uid = _pinnedItemUid ?? _hoveredItemUid;
        var selected = s.Inventory.FirstOrDefault(i => i.Uid == uid) ?? s.Equipped.Values.FirstOrDefault(i => i.Uid == uid);
        if (selected == null)
        {
            _pinnedItemUid = _hoveredItemUid = null;
            selected = s.Inventory.FirstOrDefault(MatchesFilter);
        }
        RefreshBagGrid(s, selected?.Uid);
        ShowItem(s, selected);
    }

    public override void Refresh()
    {
        if (_session.Self.Value is not { } s || _cloakBtn == null) return;
        _identity.Text = $"{GameDataCatalog.Shared.SectLabels.GetValueOrDefault(s.Sect, s.Sect)}    ·    {s.Level} 级    ·    {s.JobTier} 转";
        _goldLbl.Text = $"碎银   {s.Gold:N0} 两";
        _capacity.Text = $"行囊  {s.Inventory.Count} / {GameConstants.MaxInventorySlots}";
        _cloakBtn.Text = s.HideCloak ? "显示披风" : "隐藏披风";
        RefreshStatsPanel(s);
        var hash = ItemPresentation.Fingerprint(s);
        if (_lastSnapshot == hash) return;
        _lastSnapshot = hash;
        DismissConfirmation();
        RefreshEquipList(s);
        RefreshTools(s);
        UpdateSelection();
    }

    private void RefreshTools(PlayerSelfSnapshot s)
    {
        Clear(_tools);
        if (!_salvaging)
        {
            var sell = SellCommonButton(_session);
            sell.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            _tools.AddChild(sell);
            var salvage = Button("批量分解", () => { _salvaging = true; RefreshTools(s); });
            salvage.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            _tools.AddChild(salvage);
            return;
        }
        foreach (var (rarity, label) in new[] { (ItemRarity.Common, "白"), (ItemRarity.Uncommon, "≤绿"), (ItemRarity.Rare, "≤蓝") })
        {
            var b = Button(label, () => { _salvageMaxRarity = rarity; RefreshTools(s); });
            Tab(b, rarity == _salvageMaxRarity);
            _tools.AddChild(b);
        }
        var other = new CheckBox { Text = "仅异派", ButtonPressed = _salvageOtherSectOnly };
        other.Toggled += on => { _salvageOtherSectOnly = on; RefreshTools(s); };
        _tools.AddChild(other);
        var preview = ItemComparisonHelper.ComputeBatchSalvagePreview(s, _salvageMaxRarity, _salvageOtherSectOnly);
        var apply = Button($"分解 ({preview.Count})", () =>
            Confirm("分解装备", $"将分解 {preview.Count} 件装备，预计获得 {preview.YieldSummary}。已锁定、已淬锋、史诗及以上装备不参与。",
                "确认分解", () => _session.Send(PacketType.BatchSalvage, new BatchSalvagePacket
                    { MaxRarity = _salvageMaxRarity, OtherSectOnly = _salvageOtherSectOnly })));
        apply.Disabled = preview.Count == 0;
        apply.TooltipText = preview.Count > 0 ? preview.YieldSummary : "没有符合条件的未锁定、未淬锋装备";
        apply.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        WuxiaTheme.StylePrimaryButton(apply);
        _tools.AddChild(apply);
        _tools.AddChild(Button("返回", () => { _salvaging = false; RefreshTools(s); }));
    }

    private void RefreshEquipList(PlayerSelfSnapshot s)
    {
        Clear(_equipList);
        foreach (var (slot, slotName) in new[] { ("weapon", "兵器"), ("armor", "衣甲"), ("gloves", "护腕"), ("boots", "战靴"), ("accessory", "护心玉"), ("cloak", "披风") })
        {
            var row = Row(4);
            var tag = Text(slotName, 14, Muted);
            tag.CustomMinimumSize = new Vector2(46, 0);
            row.AddChild(tag);
            s.Equipped.TryGetValue(slot, out var eq);
            var button = Button(eq == null ? "未穿戴" : ItemPresentation.Name(eq, s.Faction), () =>
            {
                _pinnedItemUid = eq?.Uid;
                UpdateSelection();
            }, 0, 41);
            button.Alignment = HorizontalAlignment.Left;
            button.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            button.ClipText = true;
            button.TooltipText = button.Text;
            button.Disabled = eq == null;
            if (eq != null)
            {
                button.Icon = IsoAssetRegistry.Shared.GetItemIcon(eq.ItemId, slot, s.Faction);
                button.AddThemeConstantOverride("icon_max_width", 31);
                button.AddThemeConstantOverride("h_separation", 10);
                button.AddThemeStyleboxOverride("normal", Surface(Leaf, Rule, 10, 4));
                button.AddThemeColorOverride("font_color", WuxiaTheme.RarityColor(eq.Rarity.ToWireName()).Darkened(0.24f));
            }
            row.AddChild(button);
            _equipList.AddChild(row);
        }
    }

    private void BuildBagSlotPool()
    {
        _emptySlotStyle ??= WuxiaTheme.MakePaperButtonStyle(Color.FromHtml("#21373b"), Color.FromHtml("#405354"), 1, 6);
        _emptySlotHoverStyle ??= WuxiaTheme.MakePaperButtonStyle(Pine, new Color(WuxiaTheme.Celadon, 0.55f), 1, 6);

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
                Position = new Vector2(11, 6),
                Size = new Vector2(42, 42),
                ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
                StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
                MouseFilter = MouseFilterEnum.Ignore,
                Visible = false,
            };
            btn.AddChild(iconRect);

            var enhanceLbl = new Label { Position = new Vector2(3, 1), Visible = false, MouseFilter = MouseFilterEnum.Ignore };
            enhanceLbl.AddThemeFontSizeOverride("font_size", 12);
            enhanceLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
            enhanceLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
            enhanceLbl.AddThemeConstantOverride("outline_size", 2);
            btn.AddChild(enhanceLbl);

            var lockLbl = new Label { Text = "锁", Position = new Vector2(3, 35), Visible = false, MouseFilter = MouseFilterEnum.Ignore };
            lockLbl.AddThemeFontSizeOverride("font_size", 12);
            lockLbl.AddThemeColorOverride("font_color", Cream);
            btn.AddChild(lockLbl);

            var cmpLbl = new Label { Position = new Vector2(48, 1), Visible = false, MouseFilter = MouseFilterEnum.Ignore };
            cmpLbl.AddThemeFontSizeOverride("font_size", 12);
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
            qtyLbl.AddThemeFontSizeOverride("font_size", 13);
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
            };

            btn.MouseEntered += () =>
            {
                if (_pinnedItemUid is not null || string.IsNullOrEmpty(sv.BoundUid)) return;
                _hoveredItemUid = sv.BoundUid;
                var cur = _session.Self.Value;
                if (cur is null) return;
                var hit = cur.Inventory.FirstOrDefault(x => x.Uid == sv.BoundUid);
                if (hit is not null)
                {
                    RefreshBagGrid(cur, hit.Uid);
                    ShowItem(cur, hit);
                }
            };
            btn.Pressed += () =>
            {
                var cur = _session.Self.Value;
                if (cur is null) return;
                if (string.IsNullOrEmpty(sv.BoundUid))
                {
                    _pinnedItemUid = _hoveredItemUid = null;
                    UpdateSelection();
                    return;
                }
                _hoveredItemUid = sv.BoundUid;
                _pinnedItemUid = _pinnedItemUid == sv.BoundUid ? null : sv.BoundUid;
                UpdateSelection();
            };
            btn.GuiInput += ev =>
            {
                if (ev is not InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left, DoubleClick: true }) return;
                var cur = _session.Self.Value;
                if (cur is null || string.IsNullOrEmpty(sv.BoundUid)) return;
                var hit = cur.Inventory.FirstOrDefault(x => x.Uid == sv.BoundUid);
                if (hit is null || !GameDataCatalog.Shared.Items.TryGetValue(hit.ItemId, out var tpl) ||
                    ItemComparisonHelper.GetUnusableReason(tpl, cur.Sect, cur.Level) != null) return;
                if (hit.SlotType == ItemCategory.Consumable)
                    _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = hit.Uid, Quantity = 1 });
                else if (hit.SlotType.IsEquipment())
                    _session.Send(PacketType.EquipItem, new StringIdPacket { Id = hit.Uid });
            };

            _bagSlots[i] = sv;
            _bagGrid.AddChild(btn);
        }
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
        row.AddThemeConstantOverride("separation", 18);
        foreach (var (lbl, val, hl) in new[] { (l1, v1, h1), (l2, v2, h2) })
        {
            var box = new HBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
            var lk = new Label { Text = lbl, SizeFlagsHorizontal = SizeFlags.ExpandFill };
            lk.AddThemeFontSizeOverride("font_size", 14);
            lk.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
            var lv = new Label { Text = val };
            lv.AddThemeFontSizeOverride("font_size", 14);
            lv.AddThemeColorOverride("font_color", hl ? WuxiaTheme.CeladonDeep : WuxiaTheme.Ink);
            box.AddChild(lk);
            box.AddChild(lv);
            row.AddChild(box);
        }
        parent.AddChild(row);
    }

    private bool MatchesFilter(ItemInstance it) => _filter switch
    {
        "equip" => it.SlotType.IsEquipment(),
        "all" => true,
        _ => it.SlotType.ToWireName() == _filter
    };

    private void RefreshBagGrid(PlayerSelfSnapshot s, string? selectedUid)
    {
        _slotItems.Clear();
        foreach (var it in s.Inventory)
            if (MatchesFilter(it)) _slotItems.Add(it);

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
                    sv.BoundBorderW = 0;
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
            bool isPinned = it.Uid == selectedUid;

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
            var bg = isUnusable ? Color.FromHtml("#513839")
                : isPinned ? Color.FromHtml("#5a5034")
                : Color.FromHtml("#273d41").Lerp(rarityCol, 0.14f);
            var border = isPinned ? WuxiaTheme.GoldSoft
                : isUnusable ? WuxiaTheme.VermilionBright
                : WuxiaTheme.RarityLightColor(it.Rarity.ToWireName()).Darkened(0.32f);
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
