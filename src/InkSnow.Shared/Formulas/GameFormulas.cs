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

    public static bool IsSkillUnlocked(SkillDef skill, int level, int jobTier) =>
        level >= skill.UnlockLevel && jobTier >= skill.RequiredJobTier;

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
}
