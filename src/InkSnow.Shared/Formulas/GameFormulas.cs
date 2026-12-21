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

/// <summary>
/// 共享数值公式真值源：服务端权威结算与客户端界面预览共用同一套实现，避免双端数值漂移。
/// </summary>
public static partial class GameFormulas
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

    /// <summary>
    /// 经验曲线按转职阶段分段（1-9 / 10-19 / 20-39 / 40-59 / 60-79 / 80-99），避免单指数爆炸导致后期断层。
    /// 满级返回 0，溢出经验由 ProgressionSystem 转入巅峰星盘。
    /// </summary>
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

    /// <summary>
    /// 在 10/20/40/60/80 级强制卡住升级，要求先完成对应转职突破，确保分宗与武功解锁节奏不被跳过。
    /// </summary>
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

    /// <summary>
    /// 累计气功点按每级所处理论转数与当前实际转数的较小值累加，防止跳级/补转后多发或少发点数。
    /// </summary>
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

    /// <summary>
    /// 玩法红线：角色等级高于怪物超过 ZeroRewardLevelDelta（5 级）时严格零经验、零碎银、零掉落，杜绝高等级霸占低级图刷资源。
    /// </summary>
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

    /// <summary>
    /// 越级挑战压制系数：轻微越级仅降命中与伤害以拉开成长感，严重越级（>=UnderlevelSevereDelta）则显著提高受击风险。
    /// </summary>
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

    /// <summary>
    /// 玩法红线：阵亡仅扣除当前升级经验槽的 1%，绝不掉级、绝不掉装；满级不再扣经验。
    /// </summary>
    public static long ComputeDeathExpPenalty(int level)
    {
        if (level >= GameConstants.MaxLevel) return 0;
        return (long)System.Math.Floor(ExpToNextLevel(level) * GameConstants.DeathExpPenaltyRate);
    }

    /// <summary>
    /// 组队经验池加成：每多 1 名同图存活队友提升 10% 总池（最多 5 名队友），鼓励结伴刷怪而不致单人失衡。
    /// </summary>
    public static double PartyPoolMultiplier(int memberCount) =>
        1.0 + System.Math.Clamp(memberCount - 1, 0, 5) * 0.10;

    /// <summary>
    /// PVP 治疗与护盾统一按 PvpShieldHealMult（0.60）衰减，防止双人拉锯时无限续航打不动。
    /// </summary>
    public static double ScalePvpHealOrShield(double amount, bool isPvp) =>
        isPvp ? System.Math.Max(1.0, System.Math.Round(amount * GameConstants.PvpShieldHealMult)) : amount;

    /// <summary>
    /// 自愿 PK 判定矩阵（唯一真值源）：仅允许在开放 PK 地图的非安全区内，双方均已一转分宗、阵营对立、非同队且同时开启 PK 模式时交手。
    /// </summary>
    public static (bool Allowed, string? Reason) CanPlayerAttackPlayer(
        string mapId,
        double ax, double az, string aFaction, int aJobTier, bool aPkMode, string? aPartyId,
        double bx, double bz, string bFaction, int bJobTier, bool bPkMode, string? bPartyId)
    {
        if (!GameDataCatalog.Shared.Maps.TryGetValue(mapId, out var mapCfg) || !mapCfg.PkAllowed)
            return (false, "当前区域禁止切磋交手");
        if (MapCollision.IsInsideSafeZone(mapId, ax, az) || MapCollision.IsInsideSafeZone(mapId, bx, bz))
            return (false, "安全区内禁止交手");
        if (aJobTier < 1 || bJobTier < 1 || aFaction == FactionIds.None || bFaction == FactionIds.None)
            return (false, "双方须完成一转分宗后方可交手");
        if (aFaction == bFaction)
            return (false, "同盟侠客不可互相攻击");
        if (!string.IsNullOrEmpty(aPartyId) && aPartyId == bPartyId)
            return (false, "同队伙伴不可互相攻击");
        if (!aPkMode || !bPkMode)
            return (false, "需双方同时开启 PK 模式");
        return (true, null);
    }

    public static bool IsSkillUnlocked(SkillDef skill, int level, int jobTier) =>
        level >= skill.UnlockLevel && jobTier >= skill.RequiredJobTier;

    /// <summary>
    /// 统一伤害结算管线：命中 → 随机攻区间与破甲 → 技能/Boss/暴击加成 → 减伤 → PVP 全局衰减（0.45）。
    /// 普攻不吃 SkillDamageBonus，保证门派武功与平砍的定位区分。
    /// </summary>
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
        double minHitChance = GameConstants.DefaultMinHitChance,
        double finalDamageMult = 1.0,
        Random? rng = null)
    {
        rng ??= Random.Shared;
        var hitChance = System.Math.Clamp(GameConstants.BaseHitChance + (attacker.Hit - targetDodge) * 0.002 + hitChanceBonus, minHitChance, GameConstants.MaxHitChance);
        if (rng.NextDouble() > hitChance) return new DamageResult(0, false, true, false);

        var rawRoll = attacker.AtkMin + rng.NextDouble() * System.Math.Max(0, attacker.AtkMax - attacker.AtkMin);
        var penChance = System.Math.Min(1.0, attacker.ArmorPenChance + (skill?.ExtraArmorPenPct ?? 0) / 100.0);
        var armorPenTriggered = forceArmorPen || rng.NextDouble() < penChance;
        var effectiveDef = armorPenTriggered ? 0 : targetDef * GameConstants.ArmorDefenseFactor;

        var isBasic = skill is null || skill.Hotkey == "A" || skill.Id == SkillIds.DefaultBasicAttack;
        var mult = skill is not null ? skill.Multiplier * (isBasic ? 1.0 : 1.0 + attacker.SkillDamageBonus) : 1.0;

        var baseDmg = System.Math.Max(2.0, (rawRoll - effectiveDef) * mult);
        if (isBossTarget && skill?.BossDamageBonusPct is > 0) baseDmg *= 1.0 + skill.BossDamageBonusPct.Value / 100.0;
        if (extraDamageMult != 1.0) baseDmg *= extraDamageMult;

        var critChance = System.Math.Min(1.0, (attacker.CritRate + (extraCritPct ?? skill?.ExtraCritPct ?? 0)) / 100.0);
        var isCrit = forceCrit || rng.NextDouble() < critChance;
        if (isCrit) baseDmg *= attacker.CritDamage;

        if (targetDamageReduction > 0) baseDmg *= 1.0 - System.Math.Min(GameConstants.MaxDamageReduction, targetDamageReduction);
        if (isPvp) baseDmg *= GameConstants.PvpDamageMult;
        if (finalDamageMult != 1.0) baseDmg *= finalDamageMult;

        return new DamageResult((int)System.Math.Max(1, System.Math.Round(baseDmg)), isCrit, false, armorPenTriggered);
    }
}
