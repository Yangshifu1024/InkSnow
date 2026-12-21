using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;

namespace InkSnow.Client.Ui.Modals;

/// <summary>
/// 背包物品穿戴校验、同部位装备属性对比评分与批量分解收益预览（纯逻辑，零 UI 依赖）。
/// </summary>
internal static class ItemComparisonHelper
{
    public enum CompareVerdict
    {
        Better,
        Worse,
        Equal,
    }

    public sealed record StatDelta(string Label, double Delta, string Suffix);

    public sealed record ComparisonResult(CompareVerdict Verdict, double ScoreDiff, List<StatDelta> Deltas);

    public sealed record SalvagePreview(int Count, string YieldSummary);

    public static string? GetUnusableSectReason(ItemTemplate tpl, string sect)
    {
        if (!tpl.Category.IsEquipment()) return null;
        var cat = GameDataCatalog.Shared;
        if (!string.IsNullOrEmpty(tpl.SectReq) && !string.Equals(tpl.SectReq, sect, StringComparison.Ordinal))
        {
            var reqName = cat.SectLabels.GetValueOrDefault(tpl.SectReq, tpl.SectReq);
            return $"仅限{reqName}穿戴";
        }
        if (!string.IsNullOrEmpty(tpl.ArmorClassReq) && cat.Sects.TryGetValue(sect, out var sc)
            && !string.Equals(sc.ArmorClass, tpl.ArmorClassReq, StringComparison.Ordinal))
        {
            return tpl.ArmorClassReq == "heavy" ? "仅限重甲门派" : "仅限轻甲门派";
        }
        return null;
    }

    public static string? GetUnusableReason(ItemTemplate tpl, string sect, int playerLevel)
    {
        var sectReason = GetUnusableSectReason(tpl, sect);
        if (sectReason is not null) return sectReason;
        if (tpl.LevelReq > 1 && playerLevel < tpl.LevelReq
            && (tpl.Category.IsEquipment() || tpl.Category == ItemCategory.Consumable))
        {
            return $"需要 Lv.{tpl.LevelReq}";
        }
        return null;
    }

    public static CompareVerdict? CompareToEquipped(
        ItemInstance item,
        string sect,
        IReadOnlyDictionary<string, ItemInstance> equipped)
    {
        if (!item.SlotType.IsEquipment()) return null;
        var tpl = GameDataCatalog.Shared.Items.GetValueOrDefault(item.ItemId);
        if (tpl is null) return null;
        if (GetUnusableSectReason(tpl, sect) is not null) return null;
        var slotKey = item.SlotType.ToWireName();
        if (!equipped.TryGetValue(slotKey, out var current)) return CompareVerdict.Better;
        return CompareEquipment(item, current).Verdict;
    }

    public static ComparisonResult CompareEquipment(ItemInstance candidate, ItemInstance equipped)
    {
        var c = SumStats(candidate);
        var e = SumStats(equipped);

        var deltas = new List<StatDelta>();
        void AddDelta(string label, double diff, string suffix = "")
        {
            var rounded = Math.Round(diff, 1);
            if (Math.Abs(rounded) >= 0.1) deltas.Add(new StatDelta(label, rounded, suffix));
        }

        double atkCand = (c.AtkMin + c.AtkMax) * 0.5;
        double atkEq = (e.AtkMin + e.AtkMax) * 0.5;
        AddDelta("攻击", atkCand - atkEq);
        AddDelta("防御", c.Def - e.Def);
        AddDelta("气血", c.Hp - e.Hp);
        AddDelta("内力", c.Mp - e.Mp);
        AddDelta("命中", c.Hit - e.Hit);
        AddDelta("闪避", c.Dodge - e.Dodge);
        AddDelta("会心", c.CritRate - e.CritRate, "%");
        AddDelta("爆伤", c.CritDmg - e.CritDmg, "%");
        AddDelta("移速", c.MoveSpeed - e.MoveSpeed, "%");
        AddDelta("减伤", c.DmgRed - e.DmgRed, "%");
        AddDelta("掉宝", c.DropBonus - e.DropBonus, "%");

        double scoreDiff = (atkCand - atkEq) * 3.0
            + (c.Def - e.Def) * 2.0
            + (c.Hp - e.Hp) * 0.25
            + (c.Mp - e.Mp) * 0.1
            + (c.Hit - e.Hit) * 1.2
            + (c.Dodge - e.Dodge) * 1.2
            + (c.CritRate - e.CritRate) * 6.0
            + (c.CritDmg - e.CritDmg) * 1.5
            + (c.MoveSpeed - e.MoveSpeed) * 4.0
            + (c.DmgRed - e.DmgRed) * 5.0
            + (c.DropBonus - e.DropBonus) * 1.0;

        var verdict = scoreDiff > 0.5 ? CompareVerdict.Better
            : scoreDiff < -0.5 ? CompareVerdict.Worse
            : CompareVerdict.Equal;

        return new ComparisonResult(verdict, Math.Round(scoreDiff, 1), deltas);
    }

