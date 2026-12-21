using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Server.Systems;

/// <summary>
/// 任务进度与交付系统：击杀/对话类为事件驱动推进，收集/阵营/淬锋类在接取与交付前动态重算，避免背包变动导致进度不同步。
/// </summary>
public static class QuestSystem
{
    public static List<QuestProgressDto> GetAvailableAndActiveForNpc(PlayerRuntime p, string npcId)
    {
        var cat = GameDataCatalog.Shared;
        var result = new List<QuestProgressDto>();
        foreach (var qid in cat.QuestOrder)
        {
            if (!cat.Quests.TryGetValue(qid, out var def)) continue;
            var existing = p.Record.Quests.FirstOrDefault(q => q.QuestId == qid);
            if (existing is not null && !(existing.Status == QuestStatus.Completed && def.Repeatable))
            {
                if ((existing.Status == QuestStatus.Ready && def.TurnInFor(existing, p.Record.Row.Faction) == npcId)
                    || (existing.Status == QuestStatus.Active && def.GiverNpcId == npcId))
                    result.Add(existing);
                continue;
            }
            if (def.GiverNpcId != npcId) continue;
            if (p.Record.Row.Level < def.MinLevel || p.Record.Row.JobTier < def.RequiredJobTier) continue;
            if (!string.IsNullOrEmpty(def.PrereqQuestId))
            {
                var pre = p.Record.Quests.FirstOrDefault(q => q.QuestId == def.PrereqQuestId);
                if (pre is null || pre.Status != QuestStatus.Completed) continue;
            }
            result.Add(new QuestProgressDto { QuestId = qid, Status = QuestStatus.Available, Progress = [] });
        }
        return result;
    }

    public static (bool Ok, string? Error) AcceptQuest(PlayerRuntime p, string questId)
    {
        var cat = GameDataCatalog.Shared;
        if (!cat.Quests.TryGetValue(questId, out var def)) return (false, "任务不存在");
        if (p.Record.Row.Level < def.MinLevel || p.Record.Row.JobTier < def.RequiredJobTier)
            return (false, $"需要 Lv.{def.MinLevel} 且 {def.RequiredJobTier} 转");
        if (!string.IsNullOrEmpty(def.PrereqQuestId))
        {
            var pre = p.Record.Quests.FirstOrDefault(q => q.QuestId == def.PrereqQuestId);
            if (pre is null || pre.Status != QuestStatus.Completed) return (false, "尚未完成前置任务");
        }
        var existing = p.Record.Quests.FirstOrDefault(q => q.QuestId == questId);
        if (existing is not null)
        {
            if (existing.Status is QuestStatus.Active or QuestStatus.Ready) return (false, "任务已在进行中");
            if (!def.Repeatable && existing.Status == QuestStatus.Completed) return (false, "该任务已完成");
            existing.Status = QuestStatus.Active;
            existing.Progress = [];
        }
        else
        {
            p.Record.Quests.Add(new QuestProgressDto { QuestId = questId, Status = QuestStatus.Active, Progress = [] });
        }
        SyncNonKillObjectives(p);
        p.SelfDirty = true;
        return (true, null);
    }

    public static void OnTalkNpc(PlayerRuntime p, string npcId) => AdvanceObjectives(p, QuestObjectiveType.Talk, npcId, 1);
    public static void OnKillMonster(PlayerRuntime p, string monsterTemplateId) => AdvanceObjectives(p, QuestObjectiveType.Kill, monsterTemplateId, 1);
    public static void OnEnhanceSuccess(PlayerRuntime p, int newLevel) => AdvanceObjectives(p, QuestObjectiveType.Enhance, null, 1, newLevel);
    private static bool MatchesKill(QuestDef def, string mapId, string? target, string? monsterId) =>
        target?.EndsWith("_any", StringComparison.Ordinal) == true
            ? GameDataCatalog.Shared.NpcsById[def.GiverNpcId].MapId == mapId
              && GameDataCatalog.Shared.GetSpawnZonesForMap(mapId).Any(z => z.MonsterId == monsterId)
            : string.IsNullOrEmpty(target) || target == monsterId;

