using Godot;
using InkSnow.Client.Net;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

/// <summary>
/// 百炼淬锋 4 页签弹窗（强化 +1~+15 永不碎装与祝福保底 / 0 碎银无损继承 / 词条重铸 / 拆解与批量分解）。
/// </summary>
public sealed partial class ForgeModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private int _tab;
    private string? _selectedUid;
    private int _lastForgeFingerprint = int.MinValue;
    private bool _hasForgeSnapshot;

    private int ComputeForgeFingerprint(PlayerSelfSnapshot s)
    {
        var h = new HashCode();
        h.Add(_tab);
        h.Add(_selectedUid, StringComparer.Ordinal);
        h.Add(s.Gold);
        h.Add(s.Faction, StringComparer.Ordinal);
        h.Add(_session.LastEnhanceResult.Value?.Message, StringComparer.Ordinal);
        h.Add(s.Equipped.Count);
        foreach (var kv in s.Equipped)
        {
            h.Add(kv.Value.Uid, StringComparer.Ordinal);
            h.Add(kv.Value.EnhanceLevel);
            h.Add(kv.Value.Blessing);
        }
        h.Add(s.Inventory.Count);
        for (int i = 0; i < s.Inventory.Count; i++)
        {
            var it = s.Inventory[i];
            h.Add(it.Uid, StringComparer.Ordinal);
            h.Add(it.Quantity);
            h.Add(it.EnhanceLevel);
            h.Add(it.Blessing);
            h.Add(it.Locked);
        }
        return h.ToHashCode();
    }
    private string? _inheritTargetUid;
    private VBoxContainer _itemList = null!;
    private VBoxContainer _detailBox = null!;
    private Label _resultLbl = null!;
    private readonly Button[] _tabBtns = new Button[4];

    public ForgeModal(GameClientSession session)
        : base("百炼淬锋 · 神兵工坊", "炼", new Vector2(760, 520))
    {
        _session = session;
    }

    public override void _Ready()
    {
        var tabs = new HBoxContainer();
        tabs.AddThemeConstantOverride("separation", 8);
        foreach (var (idx, label) in new[] { (0, "淬锋强化"), (1, "0碎银无损继承"), (2, "词条重铸"), (3, "拆解/合成") })
        {
            var b = new Button { Text = label, SizeFlagsHorizontal = SizeFlags.ExpandFill };
            b.Pressed += () => { _tab = idx; RefreshTabHighlight(); Refresh(); };
            _tabBtns[idx] = b;
            tabs.AddChild(b);
        }
        RefreshTabHighlight();
        Body.AddChild(tabs);

        var split = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        split.AddThemeConstantOverride("separation", 12);
        Body.AddChild(split);

        var leftScroll = new ScrollContainer { CustomMinimumSize = new Vector2(280, 0), SizeFlagsVertical = SizeFlags.ExpandFill };
        _itemList = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _itemList.AddThemeConstantOverride("separation", 4);
        leftScroll.AddChild(_itemList);
        split.AddChild(leftScroll);

        _detailBox = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _detailBox.AddThemeConstantOverride("separation", 10);
        split.AddChild(_detailBox);

        _resultLbl = new Label { AutowrapMode = TextServer.AutowrapMode.Word };
        _resultLbl.AddThemeColorOverride("font_color", WuxiaTheme.CeladonDeep);
        Body.AddChild(_resultLbl);

        Refresh();
    }

    public override void Refresh()
    {
        RefreshTabHighlight();
        var s = _session.Self.Value;
        if (s is null) return;
        int fp = ComputeForgeFingerprint(s);
        if (_hasForgeSnapshot && fp == _lastForgeFingerprint) return;
        _hasForgeSnapshot = true;
        _lastForgeFingerprint = fp;
        foreach (var c in _itemList.GetChildren()) c.QueueFree();
        foreach (var c in _detailBox.GetChildren()) c.QueueFree();

        var allEquips = s.Equipped.Values.Concat(s.Inventory.Where(i => i.SlotType.IsEquipment())).ToList();
        foreach (var it in allEquips)
        {
            var name = GameDataCatalog.Shared.GetItemDisplayName(it.ItemId, s.Faction);
            var tag = it.EquippedSlot is not null ? "[穿]" : "[包]";
            var btn = new Button
            {
                Text = $"{tag} {name}{(it.EnhanceLevel > 0 ? $" +{it.EnhanceLevel}" : "")}",
                Alignment = HorizontalAlignment.Left,
            };
            if (it.Uid == _selectedUid) WuxiaTheme.StylePrimaryButton(btn);
            btn.Pressed += () => { _selectedUid = it.Uid; Refresh(); };
            _itemList.AddChild(btn);
        }

        if (_selectedUid is null && allEquips.Count > 0) _selectedUid = allEquips[0].Uid;
        var sel = allEquips.FirstOrDefault(i => i.Uid == _selectedUid);
        if (_session.LastEnhanceResult.Value is { } res) _resultLbl.Text = res.Message;

        if (_tab == 3)
        {
            var fragCount = s.Inventory.Where(i => i.ItemId == ItemIds.EnhanceFragment).Sum(i => i.Quantity);
            var stoneCount = s.Inventory.Where(i => i.ItemId == ItemIds.EnhanceStone).Sum(i => i.Quantity);
            _detailBox.AddChild(new Label { Text = $"淬锋碎片: {fragCount}  |  淬锋石: {stoneCount}  |  碎银: {s.Gold:N0}" });
            int maxCraft = Math.Min(50, fragCount / 5);
            var craftRow = new HBoxContainer();
            craftRow.AddThemeConstantOverride("separation", 8);
            var craftBtn = new Button { Text = "5 碎片合成 1 淬锋石", Disabled = fragCount < 5 };
            WuxiaTheme.StylePrimaryButton(craftBtn);
            craftBtn.Pressed += () => _session.SendEmpty(PacketType.CraftEnhanceStone);
            var craftAllBtn = new Button { Text = maxCraft > 0 ? $"一键合成全部 (×{maxCraft})" : "一键合成全部", Disabled = maxCraft <= 0 };
            WuxiaTheme.StyleGoldButton(craftAllBtn);
            craftAllBtn.Pressed += () =>
            {
                for (int i = 0; i < maxCraft; i++) _session.SendEmpty(PacketType.CraftEnhanceStone);
            };
            craftRow.AddChild(craftBtn);
            craftRow.AddChild(craftAllBtn);
            _detailBox.AddChild(craftRow);

            var batchCommon = new Button { Text = "批量拆解普通(白)装备" };
            batchCommon.Pressed += () => _session.Send(PacketType.BatchSalvage, new BatchSalvagePacket { MaxRarity = ItemRarity.Common });
            var batchUnc = new Button { Text = "批量拆解精良以下(白+绿)装备" };
            batchUnc.Pressed += () => _session.Send(PacketType.BatchSalvage, new BatchSalvagePacket { MaxRarity = ItemRarity.Uncommon });
            _detailBox.AddChild(batchCommon);
            _detailBox.AddChild(batchUnc);
            if (sel is not null && sel.EquippedSlot is null)
            {
                var salOne = new Button { Text = sel.Locked ? "已锁定（请先在行囊解锁）" : "拆解当前选中背包装备", Disabled = sel.Locked };
                WuxiaTheme.StyleDangerButton(salOne);
                salOne.Pressed += () => _session.Send(PacketType.SalvageItem, new StringIdPacket { Id = sel.Uid });
                _detailBox.AddChild(salOne);
            }
            return;
        }

        if (sel is null)
        {
            _detailBox.AddChild(new Label { Text = "请先在左侧选择一件装备" });
            return;
        }

        var selName = GameDataCatalog.Shared.GetItemDisplayName(sel.ItemId, s.Faction);
        _detailBox.AddChild(WuxiaTheme.MakeTitleLabel($"{selName} +{sel.EnhanceLevel}", 18));

        if (_tab == 0)
        {
            var nextLv = sel.EnhanceLevel + 1;
            var step = GameDataCatalog.Shared.EnhanceSteps.FirstOrDefault(x => x.TargetLevel == nextLv);
            if (step is null)
            {
                _detailBox.AddChild(new Label { Text = "已达 +15 巅峰淬锋！七阶神芒流光已激活。" });
                return;
            }
            int stonesOwned = s.Inventory.Where(i => i.ItemId == ItemIds.EnhanceStone).Sum(i => i.Quantity);
            int ironOwned = s.Inventory.Where(i => i.ItemId == ItemIds.RefinedIron).Sum(i => i.Quantity);
            int crystalOwned = s.Inventory.Where(i => i.ItemId == ItemIds.ColdCrystal).Sum(i => i.Quantity);
            bool enough = s.Gold >= step.SilverCost && stonesOwned >= step.Stones && ironOwned >= step.RefinedIron && crystalOwned >= step.ColdCrystal;

            _detailBox.AddChild(new Label
            {
                Text = $"目标: +{step.TargetLevel} ({step.Tier})   基础成功率: {step.BaseChance * 100:F0}%",
                AutowrapMode = TextServer.AutowrapMode.Word,
            });
            var milestone = nextLv switch
            {
                6 => " · 达成觉醒：青岚剑意流光",
                9 => " · 达成觉醒：赤金碎岳流光",
                12 => " · 达成觉醒：紫微玄芒流光",
                15 => " · 达成觉醒：七阶巅峰神芒",
                _ => "",
            };
            var previewLbl = new Label
            {
                Text = $"属性预览：+{sel.EnhanceLevel * 6}% → +{nextLv * 6}% 基础属性{milestone}",
                AutowrapMode = TextServer.AutowrapMode.Word,
            };
            previewLbl.AddThemeFontSizeOverride("font_size", 11);
            previewLbl.AddThemeColorOverride("font_color", WuxiaTheme.Azure);
            _detailBox.AddChild(previewLbl);
            AddCostRow(_detailBox, "碎银", s.Gold, step.SilverCost);
            AddCostRow(_detailBox, "淬锋石", stonesOwned, step.Stones);
            if (step.RefinedIron > 0) AddCostRow(_detailBox, "精炼玄铁", ironOwned, step.RefinedIron);
            if (step.ColdCrystal > 0) AddCostRow(_detailBox, "寒玉晶", crystalOwned, step.ColdCrystal);

            // 可视化金色祝福进度条
            float blessRatio = Math.Clamp(sel.Blessing / (float)GameConstants.MaxBlessing, 0f, 1f);
            var barBg = new ColorRect { CustomMinimumSize = new Vector2(0, 20), Color = new Color(0.14f, 0.11f, 0.08f, 0.80f), ClipContents = true };
            var barFill = new ColorRect { Color = blessRatio >= 1f ? WuxiaTheme.GoldSoft : WuxiaTheme.Gold };
            barFill.SetAnchorsPreset(LayoutPreset.LeftWide);
            barFill.AnchorRight = blessRatio;
            barFill.OffsetLeft = barFill.OffsetRight = barFill.OffsetTop = barFill.OffsetBottom = 0;
            barBg.AddChild(barFill);
            var barLbl = new Label
            {
                Text = sel.Blessing >= GameConstants.MaxBlessing
                    ? $"✦ 祝福圆满 ({sel.Blessing}/{GameConstants.MaxBlessing}) · 下次必成！"
                    : $"祝福保底 {sel.Blessing} / {GameConstants.MaxBlessing}（永不碎装，+1~+5 不降级）",
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
            };
            barLbl.SetAnchorsPreset(LayoutPreset.FullRect);
            barLbl.AddThemeFontSizeOverride("font_size", 11);
            barLbl.AddThemeColorOverride("font_color", Colors.White);
            barLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
            barLbl.AddThemeConstantOverride("outline_size", 2);
            barBg.AddChild(barLbl);
            _detailBox.AddChild(barBg);

            var enhBtn = new Button { Text = enough ? "开始淬锋" : "材料/碎银不足", CustomMinimumSize = new Vector2(0, 40), Disabled = !enough };
            WuxiaTheme.StyleGoldButton(enhBtn);
            enhBtn.Pressed += () => _session.Send(PacketType.EnhanceItem, new EnhanceItemPacket { ItemUid = sel.Uid });
            _detailBox.AddChild(enhBtn);
        }
        else if (_tab == 1)
        {
            _detailBox.AddChild(new Label { Text = "选择同部位的目标装备（0 碎银 · 100% 无损继承强化与祝福值）：" });
            var candidates = allEquips.Where(x => x.Uid != sel.Uid && x.SlotType == sel.SlotType).ToList();
            foreach (var c in candidates)
            {
                var cn = GameDataCatalog.Shared.GetItemDisplayName(c.ItemId, s.Faction);
                var cb = new Button { Text = $"{cn} +{c.EnhanceLevel}" };
                if (c.Uid == _inheritTargetUid) WuxiaTheme.StylePrimaryButton(cb);
                cb.Pressed += () => { _inheritTargetUid = c.Uid; Refresh(); };
                _detailBox.AddChild(cb);
            }
            var goBtn = new Button { Text = "立即 0 碎银无损继承" };
            WuxiaTheme.StylePrimaryButton(goBtn);
            goBtn.Disabled = _inheritTargetUid is null;
            goBtn.Pressed += () =>
            {
                if (_inheritTargetUid is not null)
                    _session.Send(PacketType.InheritEnhance, new InheritEnhancePacket { SourceItemUid = sel.Uid, TargetItemUid = _inheritTargetUid });
            };
            _detailBox.AddChild(goBtn);
        }
        else if (_tab == 2)
        {
            var tpl = GameDataCatalog.Shared.Items.GetValueOrDefault(sel.ItemId);
            var cost = GameFormulas.GetRerollCost(tpl?.LevelReq ?? 1, false);
            _detailBox.AddChild(new Label { Text = $"当前词条 ({sel.Affixes.Count} 条)：\n" + string.Join("\n", sel.Affixes.Select((a, i) => $"  [{i + 1}] {CharacterAndBagModal.FormatAffix(a)}")) + $"\n消耗：1 洗练石 + {cost} 碎银" });
            if (sel.Locked)
            {
                var lk = new Label { Text = "⚠ 已锁定装备受保护，请先在行囊解锁后再重铸。" };
                lk.AddThemeColorOverride("font_color", WuxiaTheme.Vermilion);
                _detailBox.AddChild(lk);
            }
            var reBtn = new Button { Text = sel.Locked ? "已锁定（不可重铸）" : "重铸全部词条", Disabled = sel.Locked };
            WuxiaTheme.StylePrimaryButton(reBtn);
            reBtn.Pressed += () => _session.Send(PacketType.RerollAffix, new RerollAffixPacket { ItemUid = sel.Uid });
            _detailBox.AddChild(reBtn);
        }
    }

    private void RefreshTabHighlight()
    {
        for (int i = 0; i < _tabBtns.Length; i++)
        {
            if (_tabBtns[i] is null) continue;
            if (i == _tab) WuxiaTheme.StylePrimaryButton(_tabBtns[i]);
            else { _tabBtns[i].RemoveThemeStyleboxOverride("normal"); _tabBtns[i].RemoveThemeColorOverride("font_color"); }
        }
    }

    private static void AddCostRow(VBoxContainer parent, string label, long owned, long needed)
    {
        bool ok = owned >= needed;
        var lbl = new Label { Text = $"  • {label}：{owned:N0} / {needed:N0}{(ok ? "" : "（不足）")}" };
        lbl.AddThemeColorOverride("font_color", ok ? WuxiaTheme.CeladonDeep : WuxiaTheme.Vermilion);
        parent.AddChild(lbl);
    }
}
