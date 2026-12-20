using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;

namespace InkSnow.Shared.Formulas;

public sealed record UnderlevelSuppression(
    int OverLevel,
    string Threat,
    double PlayerHitPenalty,
    double PlayerMinHitChance,
    double PlayerDamageMult,
    double MonsterHitBonus,
    double MonsterDamageMult);

public sealed record DamageResult(
    int Damage,
    bool IsCrit,
    bool IsMiss,
    bool ArmorPenTriggered);

public sealed record SalvageYieldResult(
    int Fragments,
    int RerollStones,
    int RefinedIron,
    int ColdCrystal,
    long Silver);

public static class GameFormulas
{
    public static Dictionary<string, int> CreateDefaultQigongForSect(string sect = "blade")
    {
        var result = new Dictionary<string, int>(StringComparer.Ordinal);
        if (GameDataCatalog.Shared.QigongOrderBySect.TryGetValue(sect, out var order))
        {
            foreach (var id in order) result[id] = 0;
        }
        return result;
    }

    public static ParagonAllocation CreateDefaultParagon() => new();

    public static long ExpToNextLevel(int level)
    {
        if (level >= GameConstants.MaxLevel) return 0;
        if (level <= 9) return (long)System.Math.Round(540.0 * System.Math.Pow(level, 0.95));
        if (level <= 19)
        {
            var t = level - 10;
            return (long)System.Math.Round((double)(8200 + t * 1500 + t * t * 35));
        }
        if (level <= 39)
        {
            var t = level - 20;
            return (long)System.Math.Round((double)(52000 + t * 4000 + t * t * 45));
        }
        if (level <= 59)
        {
            var t = level - 40;
            return (long)System.Math.Round((double)(245000 + t * 18500 + t * t * 120));
        }
        if (level <= 79)
        {
            var t = level - 60;
            return (long)System.Math.Round((double)(860000 + t * 56000 + t * t * 320));
        }
        var t5 = level - 80;
        return (long)System.Math.Round((double)(2180000 + t5 * 112000 + t5 * t5 * 650));
    }

    public static long ExpRequiredForParagon(int paragonLevel)
    {
        var p = System.Math.Max(0, paragonLevel);
        return (long)System.Math.Floor(120_000.0 * System.Math.Pow(1 + 0.12 * p, 1.35));
    }

    public static int RequiredJobTierForLevel(int level)
    {
        if (level >= 80) return 5;
        if (level >= 60) return 4;
        if (level >= 40) return 3;
        if (level >= 20) return 2;
        if (level >= 10) return 1;
        return 0;
    }

    public static bool IsLevelLockedByTier(int level, int jobTier)
    {
        if (level >= GameConstants.MaxLevel) return true;
        if (level == 10 && jobTier < 1) return true;
        if (level == 20 && jobTier < 2) return true;
        if (level == 40 && jobTier < 3) return true;
        if (level == 60 && jobTier < 4) return true;
        if (level == 80 && jobTier < 5) return true;
        return false;
    }

    public static int QigongPointsPerLevel(int jobTier) => jobTier switch
    {
        >= 5 => 6,
        4 => 5,
        3 => 4,
        2 => 3,
        1 => 2,
        _ => 1,
    };

    public static int TotalQigongPointsForLevel(int level, int jobTier)
    {
        var l = System.Math.Clamp(level, 1, GameConstants.MaxLevel);
        int pts = 1;
        for (int lv = 2; lv <= l; lv++)
        {
            int tierAtLv = lv >= 81 ? 5 : lv >= 61 ? 4 : lv >= 41 ? 3 : lv >= 21 ? 2 : lv >= 11 ? 1 : 0;
            pts += QigongPointsPerLevel(System.Math.Min(jobTier, tierAtLv));
        }
        return pts;
    }

    public static string ResolveMonsterLevelThreat(int playerLevel, int monsterLevel)
    {
        if (playerLevel - monsterLevel > GameConstants.ZeroRewardLevelDelta) return "trivial";
        if (monsterLevel - playerLevel > GameConstants.ZeroRewardLevelDelta) return "dangerous";
        if (monsterLevel - playerLevel >= GameConstants.UnderlevelSuppressionStartDelta) return "elevated";
        return "normal";
    }

