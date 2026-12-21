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
            if (existing is not null)
            {
                if (def.TurnInNpcId == npcId || def.GiverNpcId == npcId)
                {
                    if (existing.Status is QuestStatus.Active or QuestStatus.Ready || (existing.Status == QuestStatus.Completed && def.Repeatable))
                        result.Add(existing);
                }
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
    public static void OnFactionJoined(PlayerRuntime p, string faction) => AdvanceObjectives(p, QuestObjectiveType.Faction, faction, 1);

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
                if (type is QuestObjectiveType.Kill or QuestObjectiveType.Talk && !string.IsNullOrEmpty(obj.TargetId) && obj.TargetId != targetId) continue;
                var key = i.ToString();
                var cur = qp.Progress.GetValueOrDefault(key);
                var next = setVal >= 0 ? System.Math.Max(cur, setVal) : System.Math.Min(obj.Required, cur + delta);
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
                else if (obj.Type == QuestObjectiveType.Faction && p.Record.Row.Faction != FactionIds.None)
                {
                    qp.Progress[key] = obj.Required;
                }
                else if (obj.Type == QuestObjectiveType.Enhance)
                {
                    var maxEnh = p.Record.Items.Count > 0 ? p.Record.Items.Max(it => it.EnhanceLevel) : 0;
                    if (maxEnh > 0) qp.Progress[key] = System.Math.Min(obj.Required, maxEnh);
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

        foreach (var obj in def.Objectives.Where(o => o.Type == QuestObjectiveType.Collect && !string.IsNullOrEmpty(o.TargetId)))
        {
            if (!InventoryHelper.ConsumeItem(p.Record.Items, obj.TargetId!, obj.Required))
                return (false, "任务所需物品不足");
        }
        foreach (var ri in def.RewardItems)
        {
            InventoryHelper.AddItem(p.Record.Items, ri.ItemId, ri.Count, ri.Rarity);
        }
        p.Record.Row.Gold += def.RewardGold;
        if (def.QigongPoints is > 0) p.Record.Row.QigongPoints += def.QigongPoints.Value;
        if (def.UnlockJobTier is > 0 && p.Record.Row.JobTier < def.UnlockJobTier.Value)
        {
            p.Record.Row.JobTier = def.UnlockJobTier.Value;
            p.RecomputeStats(nowMs, false);
            p.Record.Row.Hp = p.Stats.MaxHp;
            p.Record.Row.Mp = p.Stats.MaxMp;
        }
        if (def.RewardExp > 0)
        {
            ProgressionSystem.GrantExp(p, def.RewardExp, nowMs, out var lvEvents);
            events.AddRange(lvEvents);
        }
        qp.Status = QuestStatus.Completed;
        qp.CompletedCount++;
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
