using InkSnow.Server.Persistence;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;

namespace InkSnow.Server.Systems;

/// <summary>
/// 百炼淬锋与锻造系统：严格执行 +15 上限、永不碎装、+1~+5 不降级、祝福满 100 必成、同部位继承 0 碎银 100% 无损。
/// 每次状态变更均即时落库并写审计日志，杜绝断线回档刷材料。
/// </summary>
public static class ForgeSystem
{
    public static EnhanceResultDto EnhanceItem(
        PlayerRuntime p,
        GameRepository repo,
        string itemUid,
        string? protectCharmUid,
        string? luckCharmUid,
        long nowMs,
        Random? rng = null)
    {
        rng ??= Random.Shared;
        var item = p.Record.Items.FirstOrDefault(i => i.Uid == itemUid);
        if (item is null) return Fail(itemUid, 0, 0, "未找到该装备");
        if (item.Locked) return Fail(itemUid, item.EnhanceLevel, item.Blessing, "装备已锁定，请先解锁");
        if (!GameDataCatalog.Shared.Items.TryGetValue(item.ItemId, out var tpl) || !tpl.Enhanceable)
            return Fail(itemUid, item.EnhanceLevel, item.Blessing, "该物品无法淬锋强化");
        if (item.EnhanceLevel >= GameConstants.MaxEnhanceLevel)
            return Fail(itemUid, item.EnhanceLevel, item.Blessing, "已达 +15 巅峰淬锋");

        var targetLv = item.EnhanceLevel + 1;
        var step = GameDataCatalog.Shared.EnhanceSteps.FirstOrDefault(s => s.TargetLevel == targetLv);
        if (step is null) return Fail(itemUid, item.EnhanceLevel, item.Blessing, "强化配置异常");

        if (p.Record.Row.Gold < step.SilverCost)
            return Fail(itemUid, item.EnhanceLevel, item.Blessing, $"碎银不足（需要 {step.SilverCost}）");
        if (InventoryHelper.CountItem(p.Record.Items, "enhance_stone") < step.Stones)
            return Fail(itemUid, item.EnhanceLevel, item.Blessing, $"淬锋石不足（需要 {step.Stones}）");
        if (step.RefinedIron > 0 && InventoryHelper.CountItem(p.Record.Items, "refined_iron") < step.RefinedIron)
            return Fail(itemUid, item.EnhanceLevel, item.Blessing, $"精炼玄铁不足（需要 {step.RefinedIron}）");
        if (step.ColdCrystal > 0 && InventoryHelper.CountItem(p.Record.Items, "cold_crystal") < step.ColdCrystal)
            return Fail(itemUid, item.EnhanceLevel, item.Blessing, $"寒玉晶不足（需要 {step.ColdCrystal}）");

        double luckBonus = 0;
        if (!string.IsNullOrEmpty(luckCharmUid))
        {
            var charm = p.Record.Items.FirstOrDefault(i => i.Uid == luckCharmUid && i.EquippedSlot is null && !i.Locked);
            if (charm is not null && GameDataCatalog.Shared.Items.TryGetValue(charm.ItemId, out var cTpl))
            {
                luckBonus = cTpl.ConsumableEffect switch
                {
                    "luck_charm_small" => 0.05,
                    "luck_charm_mid" => 0.10,
                    "luck_charm_large" => 0.18,
                    _ => 0,
                };
                if (luckBonus > 0) InventoryHelper.ConsumeByUid(p.Record.Items, charm.Uid, 1);
            }
        }

        bool hasProtect = false;
        if (!string.IsNullOrEmpty(protectCharmUid) && step.DowngradeOnFail)
        {
            var pCharm = p.Record.Items.FirstOrDefault(i => i.Uid == protectCharmUid && i.EquippedSlot is null && !i.Locked);
            if (pCharm is not null)
            {
                hasProtect = true;
                InventoryHelper.ConsumeByUid(p.Record.Items, pCharm.Uid, 1);
            }
        }

        p.Record.Row.Gold -= step.SilverCost;
        InventoryHelper.ConsumeItem(p.Record.Items, "enhance_stone", step.Stones);
        if (step.RefinedIron > 0) InventoryHelper.ConsumeItem(p.Record.Items, "refined_iron", step.RefinedIron);
        if (step.ColdCrystal > 0) InventoryHelper.ConsumeItem(p.Record.Items, "cold_crystal", step.ColdCrystal);

        bool guaranteed = item.Blessing >= GameConstants.MaxBlessing;
        double rate = System.Math.Min(1.0, step.BaseChance + luckBonus);
        bool success = guaranteed || rng.NextDouble() < rate;

        if (success)
        {
            item.EnhanceLevel = targetLv;
            item.Blessing = 0;
            QuestSystem.OnEnhanceSuccess(p, targetLv);
            p.RecomputeStats(nowMs);
            p.SelfDirty = true;
            repo.SaveCharacterFull(p.Record);
            repo.AddAuditLog(p.CharId, "enhance_success", new { itemUid, targetLv, guaranteed });
            return new EnhanceResultDto
            {
                Success = true,
                Message = guaranteed ? $"祝福满溢，保底淬锋至 +{targetLv}！" : $"淬锋成功！装备升至 +{targetLv}！",
                ItemUid = itemUid,
                NewLevel = targetLv,
                Blessing = 0,
            };
        }

        // 失败兜底红线：永不碎装；仅 +6 及以上且未使用护符时降 1 级，并累加保底祝福值
        if (step.DowngradeOnFail && !hasProtect && item.EnhanceLevel > 5)
        {
            item.EnhanceLevel--;
        }
        item.Blessing = System.Math.Min(GameConstants.MaxBlessing, item.Blessing + step.BlessingOnFail);
        p.RecomputeStats(nowMs);
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        repo.AddAuditLog(p.CharId, "enhance_fail", new { itemUid, level = item.EnhanceLevel, blessing = item.Blessing, hasProtect });
        return new EnhanceResultDto
        {
            Success = false,
            Message = hasProtect
                ? $"淬锋未成（护符生效未降级），祝福值 +{step.BlessingOnFail}（{item.Blessing}/{GameConstants.MaxBlessing}）"
                : $"淬锋未成，祝福值 +{step.BlessingOnFail}（{item.Blessing}/{GameConstants.MaxBlessing}）",
            ItemUid = itemUid,
            NewLevel = item.EnhanceLevel,
            Blessing = item.Blessing,
        };
    }

