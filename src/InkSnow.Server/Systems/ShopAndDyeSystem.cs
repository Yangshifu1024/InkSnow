using InkSnow.Server.Persistence;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Formulas;

namespace InkSnow.Server.Systems;

/// <summary>
/// NPC 商店、回收与披风染坊系统：所有购销与换色均即时落库，并强制校验掌柜货单与阵营染料归属，防止伪造发包越权。
/// </summary>
public static class ShopAndDyeSystem
{
    public static (bool Ok, string Message) BuyFromNpc(PlayerRuntime p, GameRepository repo, string npcId, string itemId, int qty)
    {
        qty = System.Math.Clamp(qty, 1, 99);
        var cat = GameDataCatalog.Shared;
        var shopItems = cat.GetNpcShopItems(npcId);
        if (!p.TalkingTo(npcId) || !cat.NpcsById[npcId].Services.Contains("shop") || !shopItems.Contains(itemId))
            return (false, "该掌柜不出售此物");
        if (!cat.Items.TryGetValue(itemId, out var tpl)) return (false, "商品不存在");
        var totalCost = tpl.BuyPrice * qty;
        if (p.Record.Row.Gold < totalCost) return (false, $"碎银不足（需要 {totalCost}）");
        if (!InventoryHelper.AddItem(p.Record.Items, itemId, qty)) return (false, "背包空间不足");
        p.Record.Row.Gold -= totalCost;
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        return (true, $"购买 {cat.GetItemDisplayName(itemId, p.Record.Row.Faction)}×{qty}");
    }

    public static (bool Ok, string Message) SellItem(PlayerRuntime p, GameRepository repo, string itemUid, int qty)
    {
        var it = p.Record.Items.FirstOrDefault(i => i.Uid == itemUid && i.EquippedSlot is null);
        if (it is null) return (false, "未找到背包物品");
        if (it.Locked) return (false, "锁定物品无法出售");
        var sellQty = System.Math.Clamp(qty, 1, it.Quantity);
        var unitPrice = GameFormulas.ComputeItemUnitSellPrice(it);
        var gain = unitPrice * sellQty;
        InventoryHelper.ConsumeByUid(p.Record.Items, itemUid, sellQty);
        p.Record.Row.Gold += gain;
        QuestSystem.SyncNonKillObjectives(p);
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        return (true, $"出售成功，获得碎银 +{gain}");
    }

    public static (bool Ok, string Message) BatchSellJunk(PlayerRuntime p, GameRepository repo)
    {
        var junks = p.Record.Items.Where(InventoryHelper.IsJunk).ToList();
        if (junks.Count == 0) return (false, "背包内无可一键售出的普通装备");
        long gain = 0;
        foreach (var it in junks)
        {
            gain += GameFormulas.ComputeItemUnitSellPrice(it) * it.Quantity;
            p.Record.Items.Remove(it);
        }
        p.Record.Row.Gold += gain;
        QuestSystem.SyncNonKillObjectives(p);
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        return (true, $"批量出售 {junks.Count} 件，获得碎银 +{gain}");
    }

    public static (bool Ok, string Message) SetCloakDye(PlayerRuntime p, GameRepository repo, string dyeId)
    {
        if (!GameDataCatalog.Shared.CloakDyes.TryGetValue(dyeId, out var spec))
            return (false, "未知的披风染坊配色");
        if (spec.Faction != "any" && spec.Faction != p.Record.Row.Faction)
            return (false, "该染料需对应阵营方可使用");
        p.Record.Row.CloakDye = dyeId;
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
        return (true, $"披风已染为「{spec.Label}」");
    }

    public static void SetHideCloak(PlayerRuntime p, GameRepository repo, bool hide)
    {
        p.Record.Row.HideCloak = hide ? 1 : 0;
        p.SelfDirty = true;
        repo.SaveCharacterFull(p.Record);
    }
}
