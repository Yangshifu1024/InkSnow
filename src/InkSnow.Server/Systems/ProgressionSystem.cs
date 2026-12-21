using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Server.World;

namespace InkSnow.Server.Systems;

/// <summary>
/// 角色成长、转职突破与死亡惩罚系统：满级后经验无缝转入巅峰星盘，卡转级别（10/20/40/60/80）蓄满封顶等待突破。
/// </summary>
public static class ProgressionSystem
{
    public static (bool LeveledUp, int LevelsGained) GrantExp(
        PlayerRuntime p,
        long amount,
        long nowMs,
        out List<CombatEventDto> events)
    {
        events = [];
        if (amount <= 0) return (false, 0);
        var row = p.Record.Row;
        if (row.Level >= GameConstants.MaxLevel)
        {
            row.ParagonExp += amount;
            int pgGained = 0;
            while (row.ParagonExp >= GameFormulas.ExpRequiredForParagon(row.ParagonLevel))
            {
                row.ParagonExp -= GameFormulas.ExpRequiredForParagon(row.ParagonLevel);
                row.ParagonLevel++;
                row.ParagonPoints++;
                pgGained++;
            }
            if (pgGained > 0)
            {
                p.RecomputeStats(nowMs);
                p.SendNotice("info", $"巅峰突破！当前巅峰 {row.ParagonLevel}，获得 {pgGained} 点星盘点");
                events.Add(new CombatEventDto
                {
                    Id = Guid.NewGuid().ToString("N")[..8], MapId = p.MapId, Kind = CombatEventKind.Levelup,
                    SourceId = p.CharId, X = (float)p.X, Z = (float)p.Z, Label = $"巅峰 {row.ParagonLevel}",
                });
            }
            p.SelfDirty = true;
            return (pgGained > 0, pgGained);
        }

        // 到达转职卡级点时经验封顶于当前升级槽上限，防止提前囤积海量经验一口气跳过后续转职节奏
        if (GameFormulas.IsLevelLockedByTier(row.Level, row.JobTier))
        {
            var cap = GameFormulas.ExpToNextLevel(row.Level);
            row.Exp = System.Math.Min(cap, row.Exp + amount);
            p.SelfDirty = true;
            return (false, 0);
        }

        row.Exp += amount;
        int gained = 0;
        while (row.Level < GameConstants.MaxLevel && !GameFormulas.IsLevelLockedByTier(row.Level, row.JobTier))
        {
            var need = GameFormulas.ExpToNextLevel(row.Level);
            if (row.Exp < need) break;
            row.Exp -= need;
            row.Level++;
            row.QigongPoints += GameFormulas.QigongPointsPerLevel(row.JobTier);
            gained++;
        }

        if (gained > 0)
        {
            p.RecomputeStats(nowMs, false);
            row.Hp = p.Stats.MaxHp;
            row.Mp = p.Stats.MaxMp;
            FillUnlockedSkills(p);
            p.SendNotice("info", $"修为精进！升至 Lv.{row.Level}，当前气功点 {row.QigongPoints}");
            events.Add(new CombatEventDto
            {
                Id = Guid.NewGuid().ToString("N")[..8], MapId = p.MapId, Kind = CombatEventKind.Levelup,
                SourceId = p.CharId, X = (float)p.X, Z = (float)p.Z, Label = $"Lv.{row.Level}",
            });
        }
        p.SelfDirty = true;
        return (gained > 0, gained);
    }

