using Godot;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;
using static InkSnow.Client.Ui.Modals.ModalUi;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class CharacterAndBagModal
{
    private void ShowItem(PlayerSelfSnapshot s, ItemInstance? item)
    {
        Clear(_detailBox);
        Clear(_actions);
        _details.ScrollVertical = 0;
        var cat = GameDataCatalog.Shared;
        if (item == null || !cat.Items.TryGetValue(item.ItemId, out var tpl))
        {
            _detailBox.AddChild(Text("暂无物品", 20, Muted, true));
            _detailBox.AddChild(Text("可切换分类，或选择左侧已穿戴的装备查看详情。", 15, wrap: true));
            return;
        }

        ItemPresentation.Describe(_detailBox, s, tpl, item);
        _actions.AddChild(Line());
        var row = Row(8);
        _actions.AddChild(row);
        var protect = Button(item.Locked ? "解锁" : "锁定", () =>
            _session.Send(PacketType.ToggleLockItem, new StringIdPacket { Id = item.Uid }));
        row.AddChild(protect);
        Button? primary = null;
        if (item.EquippedSlot is { } slot)
            primary = Button("卸下装备", () => _session.Send(PacketType.UnequipItem, new StringIdPacket { Id = slot.ToWireName() }));
        else
        {
            var total = GameFormulas.ComputeItemUnitSellPrice(item) * item.Quantity;
            var sell = Button($"出售 · {total:N0} 两", () =>
                Confirm("出售物品", $"出售{ItemPresentation.Name(item, s.Faction)} × {item.Quantity}，获得 {total:N0} 两碎银。此操作无法撤销。", "确认出售",
                    () => _session.Send(PacketType.SellItem, new SellItemPacket { ItemUid = item.Uid, Quantity = item.Quantity })));
            sell.Disabled = item.Locked;
            sell.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            row.AddChild(sell);

            if (item.SlotType.IsEquipment())
                primary = Button("穿戴装备", () => _session.Send(PacketType.EquipItem, new StringIdPacket { Id = item.Uid }));
            else if (item.SlotType == ItemCategory.Consumable)
                primary = Button($"使用一份    ·    持有 {item.Quantity}", () =>
                    _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = item.Uid, Quantity = 1 }));
            if (primary != null) primary.Disabled = ItemComparisonHelper.GetUnusableReason(tpl, s.Sect, s.Level) != null;
        }
        if (primary == null) return;
        WuxiaTheme.StylePrimaryButton(primary, Jade);
        primary.CustomMinimumSize = new Vector2(0, 42);
        primary.AddThemeFontSizeOverride("font_size", 17);
        _actions.AddChild(primary);
    }
}