    public static bool IsZeroRewardDelta(int playerLevel, int monsterLevel) =>
        playerLevel - monsterLevel > GameConstants.ZeroRewardLevelDelta;

    public static double LevelDeltaExpMultiplier(int playerLevel, int monsterLevel)
    {
        var delta = playerLevel - monsterLevel;
        if (delta > GameConstants.ZeroRewardLevelDelta) return 0.0;
        if (delta >= 4) return 0.7;
        if (delta >= 2) return 0.9;
        return 1.0;
    }

    public static UnderlevelSuppression ComputeUnderlevelSuppression(int playerLevel, int monsterLevel)
    {
        var overLevel = System.Math.Max(0, monsterLevel - playerLevel);
        var threat = ResolveMonsterLevelThreat(playerLevel, monsterLevel);
        if (overLevel < GameConstants.UnderlevelSuppressionStartDelta)
        {
            return new UnderlevelSuppression(overLevel, threat, 0, 0.72, 1.0, 0, 1.0);
        }
        if (overLevel < GameConstants.UnderlevelSevereDelta)
        {
            var t = overLevel - GameConstants.UnderlevelSuppressionStartDelta + 1;
            return new UnderlevelSuppression(
                overLevel, threat,
                -0.06 * t, 0.62,
                System.Math.Max(0.6, 1.0 - 0.1 * t),
                0.08 * t,
                1.0 + 0.15 * t);
        }
        var severe = overLevel - GameConstants.UnderlevelSevereDelta + 1;
        return new UnderlevelSuppression(
            overLevel, threat,
            -System.Math.Min(0.55, 0.22 + 0.06 * severe),
            0.35,
            System.Math.Max(0.25, 0.65 - 0.08 * severe),
            System.Math.Min(0.6, 0.25 + 0.07 * severe),
            System.Math.Min(3.5, 1.55 + 0.28 * severe));
    }

    public static long ComputeDeathExpPenalty(int level)
    {
        if (level >= GameConstants.MaxLevel) return 0;
        return (long)System.Math.Floor(ExpToNextLevel(level) * 0.01);
    }

    public static double PartyPoolMultiplier(int memberCount) =>
        1.0 + System.Math.Clamp(memberCount - 1, 0, 5) * 0.10;

    public static double ScalePvpHealOrShield(double amount, bool isPvp) =>
        isPvp ? System.Math.Max(1.0, System.Math.Round(amount * GameConstants.PvpShieldHealMult)) : amount;

