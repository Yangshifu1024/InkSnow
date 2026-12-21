using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;

namespace InkSnow.Server.Systems;

public static partial class CombatAndAiSystem
{
    public static string ExecuteGmCommand(PlayerRuntime p, string cmdLine, long nowMs, Action<string, float, float> requestTransfer)
    {
        var parts = (cmdLine ?? "").Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0) return "请输入 GM 指令";
        var cmd = parts[0].ToLowerInvariant().TrimStart('/');
        switch (cmd)
        {
            case "level" or "lv":
                if (parts.Length >= 2 && int.TryParse(parts[1], out var lv))
                {
                    p.Record.Row.Level = System.Math.Clamp(lv, 1, GameConstants.MaxLevel);
                    if (parts.Length >= 3 && int.TryParse(parts[2], out var t))
                        p.Record.Row.JobTier = System.Math.Clamp(t, 0, 5);
                    else if (p.Record.Row.Level > 10 && p.Record.Row.JobTier == 0)
                        p.Record.Row.JobTier = GameFormulas.RequiredJobTierForLevel(p.Record.Row.Level);
                    p.Record.Row.QigongPoints = System.Math.Max(p.Record.Row.QigongPoints, GameFormulas.TotalQigongPointsForLevel(p.Record.Row.Level, p.Record.Row.JobTier));
                    p.RecomputeStats(nowMs, false);
                    p.Record.Row.Hp = p.Stats.MaxHp;
                    p.Record.Row.Mp = p.Stats.MaxMp;
                    p.SelfDirty = true;
                    return $"已调整至 Lv.{p.Record.Row.Level}（{p.Record.Row.JobTier}转）";
                }
                return "用法: /lv <1-100>";
            case "gold" or "silver":
                if (parts.Length >= 2 && long.TryParse(parts[1], out var g))
                {
                    p.Record.Row.Gold = System.Math.Max(0, p.Record.Row.Gold + g);
                    p.SelfDirty = true;
                    return $"碎银 +{g}，当前 {p.Record.Row.Gold}";
                }
                return "用法: /gold <数量>";
            case "item":
                if (parts.Length >= 2)
                {
                    var qty = parts.Length >= 3 && int.TryParse(parts[2], out var q) ? System.Math.Clamp(q, 1, 99) : 1;
                    var rarity = parts.Length >= 4 && GameEnumExtensions.TryParseWire<ItemRarity>(parts[3], out var r) ? r : (ItemRarity?)null;
                    if (!InventoryHelper.AddItem(p.Record.Items, parts[1], qty, rarity)) return "物品不存在或背包已满";
                    p.SelfDirty = true;
                    return $"已发放 {parts[1]}×{qty}";
                }
                return "用法: /item <itemId> [qty] [rarity]";
            case "tp" or "map":
                if (parts.Length >= 2 && GameDataCatalog.Shared.Maps.TryGetValue(parts[1], out var mc))
                {
                    float tx = (float)mc.SpawnPoint.X;
                    float tz = (float)mc.SpawnPoint.Z;
                    if (parts.Length >= 4 && float.TryParse(parts[2], out var px) && float.TryParse(parts[3], out var pz))
                    {
                        tx = px;
                        tz = pz;
                    }
                    requestTransfer(mc.Id, tx, tz);
                    return $"正在传送至 {mc.Name} ({tx:F0}, {tz:F0})";
                }
                return "用法: /tp <mapId> [x] [z]";
            case "heal":
                p.RecomputeStats(nowMs, false);
                p.Record.Row.Hp = p.Stats.MaxHp;
                p.Record.Row.Mp = p.Stats.MaxMp;
                p.Record.Row.Rage = 100;
                p.IsDead = false;
                p.SelfDirty = true;
                return "已满血满蓝满怒！";
            case "faction":
                if (parts.Length >= 2 && parts[1] is ("righteous" or "evil" or "none"))
                {
                    p.Record.Row.Faction = parts[1];
                    p.SelfDirty = true;
                    return $"阵营已切换为 {parts[1]}";
                }
                return "用法: /faction <righteous|evil|none>";
            case "clearcd":
                p.Cooldowns.Clear();
                p.RecallCooldownEndsAtMs = 0;
                p.SelfDirty = true;
                return "全部技能冷却已清除";
            default:
                return $"未知 GM 指令：{cmd}（支持: lv/gold/item/tp/heal/faction/clearcd）";
        }
    }
}