    /// <summary>
    /// 同部位无损继承：0 碎银将源装备淬锋等级与祝福值 100% 转移至目标装备并清零源装备，鼓励玩家随时换新装不留负担。
    /// </summary>
    public static (bool Ok, string Message) InheritEnhance(PlayerRuntime p, GameRepository repo, string srcUid, string dstUid, long nowMs)
    {
        if (srcUid == dstUid) return (false, "源装备与目标装备不可相同");
        var src = p.Record.Items.FirstOrDefault(i => i.Uid == srcUid);
        var dst = p.Record.Items.FirstOrDefault(i => i.Uid == dstUid);
        if (src is null || dst is null) return (false, "未找到对应装备");
        if (src.Locked || dst.Locked) return (false, "锁定装备无法继承");
        if (src.SlotType != dst.SlotType) return (false, "仅支持同部位装备继承");
        if (src.EnhanceLevel <= dst.EnhanceLevel) return (false, "源装备强化等级须高于目标装备");
        if (!GameDataCatalog.Shared.Items.TryGetValue(dst.ItemId, out var dTpl) || !dTpl.Enhanceable)
            return (false, "目标装备不可继承强化");

        // 0 silver, 100% lossless inheritance
        dst.EnhanceLevel = src.EnhanceLevel;
        dst.Blessing = src.Blessing;
        src.EnhanceLevel = 0;
        src.Blessing = 0;
        p.RecomputeStats(nowMs);
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        repo.AddAuditLog(p.CharId, "inherit_enhance", new { srcUid, dstUid, level = dst.EnhanceLevel, cost = GameConstants.InheritSilverCost });
        return (true, $"0 碎银无损继承成功！目标装备现为 +{dst.EnhanceLevel}");
    }

    public static (bool Ok, string Message) SalvageItem(PlayerRuntime p, GameRepository repo, string itemUid)
    {
        var it = p.Record.Items.FirstOrDefault(i => i.Uid == itemUid && i.EquippedSlot is null);
        if (it is null) return (false, "未找到可拆解的背包装备");
        if (it.Locked) return (false, "已锁定装备不可拆解");
        if (!GameDataCatalog.Shared.Items.TryGetValue(it.ItemId, out var tpl) || !InventoryHelper.IsEquipmentCategory(tpl.Category))
            return (false, "仅可拆解装备");

        var yld = GameFormulas.ComputeSalvageYield(it);
        p.Record.Items.Remove(it);
        if (yld.Fragments > 0) InventoryHelper.AddItem(p.Record.Items, "enhance_fragment", yld.Fragments);
        if (yld.RerollStones > 0) InventoryHelper.AddItem(p.Record.Items, "reroll_stone", yld.RerollStones);
        if (yld.RefinedIron > 0) InventoryHelper.AddItem(p.Record.Items, "refined_iron", yld.RefinedIron);
        if (yld.ColdCrystal > 0) InventoryHelper.AddItem(p.Record.Items, "cold_crystal", yld.ColdCrystal);
        p.Record.Row.Gold += yld.Silver;
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        return (true, $"拆解获得：碎片×{yld.Fragments}，碎银 +{yld.Silver}");
    }

