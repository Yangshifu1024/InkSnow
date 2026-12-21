using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;

namespace InkSnow.Server.Systems;

/// <summary>
/// 背包容器操作辅助：统一处理堆叠上限、随机词缀生成、绝世词缀抽取与锁定保护，保证全系统入包/扣除语义一致。
/// </summary>
public static class InventoryHelper
{
    public static int UsedBagSlots(List<ItemInstance> items) =>
        items.Count(i => i.EquippedSlot is null);

    public static bool AddItem(List<ItemInstance> items, string itemId, int qty = 1, ItemRarity? rarityOverride = null, Random? rng = null)
    {
        var cat = GameDataCatalog.Shared;
        if (!cat.Items.TryGetValue(itemId, out var tpl)) return false;

        if (qty <= 0) return false;
        long capacity = (long)(GameConstants.MaxInventorySlots - UsedBagSlots(items)) * (tpl.Stackable ? tpl.MaxStack : 1);
        if (tpl.Stackable)
            capacity += items.Where(i => i.EquippedSlot is null && i.ItemId == itemId).Sum(i => (long)tpl.MaxStack - i.Quantity);
        if (qty > capacity) return false;

        if (tpl.Stackable)
        {
            var remaining = qty;
            foreach (var existing in items.Where(i => i.EquippedSlot is null && i.ItemId == itemId && i.Quantity < tpl.MaxStack))
            {
                var space = tpl.MaxStack - existing.Quantity;
                var take = System.Math.Min(space, remaining);
                existing.Quantity += take;
                remaining -= take;
                if (remaining <= 0) return true;
            }
            while (remaining > 0)
            {
                if (UsedBagSlots(items) >= GameConstants.MaxInventorySlots) return false;
                var take = System.Math.Min(tpl.MaxStack, remaining);
                items.Add(new ItemInstance
                {
                    Uid = Guid.NewGuid().ToString(),
                    ItemId = itemId,
                    SlotType = tpl.Category,
                    Quantity = take,
                    Rarity = rarityOverride ?? tpl.Rarity,
                    PoolRemaining = tpl.PoolCapacity,
                });
                remaining -= take;
            }
            return true;
        }

        for (int i = 0; i < qty; i++)
        {
            if (UsedBagSlots(items) >= GameConstants.MaxInventorySlots) return false;
            var rarity = rarityOverride ?? tpl.Rarity;
            var isEquip = tpl.Category.IsEquipment();
            var affixes = isEquip
                ? GameFormulas.RollItemAffixes(tpl.Category, rarity, tpl.LevelReq, rng)
                : [];
            string? legAffix = null;
            if (isEquip && rarity == ItemRarity.Legendary)
            {
                var sect = tpl.SectReq ?? "blade";
                if (cat.LegendaryAffixesBySect.TryGetValue(sect, out var pool) && pool.Count > 0)
                {
                    legAffix = pool[(rng ?? Random.Shared).Next(pool.Count)];
                }
            }
            items.Add(new ItemInstance
            {
                Uid = Guid.NewGuid().ToString(),
                ItemId = itemId,
                SlotType = tpl.Category,
                Quantity = 1,
                Rarity = rarity,
                Affixes = affixes,
                LegendaryAffixId = legAffix,
                PoolRemaining = tpl.PoolCapacity,
            });
        }
        return true;
    }

    public static int CountItem(List<ItemInstance> items, string itemId) =>
        items.Where(i => i.EquippedSlot is null && i.ItemId == itemId).Sum(i => i.Quantity);

    public static bool ConsumeItem(List<ItemInstance> items, string itemId, int qty, bool skipLocked = true)
    {
        var available = items.Where(i => i.EquippedSlot is null && i.ItemId == itemId && (!skipLocked || !i.Locked)).Sum(i => i.Quantity);
        if (available < qty) return false;
        var rem = qty;
        // 倒序遍历扣除可避免 RemoveAt 后跳过下一项；默认跳过已锁定物品防止任务/锻造误吞珍藏道具
        for (int i = items.Count - 1; i >= 0 && rem > 0; i--)
        {
            var it = items[i];
            if (it.EquippedSlot is not null || it.ItemId != itemId || (skipLocked && it.Locked)) continue;
            var take = System.Math.Min(it.Quantity, rem);
            it.Quantity -= take;
            rem -= take;
            if (it.Quantity <= 0) items.RemoveAt(i);
        }
        return true;
    }

    public static bool ConsumeByUid(List<ItemInstance> items, string uid, int qty = 1)
    {
        var it = items.FirstOrDefault(i => i.Uid == uid && i.EquippedSlot is null);
        if (it is null || it.Quantity < qty) return false;
        it.Quantity -= qty;
        if (it.Quantity <= 0) items.Remove(it);
        return true;
    }

    public static bool IsEquipmentCategory(ItemCategory cat) => cat.IsEquipment();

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
}
