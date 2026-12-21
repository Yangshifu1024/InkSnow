using InkSnow.Server.Persistence;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Server.Systems;

/// <summary>
/// 玩家摆摊系统：仅允许在安全区开摊，交易时先扣减/移除卖家物品并落库、再保存买家，杜绝物品 UID 主键冲突与双花复制。
/// </summary>
public static class StallSystem
{
    public static (bool Ok, string Message) OpenStall(PlayerRuntime seller, string title)
    {
        if (seller.IsDead) return (false, "倒地状态无法摆摊");
        if (!MapCollisionSafe(seller)) return (false, "请在安全区内摆摊");
        var clean = (title ?? "").Trim();
        if (string.IsNullOrEmpty(clean)) clean = $"{seller.Name}的小摊";
        if (clean.Length > GameConstants.StallTitleMaxLen) clean = clean[..GameConstants.StallTitleMaxLen];
        seller.Stall = new StallSnapshotDto
        {
            OwnerCharacterId = seller.CharId,
            OwnerName = seller.Name,
            OwnerLevel = seller.Record.Row.Level,
            Title = clean,
            MapId = seller.MapId,
            X = (float)seller.X,
            Z = (float)seller.Z,
            Slots = [],
        };
        seller.HasPendingMove = false;
        seller.SelfDirty = true;
        return (true, $"摊位「{clean}」已开张！");
    }

    public static void CloseStall(PlayerRuntime seller)
    {
        seller.Stall = null;
        seller.SelfDirty = true;
    }

    public static (bool Ok, string Message) AddSlot(PlayerRuntime seller, string itemUid, long price)
    {
        if (seller.Stall is null) return (false, "请先开摊");
        if (seller.Stall.Slots.Count >= GameConstants.StallMaxSlots) return (false, $"摊位已满（最多 {GameConstants.StallMaxSlots} 格）");
        if (price < GameConstants.StallMinPrice || price > GameConstants.StallMaxPrice) return (false, "价格超出合理范围");
        if (seller.Stall.Slots.Any(s => s.Item.Uid == itemUid)) return (false, "该物品已上架");
        var it = seller.Record.Items.FirstOrDefault(i => i.Uid == itemUid && i.EquippedSlot is null);
        if (it is null) return (false, "未找到背包物品");
        if (it.Locked) return (false, "锁定物品无法摆摊");
        var slotIdx = Enumerable.Range(0, GameConstants.StallMaxSlots).First(i => seller.Stall.Slots.All(s => s.SlotIndex != i));
        seller.Stall.Slots.Add(new StallSlotDto { SlotIndex = slotIdx, Item = it, Price = price });
        seller.SelfDirty = true;
        return (true, "商品已上架");
    }

    public static (bool Ok, string Message) RemoveSlot(PlayerRuntime seller, int slotIndex)
    {
        if (seller.Stall is null) return (false, "当前未摆摊");
        var removed = seller.Stall.Slots.RemoveAll(s => s.SlotIndex == slotIndex) > 0;
        if (!removed) return (false, "未找到该摊位格");
        seller.SelfDirty = true;
        return (true, "商品已下架");
    }

    public static (bool Ok, string Message) BuySlot(
        PlayerRuntime buyer,
        PlayerRuntime seller,
        int slotIndex,
        GameRepository repo)
    {
        if (buyer.CharId == seller.CharId) return (false, "不能购买自己的摊位商品");
        if (seller.Stall is null) return (false, "对方已收摊");
        var slot = seller.Stall.Slots.FirstOrDefault(s => s.SlotIndex == slotIndex);
        if (slot is null) return (false, "该商品已被买走或下架");
        if (buyer.Record.Row.Gold < slot.Price) return (false, $"碎银不足（需要 {slot.Price}）");
        if (InventoryHelper.UsedBagSlots(buyer.Record.Items) >= GameConstants.MaxInventorySlots)
            return (false, "你的背包空间不足");
        var item = seller.Record.Items.FirstOrDefault(i => i.Uid == slot.Item.Uid && i.EquippedSlot is null);
        if (item is null)
        {
            seller.Stall.Slots.Remove(slot);
            return (false, "商品已失效");
        }

        // Atomic transfer
        var tax = (long)System.Math.Floor(slot.Price * GameConstants.StallTaxRate);
        var sellerGain = slot.Price - tax;
        buyer.Record.Row.Gold -= slot.Price;
        seller.Record.Row.Gold += sellerGain;
        seller.Record.Items.Remove(item);
        buyer.Record.Items.Add(item);
        seller.Stall.Slots.Remove(slot);

        // 防刷装关键顺序：先落库卖家（移除唯一 item UID），再落库买家（插入同一 UID），避免数据库主键冲突或中断复制
        repo.SaveCharacterFull(seller.Record);
        repo.SaveCharacterFull(buyer.Record);
        repo.AddAuditLog(buyer.CharId, "stall_buy", new { seller = seller.CharId, item = item.ItemId, price = slot.Price, tax });

        buyer.SelfDirty = true;
        seller.SelfDirty = true;
        seller.SendNotice("info", $"{buyer.Name} 购走了你的商品，实收碎银 +{sellerGain}（税 {tax}）");
        return (true, $"购买成功！花费碎银 {slot.Price}");
    }

    private static bool MapCollisionSafe(PlayerRuntime p) =>
        InkSnow.Shared.Math.MapCollision.IsInsideSafeZone(p.MapId, p.X, p.Z);
}