    public static int HuntPriority(PlayerRuntime p, string monsterId)
    {
        int priority = 0;
        foreach (var q in p.Record.Quests)
        {
            if (q.Status != QuestStatus.Active || !GameDataCatalog.Shared.Quests.TryGetValue(q.QuestId, out var def)) continue;
            for (int i = 0; i < def.Objectives.Count; i++)
            {
                var obj = def.Objectives[i];
                if (obj.Type != QuestObjectiveType.Kill || !MatchesKill(def, p.MapId, obj.TargetId, monsterId)
                    || q.Progress.GetValueOrDefault(i.ToString()) >= obj.Required) continue;
                if (obj.TargetId?.EndsWith("_any", StringComparison.Ordinal) != true) return 2;
                priority = 1;
            }
        }
        return priority;
    }

    private static void AdvanceObjectives(PlayerRuntime p, QuestObjectiveType type, string? targetId, int delta, int setVal = -1)
    {
        var cat = GameDataCatalog.Shared;
        bool changed = false;
        foreach (var qp in p.Record.Quests)
        {
            if (qp.Status is not (QuestStatus.Active or QuestStatus.Ready)) continue;
            if (!cat.Quests.TryGetValue(qp.QuestId, out var def)) continue;
            for (int i = 0; i < def.Objectives.Count; i++)
            {
                var obj = def.Objectives[i];
                if (obj.Type != type) continue;
                if (type == QuestObjectiveType.Kill && !MatchesKill(def, p.MapId, obj.TargetId, targetId)) continue;
                if (type == QuestObjectiveType.Talk && !string.IsNullOrEmpty(obj.TargetId) && obj.TargetId != targetId) continue;
                var key = i.ToString();
                var cur = qp.Progress.GetValueOrDefault(key);
                var next = setVal >= 0 ? System.Math.Min(obj.Required, System.Math.Max(cur, setVal)) : System.Math.Min(obj.Required, cur + delta);
                if (next != cur)
                {
                    qp.Progress[key] = next;
                    changed = true;
                }
            }
            if (IsReadyToTurnIn(p, def, qp) && qp.Status != QuestStatus.Ready)
            {
                qp.Status = QuestStatus.Ready;
                changed = true;
                p.SendNotice("info", $"任务「{def.Title}」已完成目标，请前往交付！");
            }
        }
        if (changed) p.SelfDirty = true;
    }

    /// <summary>
    /// 同步非事件累积型目标（收集、分宗、最高淬锋等级），保证玩家先拿到物品或先强化再接任务也能立即识别。
    /// </summary>
    public static void SyncNonKillObjectives(PlayerRuntime p)
    {
        var cat = GameDataCatalog.Shared;
        foreach (var qp in p.Record.Quests)
        {
            if (qp.Status is not (QuestStatus.Active or QuestStatus.Ready)) continue;
            if (!cat.Quests.TryGetValue(qp.QuestId, out var def)) continue;
            for (int i = 0; i < def.Objectives.Count; i++)
            {
                var obj = def.Objectives[i];
                var key = i.ToString();
                if (obj.Type == QuestObjectiveType.Collect && !string.IsNullOrEmpty(obj.TargetId))
                {
                    qp.Progress[key] = System.Math.Min(obj.Required, InventoryHelper.CountItem(p.Record.Items, obj.TargetId));
                }
                else if (obj.Type == QuestObjectiveType.Faction)
                {
                    qp.Progress[key] = p.Record.Row.Faction != FactionIds.None || qp.Progress.GetValueOrDefault("zhenying") is 1 or 2 ? obj.Required : 0;
                }
                else if (obj.Type == QuestObjectiveType.Enhance)
                {
                    var maxEnh = p.Record.Items.Count > 0 ? p.Record.Items.Max(it => it.EnhanceLevel) : 0;
                    qp.Progress[key] = System.Math.Min(obj.Required, maxEnh);
                }
            }
            qp.Status = IsReadyToTurnIn(p, def, qp) ? QuestStatus.Ready : QuestStatus.Active;
        }
    }

