using Godot;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using static InkSnow.Client.Ui.Modals.ModalUi;

namespace InkSnow.Client.Ui.Modals;

/// <summary>商店与行囊共用的物品详情。货架上尚未生成随机词条，只显示模板属性。</summary>
internal static class ItemPresentation
{
    internal static readonly (string Key, string Label)[] Filters =
        [("all", "全部"), ("equip", "装备"), ("consumable", "丹药"), ("material", "材料")];

    internal static string Name(ItemInstance it, string faction) =>
        GameDataCatalog.Shared.GetItemDisplayName(it.ItemId, faction) + (it.EnhanceLevel > 0 ? $" +{it.EnhanceLevel}" : "");

    internal static void Describe(VBoxContainer box, PlayerSelfSnapshot s, ItemTemplate tpl, ItemInstance? item = null)
    {
        var cat = GameDataCatalog.Shared;
        var rarity = (item?.Rarity ?? tpl.Rarity).ToWireName();
        var art = Panel(Colors.Transparent, Colors.Transparent);
        art.CustomMinimumSize = new Vector2(0, 108);
        art.AddChild(Image(Client.World.IsoAssetRegistry.Shared.GetTexture("res://assets/ui/yunwen.svg")));
        var center = new CenterContainer();
        center.AddChild(Icon(tpl.Id, s.Faction, 76));
        art.AddChild(center);
        box.AddChild(art);
        var heading = Text(item == null ? cat.GetItemDisplayName(tpl.Id, s.Faction) : Name(item, s.Faction), 21,
            WuxiaTheme.RarityColor(rarity).Darkened(0.24f), true, true);
        heading.HorizontalAlignment = HorizontalAlignment.Center;
        box.AddChild(heading);
        var parts = new List<string> { cat.RarityLabels.GetValueOrDefault(rarity, rarity), $"等级 {tpl.LevelReq}" };
        if (!string.IsNullOrEmpty(tpl.SectReq)) parts.Add(cat.SectLabels.GetValueOrDefault(tpl.SectReq, tpl.SectReq));
        if (item?.EquippedSlot != null) parts.Add("已穿戴");
        if (item?.Locked == true) parts.Add("已锁定");
        var meta = Text(string.Join("  ·  ", parts), 14, Muted, wrap: true);
        meta.HorizontalAlignment = HorizontalAlignment.Center;
        box.AddChild(meta);
        box.AddChild(Line());
        var reason = ItemComparisonHelper.GetUnusableReason(tpl, s.Sect, s.Level);
        if (reason != null) box.AddChild(Text($"暂不可用 · {reason}", 14, WuxiaTheme.Vermilion, wrap: true));

        var stats = new List<string>();
        if (tpl.AtkMin.HasValue || tpl.AtkMax.HasValue) stats.Add($"攻击 {tpl.AtkMin:0}–{tpl.AtkMax:0}");
        void Stat(string label, double? value, string unit = "")
        {
            if (value > 0) stats.Add($"{label} +{value:0.#}{unit}");
        }
        Stat("防御", tpl.Def);
        Stat("气血", tpl.HpBonus);
        Stat("内力", tpl.MpBonus);
        Stat("命中", tpl.HitBonus);
        Stat("闪避", tpl.DodgeBonus);
        Stat("会心", tpl.CritRateBonus, "%");
        Stat("移速", tpl.MoveSpeedPct, "%");
        Stat("减伤", tpl.DamageReductionPct, "%");
        if (stats.Count > 0) box.AddChild(Text(string.Join("    ", stats), 15, Jade, true, true));
        if (tpl.PoolCapacity is > 0)
            box.AddChild(Text($"药池余量   {item?.PoolRemaining ?? tpl.PoolCapacity:N0} / {tpl.PoolCapacity:N0}", 14, Jade));
        if (item?.Affixes.Count > 0)
            box.AddChild(Text("附加词条    " + string.Join("    ", item.Affixes.Select(CharacterAndBagModal.FormatAffix)), 15, Jade, wrap: true));
        if (item?.LegendaryAffixId is { } id && cat.LegendaryAffixes.TryGetValue(id, out var leg))
            box.AddChild(Text($"{leg.Name}  ·  {leg.Description}", 14, Rust, wrap: true));
        if (!string.IsNullOrEmpty(tpl.Description))
            box.AddChild(Text(tpl.Description, 15, WuxiaTheme.BambooDark, wrap: true));

        if (item is { EquippedSlot: null } && tpl.Category.IsEquipment() &&
            ItemComparisonHelper.GetUnusableSectReason(tpl, s.Sect) == null &&
            s.Equipped.TryGetValue(tpl.Category.ToWireName(), out var equipped))
        {
            var comparison = ItemComparisonHelper.CompareEquipment(item, equipped);
            var paper = Panel(Color.FromHtml("#f4ebd5"), Rule, 12, 10);
            var column = Column(6);
            paper.AddChild(column);
            column.AddChild(Text($"对比  ·  {Name(equipped, s.Faction)}", 15, WuxiaTheme.BambooDark, true, true));
            column.AddChild(Text($"基础与词条评分  {comparison.ScoreDiff:+0.#;-0.#;持平}", 14,
                comparison.ScoreDiff < 0 ? Rust : Jade));
            var flow = new HFlowContainer();
            flow.AddThemeConstantOverride("h_separation", 14);
            foreach (var delta in comparison.Deltas)
                flow.AddChild(Text($"{delta.Label} {delta.Delta:+0.#;-0.#;0}{delta.Suffix}", 14, delta.Delta > 0 ? Jade : Rust));
            column.AddChild(flow);
            box.AddChild(paper);
        }
    }