    public static (bool Allowed, string? Reason) CanPlayerAttackPlayer(
        string mapId,
        double ax, double az, string aFaction, int aJobTier, bool aPkMode, string? aPartyId,
        double bx, double bz, string bFaction, int bJobTier, bool bPkMode, string? bPartyId)
    {
        if (!GameDataCatalog.Shared.Maps.TryGetValue(mapId, out var mapCfg) || !mapCfg.PkAllowed)
            return (false, "当前区域禁止切磋交手");
        if (MapCollision.IsInsideSafeZone(mapId, ax, az) || MapCollision.IsInsideSafeZone(mapId, bx, bz))
            return (false, "安全区内禁止交手");
        if (aJobTier < 1 || bJobTier < 1 || aFaction == "none" || bFaction == "none")
            return (false, "双方须完成一转分宗后方可交手");
        if (aFaction == bFaction)
            return (false, "同盟侠客不可互相攻击");
        if (!string.IsNullOrEmpty(aPartyId) && aPartyId == bPartyId)
            return (false, "同队伙伴不可互相攻击");
        if (!aPkMode || !bPkMode)
            return (false, "需双方同时开启 PK 模式");
        return (true, null);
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

    public static long ComputeItemUnitSellPrice(ItemInstance item)
    {
        if (!GameDataCatalog.Shared.Items.TryGetValue(item.ItemId, out var tpl)) return 1;
        return System.Math.Max(1, tpl.SellPrice + item.EnhanceLevel * 20);
    }

    public static bool IsSkillUnlocked(SkillDef skill, int level, int jobTier) =>
        level >= skill.UnlockLevel && jobTier >= skill.RequiredJobTier;

    public static DerivedStats ComputeDerivedStats(
        string sect,
        int level,
        int jobTier,
        IReadOnlyDictionary<string, int> qigong,
        ParagonAllocation paragon,
        IEnumerable<ItemInstance> equippedItems,
        bool isRageActive = false,
        bool isQinggongActive = false,
        bool hasBattleShoutBuff = false)
    {
        var cat = GameDataCatalog.Shared;
        if (!cat.Sects.TryGetValue(sect, out var sectCfg))
            sectCfg = cat.Sects["blade"];

        var l = System.Math.Clamp(level, 1, GameConstants.MaxLevel);
        var enhItems = equippedItems.ToList();

        int extraQigongLevels = 0;
        double aoeRadiusBonus = 0;
        foreach (var inst in enhItems)
        {
            if (inst.LegendaryAffixId is "daohun_rusheng" or "jianyi_tongxuan" or "qiangwang_gaishi"
                or "xinglin_shengxin" or "jianshen_guiwei" or "anying_zongshi")
            {
                extraQigongLevels = System.Math.Max(extraQigongLevels, 2);
            }
            if (inst.LegendaryAffixId == "kuanglan_juanxue")
                aoeRadiusBonus = System.Math.Max(aoeRadiusBonus, 1.5);
            else if (inst.LegendaryAffixId is "chunfeng_shili" or "xingluo_wujin")
                aoeRadiusBonus = System.Math.Max(aoeRadiusBonus, 2.0);
        }

        int Qg(string id)
        {
            if (!qigong.TryGetValue(id, out var v)) return 0;
            var b = System.Math.Clamp(v, 0, 40);
            return b > 0 ? b + extraQigongLevels : 0;
        }

        double maxHp = System.Math.Round(sectCfg.BaseHp + (l - 1) * sectCfg.HpPerLv);
        double maxMp = System.Math.Round(sectCfg.BaseMp + (l - 1) * sectCfg.MpPerLv);
        double atkMin = System.Math.Round(sectCfg.BaseAtkMin + (l - 1) * sectCfg.AtkMinPerLv);
        double atkMax = System.Math.Round(sectCfg.BaseAtkMax + (l - 1) * sectCfg.AtkMaxPerLv);
        double def = System.Math.Round(sectCfg.BaseDef + (l - 1) * sectCfg.DefPerLv, 2);
        double hit = System.Math.Round(sectCfg.BaseHit + (l - 1) * sectCfg.HitPerLv, 2);
        double dodge = System.Math.Round(sectCfg.BaseDodge + (l - 1) * sectCfg.DodgePerLv, 2);
        double critRate = sectCfg.BaseCritPct;
        double critDamage = 1.65;
        double moveSpeedBonusPct = 0;
        double damageReduction = 0;
        double weaponAtkPctBonus = 0;
        double armorDefPctBonus = 0;
        double armorHpPctBonus = 0;
        double weaponAtkMultEnd = 1;
        double armorScaleMultEnd = 1;
        double dropBonusPct = 0;
        double goldBonusPct = 0;

        foreach (var inst in enhItems)
        {
            if (!cat.Items.TryGetValue(inst.ItemId, out var tpl)) continue;
            var enh = tpl.Enhanceable ? System.Math.Clamp(inst.EnhanceLevel, 0, GameConstants.MaxEnhanceLevel) : 0;
            var scaleAtkDef = 1.0 + 0.12 * enh;
            var scaleHpMp = 1.0 + 0.08 * enh;

            if (tpl.Category == "weapon")
            {
                atkMin += System.Math.Round((tpl.AtkMin ?? 0) * scaleAtkDef) + 2 * enh;
                atkMax += System.Math.Round((tpl.AtkMax ?? 0) * scaleAtkDef) + 3 * enh;
                hit += (tpl.HitBonus ?? 0) + enh;
                if (enh >= 7) critRate += 2;
                if (enh >= 10) weaponAtkPctBonus += 5;
                if (enh >= 12) critDamage += 0.12;
                if (enh >= 15) weaponAtkMultEnd = 1.12;
            }
            else
            {
                atkMin += System.Math.Round((tpl.AtkMin ?? 0) * scaleAtkDef);
                atkMax += System.Math.Round((tpl.AtkMax ?? 0) * scaleAtkDef);
                def += System.Math.Round((tpl.Def ?? 0) * scaleAtkDef) + System.Math.Round(1.5 * enh);
                maxHp += System.Math.Round((tpl.HpBonus ?? 0) * scaleHpMp);
                maxMp += System.Math.Round((tpl.MpBonus ?? 0) * scaleHpMp);
                hit += (tpl.HitBonus ?? 0) + (tpl.Enhanceable ? enh : 0);
                if (tpl.Enhanceable)
                {
                    if (enh >= 7) armorHpPctBonus += 4;
                    if (enh >= 10) { damageReduction += 0.03; armorDefPctBonus += 5; }
                    if (enh >= 15) armorScaleMultEnd = 1.10;
                }
            }
            dodge += tpl.DodgeBonus ?? 0;
            critRate += tpl.CritRateBonus ?? 0;
            moveSpeedBonusPct += tpl.MoveSpeedPct ?? 0;
            damageReduction += (tpl.DamageReductionPct ?? 0) / 100.0;

            foreach (var affix in inst.Affixes)
            {
                switch (affix.Type)
                {
                    case "atk": atkMin += System.Math.Round(affix.Value * 0.8); atkMax += System.Math.Round(affix.Value); break;
                    case "crit_rate": critRate += affix.Value; break;
                    case "crit_dmg": critDamage += affix.Value / 100.0; break;
                    case "hit": hit += affix.Value; break;
                    case "hp": maxHp += affix.Value; break;
                    case "def": def += affix.Value; break;
                    case "dodge": dodge += affix.Value; break;
                    case "move_speed": moveSpeedBonusPct += affix.Value; break;
                    case "drop_bonus": dropBonusPct += affix.Value; goldBonusPct += affix.Value; break;
                }
            }
        }

        atkMin = System.Math.Round(atkMin * (1 + weaponAtkPctBonus / 100.0) * weaponAtkMultEnd);
        atkMax = System.Math.Round(atkMax * (1 + weaponAtkPctBonus / 100.0) * weaponAtkMultEnd);
        def = System.Math.Round(def * (1 + armorDefPctBonus / 100.0) * armorScaleMultEnd);
        maxHp = System.Math.Round(maxHp * (1 + armorHpPctBonus / 100.0) * armorScaleMultEnd);

        double comboChance = 0, rageGainMult = 1, rageDurationBonusSec = 0, reflectChance = 0;
        double armorPenChance = 0, skillDamageBonus = 0, lifestealPct = 0, cooldownReduction = 0;

        switch (sect)
        {
            case "blade":
                atkMin += Qg("bl_liba_qianjun") * 2;
                atkMax += Qg("bl_liba_qianjun") * 3;
                critRate += Qg("bl_xueren_ningshen") * 0.8;
                hit += Qg("bl_xueren_ningshen") * 2;
                comboChance = System.Math.Min(0.8, Qg("bl_dielang_liandao") * 0.012);
                rageGainMult = 1 + Qg("bl_ranxue_kuangchao") * 0.03;
                rageDurationBonusSec = Qg("bl_ranxue_kuangchao");
                maxHp += Qg("bl_houtu_tiequ") * 25;
                def += Qg("bl_houtu_tiequ") * 2;
                reflectChance = System.Math.Min(0.8, Qg("bl_jieli_dali") * 0.008);
                moveSpeedBonusPct += Qg("bl_jixing_daoyi") * 0.5;
                armorPenChance = System.Math.Min(0.8, Qg("bl_pojia_guanhong") * 0.009);
                skillDamageBonus = Qg("bl_zhenwu_jueji") * 0.012;
                lifestealPct = Qg("bl_shixue_daomang") * 0.0015;
                critDamage += Qg("bl_anying_juesha") * 0.025;
                damageReduction += Qg("bl_sihai_zhenyue") * 0.004;
                break;
            case "sword":
                atkMin += System.Math.Round(Qg("sw_changhong") * 1.8);
                atkMax += System.Math.Round(Qg("sw_changhong") * 2.8);
                dodge += Qg("sw_baibian") * 2.2;
                comboChance = System.Math.Min(0.8, Qg("sw_lianhuan") * 0.015);
                hit += Qg("sw_qingming") * 3;
                critRate += Qg("sw_qingming") * 0.7;
                maxHp += Qg("sw_taixu") * 18;
                def += Qg("sw_taixu") * 1.5;
                moveSpeedBonusPct += Qg("sw_zhuifeng") * 0.6;
                def += System.Math.Round(dodge * (Qg("sw_hushen") * 0.008));
                skillDamageBonus = Qg("sw_benlei") * 0.013;
                armorPenChance = System.Math.Min(0.8, Qg("sw_pokong") * 0.01);
                critDamage += Qg("sw_pokong") * 0.018;
                break;
            case "spear":
                maxHp += Qg("sp_jinzhong") * 22;
                def += Qg("sp_jinzhong") * 2;
                atkMin += System.Math.Round(Qg("sp_henglian") * 2.5);
                atkMax += System.Math.Round(Qg("sp_henglian") * 3.2);
                skillDamageBonus = Qg("sp_qiankun") * 0.012;
                rageGainMult = 1 + Qg("sp_kuangfeng") * 0.035;
                rageDurationBonusSec = Qg("sp_kuangfeng") * 1.2;
                moveSpeedBonusPct += Qg("sp_benlei") * 0.5;
                armorPenChance = System.Math.Min(0.8, Qg("sp_chuanyun") * 0.011);
                critDamage += Qg("sp_zhenye") * 0.025;
                break;
            case "medic":
                maxHp += Qg("md_tixue") * 30;
                maxMp += Qg("md_yunqi") * 25;
                atkMin += System.Math.Round(Qg("md_dianxue") * 2.2);
                atkMax += System.Math.Round(Qg("md_dianxue") * 3.0);
                skillDamageBonus = Qg("md_changgong") * 0.013;
                moveSpeedBonusPct += Qg("md_chunfeng") * 0.5;
                cooldownReduction += Qg("md_chunfeng") * 0.005;
                critRate += Qg("md_xixing") * 0.7;
                armorPenChance = System.Math.Min(0.8, Qg("md_xuanyin") * 0.01);
                critDamage += Qg("md_xuanyin") * 0.02;
                maxHp = System.Math.Round(maxHp * (1 + Qg("md_tianren") * 0.004));
                break;
            case "bow":
                hit += Qg("bw_baibu") * 3;
                atkMin += System.Math.Round(Qg("bw_lieying") * 2.2);
                atkMax += System.Math.Round(Qg("bw_lieying") * 3.1);
                critRate += Qg("bw_ningshen") * 0.9;
                comboChance = System.Math.Min(0.8, Qg("bw_wanjian") * 0.013);
                maxHp += Qg("bw_linghou") * 18;
                dodge += Qg("bw_linghou") * 1.5;
                skillDamageBonus = Qg("bw_zhengben") * 0.012;
                moveSpeedBonusPct += Qg("bw_fengchi") * 0.6;
                armorPenChance = System.Math.Min(0.8, Qg("bw_ruijian") * 0.01);
                critDamage += Qg("bw_tianyu") * 0.026;
                break;
            case "twinblade":
                atkMin += System.Math.Round(Qg("b2_jingke") * 2.1);
                atkMax += System.Math.Round(Qg("b2_jingke") * 3.0);
                critRate += Qg("b2_xinshen") * 1.0;
                comboChance = System.Math.Min(0.8, Qg("b2_kuaidao") * 0.016);
                dodge += Qg("b2_suixing") * 2.2;
                maxHp += Qg("b2_suixing") * 16;
                hit += Qg("b2_jingzhun") * 3;
                critDamage += Qg("b2_jingzhun") * 0.008;
                skillDamageBonus = Qg("b2_xushi") * 0.012 + Qg("b2_wuying") * 0.012;
                moveSpeedBonusPct += Qg("b2_canying") * 0.65;
                armorPenChance = System.Math.Min(0.8, Qg("b2_pozhan") * 0.011);
                critDamage += Qg("b2_shunying") * 0.028;
                break;
        }

        // 巅峰星盘
        var vit = System.Math.Max(0, paragon.Vitality);
        var might = System.Math.Max(0, paragon.Might);
        var fortune = System.Math.Max(0, paragon.Fortune);
        maxHp += vit * 45;
        def += vit * 3;
        damageReduction += System.Math.Min(0.15, vit * 0.001);
        atkMin += might * 3;
        atkMax += might * 4;
        critDamage += might * 0.003;
        goldBonusPct += fortune * 1.5;
        dropBonusPct += fortune * 0.8;

        if (isQinggongActive)
        {
            var qgBonus = jobTier >= 4 ? sectCfg.QinggongTier4Pct : sectCfg.QinggongTier2Pct;
            moveSpeedBonusPct += qgBonus > 0 ? qgBonus : 35;
            if (sect == "twinblade")
            {
                atkMin = System.Math.Round(atkMin * (1 + Qg("b2_sanhua") * 0.007));
                atkMax = System.Math.Round(atkMax * (1 + Qg("b2_sanhua") * 0.007));
            }
        }

        if (isRageActive)
        {
            var extraRageAtk = sect == "blade" ? Qg("bl_sihai_zhenyue") * 0.006 : sect == "spear" ? Qg("sp_lingtian") * 0.008 : 0;
            var rageBonus = 0.25 + extraRageAtk;
            atkMin = System.Math.Round(atkMin * (1 + rageBonus));
            atkMax = System.Math.Round(atkMax * (1 + rageBonus));
            def = System.Math.Round(def * 1.25);
            if (sect == "sword") { dodge += 15; cooldownReduction += 0.2; }
            else if (sect == "spear") { critRate += Qg("sp_mori") * 0.7; comboChance = System.Math.Min(0.95, comboChance + Qg("sp_mori") * 0.007); }
            else if (sect == "bow") { critRate += 15; }
            else if (sect == "twinblade") { critDamage += 0.25; dodge += 15; }
            if (enhItems.Any(x => x.LegendaryAffixId == "xuezhan_bafang"))
                reflectChance = System.Math.Min(0.95, reflectChance + 0.15);
        }

        if (hasBattleShoutBuff) damageReduction += 0.2;
        cooldownReduction = System.Math.Min(0.4, cooldownReduction);
        damageReduction = System.Math.Min(0.75, damageReduction);

        return new DerivedStats
        {
            MaxHp = (int)System.Math.Max(1, System.Math.Round(maxHp)),
            MaxMp = (int)System.Math.Max(1, System.Math.Round(maxMp)),
            AtkMin = (int)System.Math.Max(1, System.Math.Round(atkMin)),
            AtkMax = (int)System.Math.Max(System.Math.Round(atkMin), System.Math.Round(atkMax)),
            Def = def,
            Hit = (int)System.Math.Round(hit),
            Dodge = (int)System.Math.Round(dodge),
            CritRate = System.Math.Round(critRate, 2),
            CritDamage = System.Math.Round(critDamage, 3),
            MoveSpeed = System.Math.Round(GameConstants.BaseMoveSpeed * (1 + moveSpeedBonusPct / 100.0), 2),
            ComboChance = comboChance,
            RageGainMult = rageGainMult,
            RageDurationBonusSec = rageDurationBonusSec,
            ReflectChance = reflectChance,
            ArmorPenChance = armorPenChance,
            SkillDamageBonus = skillDamageBonus,
            LifestealPct = lifestealPct,
            DamageReduction = damageReduction,
            CooldownReduction = System.Math.Round(cooldownReduction, 3),
            GoldBonusPct = goldBonusPct,
            DropBonusPct = dropBonusPct,
            AoeRadiusBonus = aoeRadiusBonus,
            ExtraQigongLevels = extraQigongLevels,
        };
    }

    public static DamageResult CalculateDamage(
        DerivedStats attacker,
        double targetDef,
        double targetDodge = 0,
        double targetDamageReduction = 0,
        SkillDef? skill = null,
        bool isPvp = false,
        bool forceArmorPen = false,
        bool forceCrit = false,
        bool isBossTarget = false,
        double? extraCritPct = null,
        double extraDamageMult = 1.0,
        double hitChanceBonus = 0,
        double minHitChance = 0.72,
        double finalDamageMult = 1.0,
        Random? rng = null)
    {
        rng ??= Random.Shared;
        var hitChance = System.Math.Clamp(0.92 + (attacker.Hit - targetDodge) * 0.002 + hitChanceBonus, minHitChance, 0.99);
        if (rng.NextDouble() > hitChance) return new DamageResult(0, false, true, false);

        var rawRoll = attacker.AtkMin + rng.NextDouble() * System.Math.Max(0, attacker.AtkMax - attacker.AtkMin);
        var penChance = System.Math.Min(1.0, attacker.ArmorPenChance + (skill?.ExtraArmorPenPct ?? 0) / 100.0);
        var armorPenTriggered = forceArmorPen || rng.NextDouble() < penChance;
        var effectiveDef = armorPenTriggered ? 0 : targetDef * 0.55;

        var isBasic = skill is null || skill.Hotkey == "A" || skill.Id == "blade_putong_zhanji";
        var mult = skill is not null ? skill.Multiplier * (isBasic ? 1.0 : 1.0 + attacker.SkillDamageBonus) : 1.0;

        var baseDmg = System.Math.Max(2.0, (rawRoll - effectiveDef) * mult);
        if (isBossTarget && skill?.BossDamageBonusPct is > 0) baseDmg *= 1.0 + skill.BossDamageBonusPct.Value / 100.0;
        if (extraDamageMult != 1.0) baseDmg *= extraDamageMult;

        var critChance = System.Math.Min(1.0, (attacker.CritRate + (extraCritPct ?? skill?.ExtraCritPct ?? 0)) / 100.0);
        var isCrit = forceCrit || rng.NextDouble() < critChance;
        if (isCrit) baseDmg *= attacker.CritDamage;

        if (targetDamageReduction > 0) baseDmg *= 1.0 - System.Math.Min(0.75, targetDamageReduction);
        if (isPvp) baseDmg *= GameConstants.PvpDamageMult;
        if (finalDamageMult != 1.0) baseDmg *= finalDamageMult;

        return new DamageResult((int)System.Math.Max(1, System.Math.Round(baseDmg)), isCrit, false, armorPenTriggered);
    }

    public static Affix RollSingleAffix(string slot, int levelReq, ISet<string>? excludeTypes = null, Random? rng = null)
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
        var val = chosen.Type == "crit_rate"
            ? System.Math.Round(System.Math.Max(0.2, chosen.Lv100Max * scale * frac), 1)
            : System.Math.Max(1, System.Math.Round(chosen.Lv100Max * scale * frac));
        return new Affix { Type = chosen.Type, Value = val };
    }