    public static bool IsReadyToTurnIn(PlayerRuntime p, QuestDef def, QuestProgressDto qp)
    {
        for (int i = 0; i < def.Objectives.Count; i++)
        {
            var obj = def.Objectives[i];
            var cur = obj.Type == QuestObjectiveType.Collect && !string.IsNullOrEmpty(obj.TargetId)
                ? InventoryHelper.CountItem(p.Record.Items, obj.TargetId)
                : qp.Progress.GetValueOrDefault(i.ToString());
            if (cur < obj.Required) return false;
        }
        return true;
    }

    /// <summary>
    /// 交付校验先重新同步动态目标再扣材料、发奖励，并兼容旧任务表里通过任务直接解锁转职阶数的路径。
    /// </summary>
    public static (bool Ok, string? Error) CompleteQuest(PlayerRuntime p, string questId, long nowMs, out List<CombatEventDto> events)
    {
        events = [];
        var cat = GameDataCatalog.Shared;
        if (!cat.Quests.TryGetValue(questId, out var def)) return (false, "任务不存在");
        var qp = p.Record.Quests.FirstOrDefault(q => q.QuestId == questId);
        if (qp is null || qp.Status is not (QuestStatus.Active or QuestStatus.Ready)) return (false, "任务未接取");
        SyncNonKillObjectives(p);
        if (!IsReadyToTurnIn(p, def, qp)) return (false, "任务目标尚未全部完成");

        var row = p.Record.Row;
        if (row.Gold < def.SilverCost) return (false, "碎银不足");
        if (def.UnlockJobTier is int tier && row.JobTier < tier &&
            (row.JobTier + 1 != tier || row.Level < GameConstants.JobTierRequiredLevels[tier] ||
             (tier == 1 && qp.Progress.GetValueOrDefault("zhenying") is not (1 or 2))))
            return (false, "请先满足试炼条件并选择阵营");

        // 在副本中模拟完整的扣发过程。只修改数量与列表，不修改已有装备的词缀。
        var items = p.Record.Items.ConvertAll(it => it.CopyForInventory());
        foreach (var obj in def.Objectives.Where(o => o.Type == QuestObjectiveType.Collect && !string.IsNullOrEmpty(o.TargetId)))
            if (!InventoryHelper.ConsumeItem(items, obj.TargetId!, obj.Required))
                return (false, "任务所需物品不足或已锁定");
        foreach (var ri in def.RewardItems)
            if (!InventoryHelper.AddItem(items, ri.ForSect(row.Sect), ri.Count, ri.Rarity))
                return (false, "无法放入全部奖励，请整理背包后重新交付");

        p.Record.Items = items;
        row.Gold += def.RewardGold - def.SilverCost;
        if (def.QigongPoints is > 0) row.QigongPoints += def.QigongPoints.Value;
        if (def.UnlockJobTier is int target && row.JobTier < target)
            ProgressionSystem.ApplyTrialReward(p, qp, target, nowMs);
        if (def.RewardExp > 0)
        {
            ProgressionSystem.GrantExp(p, def.RewardExp, nowMs, out var lvEvents);
            events.AddRange(lvEvents);
        }
        qp.Status = QuestStatus.Completed;
        qp.CompletedCount++;
        SyncNonKillObjectives(p);
        p.SelfDirty = true;
        p.SendNotice("info", $"完成任务「{def.Title}」！经验 +{def.RewardExp}，碎银 +{def.RewardGold}");
        return (true, null);
    }

    public static bool AbandonQuest(PlayerRuntime p, string questId)
    {
        var qp = p.Record.Quests.FirstOrDefault(q => q.QuestId == questId);
        if (qp is null || qp.Status == QuestStatus.Completed) return false;
        p.Record.Quests.Remove(qp);
        p.SelfDirty = true;
        return true;
    }
}