    internal static Control Rewards(QuestDef def, PlayerSelfSnapshot s)
    {
        var flow = new HFlowContainer();
        flow.AddThemeConstantOverride("h_separation", 14);
        flow.AddThemeConstantOverride("v_separation", 4);
        void Reward(string text) => flow.AddChild(Text(text, 14, Rust, true));
        if (def.RewardExp > 0) Reward($"经验 +{def.RewardExp:N0}");
        if (def.RewardGold > 0) Reward($"碎银 +{def.RewardGold:N0}");
        if (def.QigongPoints > 0) Reward($"气功点 +{def.QigongPoints}");
        if (def.UnlockJobTier > 0) Reward($"解锁 {def.UnlockJobTier} 转");
        if (def.SilverCost > 0) Reward($"交付需 {def.SilverCost:N0} 两碎银");
        foreach (var item in def.RewardItems)
        {
            var key = item.ForSect(s.Sect);
            var row = Row(4);
            row.AddChild(Icon(key, s.Faction, 26));
            row.AddChild(Text($"{GameDataCatalog.Shared.GetItemDisplayName(key, s.Faction)} ×{item.Count}", 14, Rust));
            flow.AddChild(row);
        }
        return flow;
    }

    // 不把战斗中的气血、内力快照当成物品变动。
    internal static int Fingerprint(PlayerSelfSnapshot s)
    {
        var hash = new HashCode();
        hash.Add(s.Faction);
        hash.Add(s.Level);
        foreach (var it in s.Equipped.Values.Concat(s.Inventory))
        {
            hash.Add(it.Uid);
            hash.Add(it.ItemId);
            hash.Add(it.Blessing);
            hash.Add(it.EquippedSlot);
            hash.Add(it.Quantity);
            hash.Add(it.EnhanceLevel);
            hash.Add(it.Locked);
            hash.Add(it.Rarity);
            hash.Add(it.PoolRemaining);
            hash.Add(it.LegendaryAffixId);
            foreach (var affix in it.Affixes) { hash.Add(affix.Type); hash.Add(affix.Value); }
        }
        return hash.ToHashCode();
    }

}