    public static SalvagePreview ComputeBatchSalvagePreview(PlayerSelfSnapshot self, ItemRarity maxRarity, bool otherSectOnly)
    {
        int count = 0, fragments = 0, reroll = 0, iron = 0, crystal = 0;
        long silver = 0;
        var items = GameDataCatalog.Shared.Items;

        for (int i = 0; i < self.Inventory.Count; i++)
        {
            var it = self.Inventory[i];
            if (!it.SlotType.IsEquipment() || it.Locked || it.EnhanceLevel > 0) continue;
            if (it.Rarity > maxRarity || it.Rarity >= ItemRarity.Epic) continue;
            if (otherSectOnly)
            {
                var tpl = items.GetValueOrDefault(it.ItemId);
                if (tpl is null || GetUnusableSectReason(tpl, self.Sect) is null) continue;
            }
            count++;
            var y = GameFormulas.ComputeSalvageYield(it);
            fragments += y.Fragments;
            reroll += y.RerollStones;
            iron += y.RefinedIron;
            crystal += y.ColdCrystal;
            silver += y.Silver;
        }

        if (count == 0) return new SalvagePreview(0, string.Empty);

        var parts = new List<string>(5);
        if (fragments > 0) parts.Add($"碎片×{fragments}");
        if (reroll > 0) parts.Add($"重铸石×{reroll}");
        if (iron > 0) parts.Add($"玄铁×{iron}");
        if (crystal > 0) parts.Add($"寒晶×{crystal}");
        if (silver > 0) parts.Add($"碎银×{silver}");
        return new SalvagePreview(count, string.Join(" · ", parts));
    }

    private struct StatTotals
    {
        public double AtkMin, AtkMax, Def, Hp, Mp, Hit, Dodge, CritRate, CritDmg, MoveSpeed, DmgRed, DropBonus;
    }

    private static StatTotals SumStats(ItemInstance item)
    {
        var t = new StatTotals();
        if (GameDataCatalog.Shared.Items.TryGetValue(item.ItemId, out var tpl))
        {
            t.AtkMin += tpl.AtkMin ?? 0;
            t.AtkMax += tpl.AtkMax ?? 0;
            t.Def += tpl.Def ?? 0;
            t.Hp += tpl.HpBonus ?? 0;
            t.Mp += tpl.MpBonus ?? 0;
            t.Hit += tpl.HitBonus ?? 0;
            t.Dodge += tpl.DodgeBonus ?? 0;
            t.CritRate += tpl.CritRateBonus ?? 0;
            t.MoveSpeed += tpl.MoveSpeedPct ?? 0;
            t.DmgRed += tpl.DamageReductionPct ?? 0;
        }
        for (int i = 0; i < item.Affixes.Count; i++)
        {
            var a = item.Affixes[i];
            switch (a.Type)
            {
                case AffixType.Atk: t.AtkMin += a.Value; t.AtkMax += a.Value; break;
                case AffixType.Def: t.Def += a.Value; break;
                case AffixType.Hp: t.Hp += a.Value; break;
                case AffixType.Hit: t.Hit += a.Value; break;
                case AffixType.Dodge: t.Dodge += a.Value; break;
                case AffixType.CritRate: t.CritRate += a.Value; break;
                case AffixType.CritDmg: t.CritDmg += a.Value; break;
                case AffixType.MoveSpeed: t.MoveSpeed += a.Value; break;
                case AffixType.DropBonus: t.DropBonus += a.Value; break;
            }
        }
        return t;
    }
}