    /// <summary>
    /// 死亡惩罚：仅扣当前升级经验槽 1%，绝不掉级、绝不掉装，并清空挂机/打坐/回城/移动等持续态防止复活瞬间错乱。
    /// </summary>
    public static void ApplyDeathPenalty(PlayerRuntime p)
    {
        var row = p.Record.Row;
        var penalty = System.Math.Min(row.Exp, GameFormulas.ComputeDeathExpPenalty(row.Level));
        row.Exp = System.Math.Max(0, row.Exp - penalty);
        row.Hp = 0;
        p.IsDead = true;
        p.WaitingForRecall = false;
        p.Record.AutoSettings.Enabled = false;
        p.IsMeditating = false;
        p.IsDancing = false;
        p.IsRageActive = false;
        p.HasPendingMove = false;
        p.RecallEndsAtMs = 0;
        p.AutoTargetMonsterId = null;
        p.SelfDirty = true;
        p.SendNotice("error", penalty > 0 ? $"重伤倒地，损失经验 {penalty}（不掉级、不掉装）" : "重伤倒地（不掉级、不掉装）");
    }

    private static void FillUnlockedSkills(PlayerRuntime p)
    {
        var row = p.Record.Row;
        var activeSkills = GameDataCatalog.Shared.GetActiveMartialSkillsForSect(row.Sect);
        foreach (var skId in activeSkills)
        {
            if (p.Record.Hotbar.Slots.Contains(skId)) continue;
            var sk = GameDataCatalog.Shared.Skills[skId];
            if (!GameFormulas.IsSkillUnlocked(sk, row.Level, row.JobTier)) continue;
            var emptyIdx = p.Record.Hotbar.Slots.FindIndex(string.IsNullOrEmpty);
            if (emptyIdx >= 0) p.Record.Hotbar.Slots[emptyIdx] = skId;
        }
    }

    public static bool CanChooseFaction(PlayerRuntime p) =>
        p.Record.Row.JobTier == 0 && p.Record.Row.Level >= GameConstants.JobTierRequiredLevels[1] &&
        p.Record.Quests.Any(q => q.QuestId == "T1" && q.Status is QuestStatus.Active or QuestStatus.Ready);

    public static (bool Ok, string? Error) ChooseFaction(PlayerRuntime p, string? faction)
    {
        if (!CanChooseFaction(p)) return (false, "请先接取一转试炼");
        if (faction is not (FactionIds.Righteous or FactionIds.Evil)) return (false, "请选择阵营");
        var trial = p.Record.Quests.Single(q => q.QuestId == "T1");
        trial.Progress["zhenying"] = faction == FactionIds.Righteous ? 1 : 2;
        QuestSystem.SyncNonKillObjectives(p);
        p.SelfDirty = true;
        return (true, null);
    }

    internal static void ApplyTrialReward(PlayerRuntime p, QuestProgressDto trial, int tier, long nowMs)
    {
        var row = p.Record.Row;
        if (tier == 1) row.Faction = trial.Progress["zhenying"] == 1 ? FactionIds.Righteous : FactionIds.Evil;
        row.JobTier = tier;
        row.QigongPoints += tier * 2;
        FillUnlockedSkills(p);
        p.RecomputeStats(nowMs, false);
        row.Hp = p.Stats.MaxHp;
        row.Mp = p.Stats.MaxMp;
        p.SendNotice("info", $"恭喜完成 {tier} 转突破！");
    }

    public static List<string> ComputeUnlockedTitles(PlayerRuntime p)
    {
        var row = p.Record.Row;
        var list = new List<string>();
        var maxEnh = p.Record.Items.Count > 0 ? p.Record.Items.Max(i => i.EnhanceLevel) : 0;
        if (row.JobTier >= 1) list.Add("tier1");
        if (row.JobTier >= 2) list.Add("tier2");
        if (row.JobTier >= 3) list.Add("tier3");
        if (row.JobTier >= 4) list.Add("tier4");
        if (row.JobTier >= 5) list.Add("tier5");
        if (row.Level >= 100 && row.ParagonLevel >= 1) list.Add("paragon");
        if (maxEnh >= 7) list.Add("enh7");
        if (maxEnh >= 10) list.Add("enh10");
        if (maxEnh >= 15) list.Add("enh15");
        if (row.Faction == "righteous") list.Add("righteous");
        if (row.Faction == "evil") list.Add("evil");
        return list;
    }
}