    public static (bool Ok, string Message) BatchSalvage(PlayerRuntime p, GameRepository repo, string maxRarity, bool otherSectOnly)
    {
        int maxRank = maxRarity switch { "rare" => 2, "uncommon" => 1, _ => 0 };
        var ownArmor = GameDataCatalog.Shared.Sects.GetValueOrDefault(p.Record.Row.Sect)?.ArmorClass ?? "heavy";
        // 批量分解强制跳过已穿戴、锁定、已淬锋和带绝世词缀的装备，防止误手滑一键毁掉毕业装
        var targets = p.Record.Items.Where(it =>
        {
            if (it.EquippedSlot is not null || it.Locked || it.EnhanceLevel > 0 || it.LegendaryAffixId is not null) return false;
            if (!GameDataCatalog.Shared.Items.TryGetValue(it.ItemId, out var tpl) || !InventoryHelper.IsEquipmentCategory(tpl.Category)) return false;
            int rank = it.Rarity switch { "common" => 0, "uncommon" => 1, "rare" => 2, _ => 99 };
            if (rank > maxRank) return false;
            if (otherSectOnly)
            {
                bool isOther = (!string.IsNullOrEmpty(tpl.SectReq) && tpl.SectReq != p.Record.Row.Sect)
                               || (!string.IsNullOrEmpty(tpl.ArmorClassReq) && tpl.ArmorClassReq != ownArmor);
                if (!isOther) return false;
            }
            return true;
        }).ToList();

        if (targets.Count == 0) return (false, "没有符合条件的背包装备可分解");
        int totalFrag = 0, totalReroll = 0, totalIron = 0, totalCrystal = 0;
        long totalSilver = 0;
        foreach (var it in targets)
        {
            var y = GameFormulas.ComputeSalvageYield(it);
            totalFrag += y.Fragments;
            totalReroll += y.RerollStones;
            totalIron += y.RefinedIron;
            totalCrystal += y.ColdCrystal;
            totalSilver += y.Silver;
            p.Record.Items.Remove(it);
        }
        if (totalFrag > 0) InventoryHelper.AddItem(p.Record.Items, "enhance_fragment", totalFrag);
        if (totalReroll > 0) InventoryHelper.AddItem(p.Record.Items, "reroll_stone", totalReroll);
        if (totalIron > 0) InventoryHelper.AddItem(p.Record.Items, "refined_iron", totalIron);
        if (totalCrystal > 0) InventoryHelper.AddItem(p.Record.Items, "cold_crystal", totalCrystal);
        p.Record.Row.Gold += totalSilver;
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        return (true, $"批量分解 {targets.Count} 件：碎片×{totalFrag}，碎银 +{totalSilver}");
    }

    public static (bool Ok, string Message) CraftEnhanceStone(PlayerRuntime p, GameRepository repo)
    {
        if (!InventoryHelper.ConsumeItem(p.Record.Items, "enhance_fragment", GameConstants.FragmentsPerStone))
            return (false, $"淬锋碎片不足（需要 {GameConstants.FragmentsPerStone}）");
        InventoryHelper.AddItem(p.Record.Items, "enhance_stone", 1);
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        return (true, "成功合成 1 颗淬锋石");
    }

    public static (bool Ok, string Message) RerollAffix(PlayerRuntime p, GameRepository repo, string itemUid, int? lockIndex, long nowMs)
    {
        var it = p.Record.Items.FirstOrDefault(i => i.Uid == itemUid);
        if (it is null) return (false, "未找到装备");
        if (it.Locked) return (false, "锁定装备无法重铸");
        if (it.Affixes.Count == 0) return (false, "该装备没有可重铸的词条");
        if (!GameDataCatalog.Shared.Items.TryGetValue(it.ItemId, out var tpl)) return (false, "物品配置异常");
        var cost = GameFormulas.GetRerollCost(tpl.LevelReq, lockIndex.HasValue);
        if (p.Record.Row.Gold < cost) return (false, $"碎银不足（需要 {cost}）");
        if (InventoryHelper.CountItem(p.Record.Items, "reroll_stone") < 1)
            return (false, "洗练石不足（需要 1）");

        p.Record.Row.Gold -= cost;
        InventoryHelper.ConsumeItem(p.Record.Items, "reroll_stone", 1);
        // 锁定某条词缀时将其类型加入 used 集合，确保重铸后的其他词缀不会撞出重复类型
        var used = new HashSet<string>(StringComparer.Ordinal);
        if (lockIndex is >= 0 && lockIndex.Value < it.Affixes.Count)
            used.Add(it.Affixes[lockIndex.Value].Type);
        for (int i = 0; i < it.Affixes.Count; i++)
        {
            if (lockIndex == i) continue;
            var next = GameFormulas.RollSingleAffix(tpl.Category, tpl.LevelReq, used);
            used.Add(next.Type);
            it.Affixes[i] = next;
        }
        p.RecomputeStats(nowMs);
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        return (true, "词条重铸完成！");
    }

    private static EnhanceResultDto Fail(string uid, int lv, int bless, string msg) =>
        new() { Success = false, Message = msg, ItemUid = uid, NewLevel = lv, Blessing = bless };
}
