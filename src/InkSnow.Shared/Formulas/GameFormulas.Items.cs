using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Shared.Formulas;

public static partial class GameFormulas
{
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

    public static EnhanceVfxTierSpec GetEnhanceVfxSpec(int enhanceLevel, string faction = "none")
    {
        var tiers = GameDataCatalog.Shared.EnhanceVfxTiers;
        EnhanceVfxTierSpec best = new() { Tier = 0, MinLevel = 0, Label = "凡铁", PrimaryHex = "#ffffff", SecondaryHex = "#ffffff", AuraRing = "none" };
        foreach (var t in tiers)
        {
            if (enhanceLevel >= t.MinLevel && t.Tier >= best.Tier) best = t;
        }
        return best;
    }

    public static long GetRerollCost(int levelReq, bool hasLock)
    {
        var baseCost = 100 + System.Math.Max(1, levelReq) * 18;
        return hasLock ? baseCost * 2 : baseCost;
    }

    /// <summary>
    /// 仅将“未穿戴、未锁定、未淬锋、无绝世词缀的普通装备”视为可一键出售杂物，避免误卖高价值装备。
    /// </summary>
    public static bool IsJunk(ItemInstance it)
    {
        if (it.EquippedSlot is not null || it.Locked || it.EnhanceLevel > 0 || it.LegendaryAffixId is not null)
            return false;
        if (!GameDataCatalog.Shared.Items.TryGetValue(it.ItemId, out var tpl)) return false;
        return tpl.Category.IsEquipment() && it.Rarity == ItemRarity.Common;
    }

    public static long AvailableItemSpace(IEnumerable<ItemInstance> inventory, ItemTemplate tpl)
    {
        long capacity = (long)GameConstants.MaxInventorySlots * (tpl.Stackable ? tpl.MaxStack : 1);
        foreach (var it in inventory)
        {
            if (it.EquippedSlot != null) continue;
            capacity -= !tpl.Stackable ? 1 : it.ItemId == tpl.Id ? it.Quantity : tpl.MaxStack;
        }
        return System.Math.Max(0, capacity);
    }

    public static long ComputeItemUnitSellPrice(ItemInstance item)
    {
        if (!GameDataCatalog.Shared.Items.TryGetValue(item.ItemId, out var tpl)) return 1;
        return System.Math.Max(1, tpl.SellPrice + item.EnhanceLevel * 20);
    }

    /// <summary>
    /// 单条随机词缀：优先避开已存在词缀类型以降低废词缀重复率；若池子不足则逐级放宽兜底，保证不抛空集合异常。
    /// 数值按装备需求等级线性缩放并保留 0.55–1.0 随机区间，使同级装备仍有极品追求空间。
    /// </summary>
    public static Affix RollSingleAffix(ItemCategory slot, int levelReq, ISet<AffixType>? excludeTypes = null, Random? rng = null)
    {
        rng ??= Random.Shared;
        var cat = GameDataCatalog.Shared;
        var candidates = cat.AffixPool
            .Where(p => p.Slots.Contains(slot) && (excludeTypes is null || !excludeTypes.Contains(p.Type)))
            .ToList();
        if (candidates.Count == 0)
            candidates = cat.AffixPool.Where(p => p.Slots.Contains(slot)).ToList();
        if (candidates.Count == 0)
            candidates = cat.AffixPool.ToList();

        var totalWeight = candidates.Sum(c => c.Weight);
        var roll = rng.NextDouble() * totalWeight;
        var chosen = candidates[0];
        foreach (var c in candidates)
        {
            roll -= c.Weight;
            if (roll <= 0) { chosen = c; break; }
        }
        var scale = 0.25 + 0.75 * (System.Math.Clamp(levelReq, 1, 100) / 100.0);
        var frac = 0.55 + rng.NextDouble() * 0.45;
        var val = chosen.Type == AffixType.CritRate
            ? System.Math.Round(System.Math.Max(0.2, chosen.Lv100Max * scale * frac), 1)
            : System.Math.Max(1, System.Math.Round(chosen.Lv100Max * scale * frac));
        // 新手装气血词缀随装备等级增长，避免单条词缀超过同级基础气血。
        if (chosen.Type == AffixType.Hp) val = System.Math.Min(val, System.Math.Round((30 + 10 * levelReq) * frac));
        return new Affix { Type = chosen.Type, Value = val };
    }