    public static List<Affix> RollItemAffixes(string slot, string rarity, int levelReq, Random? rng = null)
    {
        var count = GameDataCatalog.Shared.RarityAffixCount.TryGetValue(rarity, out var c) ? c : 0;
        var used = new HashSet<string>(StringComparer.Ordinal);
        var list = new List<Affix>(count);
        for (int i = 0; i < count; i++)
        {
            var a = RollSingleAffix(slot, levelReq, used, rng);
            used.Add(a.Type);
            list.Add(a);
        }
        return list;
    }

    public static SalvageYieldResult ComputeSalvageYield(ItemInstance item)
    {
        var cat = GameDataCatalog.Shared;
        var tpl = cat.Items.GetValueOrDefault(item.ItemId);
        var levelReq = tpl?.LevelReq ?? 1;
        var tier = System.Math.Max(1, (int)System.Math.Ceiling(levelReq / 10.0));
        var spec = cat.SalvageYields.GetValueOrDefault(item.Rarity)
                   ?? cat.SalvageYields.GetValueOrDefault("common")
                   ?? new SalvageYieldSpec { Fragments = 1, SilverPerTier = 10 };
        var extraFragments = item.EnhanceLevel > 0 ? item.EnhanceLevel * 2 : 0;
        return new SalvageYieldResult(
            spec.Fragments + extraFragments,
            spec.RerollStones,
            levelReq >= 40 || item.Rarity == "legendary" ? spec.RefinedIron : 0,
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
            HpPotionItemId = GameDataCatalog.Shared.HpPotionIds.FirstOrDefault(),
            MpPotionItemId = GameDataCatalog.Shared.MpPotionIds.FirstOrDefault(),
        };
    }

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