    public static List<Affix> RollItemAffixes(ItemCategory slot, ItemRarity rarity, int levelReq, Random? rng = null)
    {
        var count = GameDataCatalog.Shared.RarityAffixCount.TryGetValue(rarity.ToWireName(), out var c) ? c : 0;
        var used = new HashSet<AffixType>();
        var list = new List<Affix>(count);
        for (int i = 0; i < count; i++)
        {
            var a = RollSingleAffix(slot, levelReq, used, rng);
            used.Add(a.Type);
            list.Add(a);
        }
        return list;
    }

    /// <summary>
    /// 分解收益：每级淬锋额外返还 2 个淬锋碎片，让玩家更换淘汰装备时能平滑回血而非心理落差过大。
    /// </summary>
    public static SalvageYieldResult ComputeSalvageYield(ItemInstance item)
    {
        var cat = GameDataCatalog.Shared;
        var tpl = cat.Items.GetValueOrDefault(item.ItemId);
        var levelReq = tpl?.LevelReq ?? 1;
        var tier = System.Math.Max(1, (int)System.Math.Ceiling(levelReq / 10.0));
        var spec = cat.SalvageYields.GetValueOrDefault(item.Rarity.ToWireName())
                   ?? cat.SalvageYields.GetValueOrDefault(ItemRarity.Common.ToWireName())
                   ?? new SalvageYieldSpec { Fragments = 1, SilverPerTier = 10 };
        var extraFragments = item.EnhanceLevel > 0 ? item.EnhanceLevel * 2 : 0;
        return new SalvageYieldResult(
            spec.Fragments + extraFragments,
            spec.RerollStones,
            levelReq >= 40 || item.Rarity == ItemRarity.Legendary ? spec.RefinedIron : 0,
            spec.ColdCrystal,
            spec.FlatSilver > 0 ? spec.FlatSilver : spec.SilverPerTier * tier);
    }

    public static HotbarConfig CreateDefaultHotbar(string sect, int level, int jobTier)
    {
        var slots = new List<string?>(new string?[6]);
        var active = GameDataCatalog.Shared.GetActiveMartialSkillsForSect(sect);
        int i = 0;
        foreach (var skillId in active)
        {
            if (i >= 6) break;
            var sk = GameDataCatalog.Shared.Skills[skillId];
            if (IsSkillUnlocked(sk, level, jobTier)) slots[i++] = skillId;
        }
        return new HotbarConfig
        {
            Slots = slots,
            HpPotionItemId = "hp_potion_small",
            MpPotionItemId = "mp_potion_small",
        };
    }

    /// <summary>
    /// 巅峰秘境 T 阶怪物缩放：血量涨幅高于攻防（0.35 vs 0.22 / 0.15），偏向拉长战斗节奏而非一击秒杀。
    /// </summary>
    public static MonsterTemplate ScaleMonsterForParagonTier(MonsterTemplate tpl, int paragonTier)
    {
        if (paragonTier <= 0) return tpl;
        var mult = 1.0 + paragonTier * 0.35;
        return new MonsterTemplate
        {
            Id = tpl.Id,
            Name = $"{tpl.Name}·T{paragonTier}",
            Level = tpl.Level,
            MaxHp = (int)System.Math.Round(tpl.MaxHp * mult),
            Atk = (int)System.Math.Round(tpl.Atk * (1.0 + paragonTier * 0.22)),
            Def = (int)System.Math.Round(tpl.Def * (1.0 + paragonTier * 0.15)),
            AggroRange = tpl.AggroRange,
            AttackRange = tpl.AttackRange,
            LeashRange = tpl.LeashRange,
            MoveSpeed = tpl.MoveSpeed,
            AttackCooldownSec = tpl.AttackCooldownSec,
            RespawnSec = tpl.RespawnSec,
            Exp = (long)System.Math.Round(tpl.Exp * (1.0 + paragonTier * 0.25)),
            GoldMin = (int)System.Math.Round(tpl.GoldMin * (1.0 + paragonTier * 0.2)),
            GoldMax = (int)System.Math.Round(tpl.GoldMax * (1.0 + paragonTier * 0.2)),
            IsBoss = tpl.IsBoss,
            Scale = tpl.Scale,
            PrimaryColor = tpl.PrimaryColor,
            AccentColor = tpl.AccentColor,
            Drops = tpl.Drops,
        };
    }
}
