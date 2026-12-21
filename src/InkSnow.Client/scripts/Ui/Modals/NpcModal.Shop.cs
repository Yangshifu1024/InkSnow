using Godot;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;
using static InkSnow.Client.Ui.Modals.ModalUi;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class NpcModal
{
    // 买入按模板选中，卖出按实例选中。切页和收到新快照均不改变另一页的选中项。
    private sealed class Shelf
    {
        public string Filter = "all";
        public bool MySectOnly;
        public string? Selected;
        public int Quantity = 1;
        public int ScrollY;
    }

    private readonly Shelf _buy = new();
    private readonly Shelf _sell = new();

    private void BuildShop(NpcDialogueDto dlg, PlayerSelfSnapshot s)
    {
        var buying = _page == Page.Buy;
        var state = buying ? _buy : _sell;
        var left = Column(8);
        left.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _workspace.AddChild(left);
        var filters = Row(6);
        left.AddChild(filters);

        void Filter(string category)
        {
            state.Filter = category;
            state.ScrollY = 0;
            _lastContent = null;
            Refresh();
        }
        foreach (var (key, label) in ItemPresentation.Filters)
        {
            var button = Button(label, () => Filter(key), 67);
            Tab(button, state.Filter == key);
            filters.AddChild(button);
        }
        filters.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        if (buying)
        {
            var only = new CheckBox { Text = "仅本门派", ButtonPressed = state.MySectOnly };
            only.AddThemeFontSizeOverride("font_size", 14);
            only.Toggled += value => { state.MySectOnly = value; Filter(state.Filter); };
            filters.AddChild(only);
        }
        else filters.AddChild(SellCommonButton(_session));

        var header = Panel(Pine, Pine, 16, 7);
        var columns = Row();
        header.AddChild(columns);
        var name = Text(buying ? "掌柜货品" : "行囊物品", 14, Cream);
        name.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        columns.AddChild(name);
        columns.AddChild(Cell("持有", 72, Cream));
        columns.AddChild(Cell("单价 / 两", 96, Cream));
        left.AddChild(header);

        var list = Column(4);
        var scroll = Scroll(list);
        left.AddChild(scroll);
        var sheet = Panel(Leaf, Rule, 18, 15, 7);
        sheet.CustomMinimumSize = new Vector2(376, 0);
        _workspace.AddChild(sheet);
        var detail = Column(8);
        sheet.AddChild(detail);
        var rows = new Dictionary<string, (Button Button, ItemTemplate Template, ItemInstance? Instance)>();
        void Select(string key, ItemTemplate tpl, ItemInstance? instance)
        {
            if (state.Selected != key) state.Quantity = 1;
            state.Selected = key;
            foreach (var (id, b) in rows)
            {
                var selected = id == key;
                b.Button.AddThemeStyleboxOverride("normal", Surface(selected ? Color.FromHtml("#f5e4bb") : Leaf,
                    selected ? WuxiaTheme.Brass : Rule));
            }
            Clear(detail);
            TradeDetails(detail, s, state, tpl, instance);
        }

        bool Matches(ItemTemplate t) => state.Filter == "all" ||
            (state.Filter == "equip" ? t.Category.IsEquipment() : t.Category.ToWireName() == state.Filter);
        var owned = s.Inventory.GroupBy(i => i.ItemId).ToDictionary(g => g.Key, g => g.Sum(it => it.Quantity));
        void Offer(string itemId, ItemInstance? item)
        {
            if (!Data.Items.TryGetValue(itemId, out var tpl) || !Matches(tpl)) return;
            if (buying && state.MySectOnly && GameFormulas.GetUnusableSectReason(tpl, s.Sect) != null) return;
            var key = item?.Uid ?? itemId;
            var title = item != null ? ItemPresentation.Name(item, s.Faction) : Data.GetItemDisplayName(itemId, s.Faction);
            long unit = item != null ? GameFormulas.ComputeItemUnitSellPrice(item) : tpl.BuyPrice;
            var count = item?.Quantity ?? owned.GetValueOrDefault(itemId);
            var button = Button("", () => Select(key, tpl, item), 0, 60);
            button.Name = $"Offer_{key}";
            button.TooltipText = title;
            button.AddThemeStyleboxOverride("hover", Surface(Color.FromHtml("#f8ebcc"), WuxiaTheme.Brass));
            button.AddThemeStyleboxOverride("pressed", Surface(WuxiaTheme.PaperDeep, Jade));
            var row = Row(8);
            row.MouseFilter = MouseFilterEnum.Ignore;
            button.AddChild(row);
            row.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
            row.OffsetLeft = 13;
            row.OffsetRight = -14;
            row.AddChild(Icon(itemId, s.Faction, 41));
            var info = Column(2);
            info.MouseFilter = MouseFilterEnum.Ignore;
            info.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            info.SizeFlagsVertical = SizeFlags.ShrinkCenter;
            var itemName = Text(title, 16, Pine, true);
            itemName.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
            info.AddChild(itemName);
            var rarity = (item?.Rarity ?? tpl.Rarity).ToWireName();
            var unavailable = GameFormulas.GetUnusableReason(tpl, s.Sect, s.Level);
            var note = item?.Locked == true ? "已锁定" : unavailable ?? $"等级 {tpl.LevelReq}";
            info.AddChild(Text($"{Data.RarityLabels.GetValueOrDefault(rarity, rarity)}   ·   {note}", 13,
                unavailable != null || item?.Locked == true ? Rust : Muted));
            row.AddChild(info);
            row.AddChild(Cell(count.ToString("N0"), 72, Muted));
            row.AddChild(Cell(unit.ToString("N0"), 96, buying && unit > s.Gold ? WuxiaTheme.Vermilion : Rust));
            list.AddChild(button);
            rows.Add(key, (button, tpl, item));
        }
        if (buying)
            foreach (var itemId in dlg.ShopItemIds) Offer(itemId, null);
        else
            foreach (var item in s.Inventory) Offer(item.ItemId, item);

        if (rows.Count == 0)
        {
            list.AddChild(Text("此分类暂无物品", 16, Muted));
            detail.AddChild(Text("可切换分类查看其他物品。", 15, Muted, wrap: true));
            return;
        }
        var active = state.Selected != null && rows.ContainsKey(state.Selected) ? state.Selected : rows.Keys.First();
        Select(active, rows[active].Template, rows[active].Instance);
        // 先完成容器布局再恢复滚动条，避免还未测量货架时滚动值被截断为 0。
        Callable.From(() =>
        {
            if (!IsInstanceValid(scroll) || !scroll.IsInsideTree()) return;
            scroll.ScrollVertical = state.ScrollY;
            scroll.GetVScrollBar().ValueChanged += value => state.ScrollY = (int)value;
        }).CallDeferred();
    }

    private static Label Cell(string text, int width, Color color)
    {
        var label = Text(text, 15, color);
        label.HorizontalAlignment = HorizontalAlignment.Right;
        label.CustomMinimumSize = new Vector2(width, 0);
        return label;
    }

    private void TradeDetails(VBoxContainer box, PlayerSelfSnapshot s, Shelf state, ItemTemplate tpl, ItemInstance? item)
    {
        var description = Column(7);
        box.AddChild(Scroll(description));
        ItemPresentation.Describe(description, s, tpl, item);
        var stock = Text("", 14, Jade);
        var held = s.Inventory.Where(it => it.ItemId == tpl.Id).Sum(it => it.Quantity);
        box.AddChild(stock);
        box.AddChild(Line());

        bool buying = item == null;
        var price = item != null ? GameFormulas.ComputeItemUnitSellPrice(item) : tpl.BuyPrice;
        long room = GameFormulas.AvailableItemSpace(s.Inventory, tpl);
        long affordable = price > 0 ? s.Gold / price : 99;
        int limit = item == null ? (int)Math.Min(99, Math.Min(room, affordable)) : item.Locked ? 0 : item.Quantity;
        if (limit == 0)
        {
            stock.Text = $"行囊持有   {held:N0}";
            box.AddChild(Text(!buying ? "已锁定，请先在行囊解锁。" : room == 0 ? "行囊已满，请先腾出空间。" : $"碎银不足，还差 {price - s.Gold:N0} 两。", 15, Rust));
            return;
        }

        state.Quantity = Math.Clamp(state.Quantity, 1, limit);
        var quantityRow = Row(5);
        quantityRow.Visible = limit > 1;
        box.AddChild(quantityRow);
        var count = new LineEdit
        {
            Text = state.Quantity.ToString(), Alignment = HorizontalAlignment.Center, MaxLength = 4,
            SelectAllOnFocus = true, CustomMinimumSize = new Vector2(60, 34), SizeFlagsHorizontal = SizeFlags.ExpandFill,
            TooltipText = $"输入数量（1 至 {limit}）"
        };
        count.AddThemeFontSizeOverride("font_size", 16);
        var minus = Button("−", width: 35);
        var plus = Button("+", width: 35);
        quantityRow.AddChild(minus);
        quantityRow.AddChild(count);
        quantityRow.AddChild(plus);
        var ledger = Row();
        box.AddChild(ledger);
        var total = Text("", 16, Rust, true);
        total.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        ledger.AddChild(total);
        var after = Text("", 14, Muted);
        ledger.AddChild(after);
        var submit = Button("", height: 43);
        WuxiaTheme.StylePrimaryButton(submit, buying ? Jade : WuxiaTheme.Bamboo);
        submit.AddThemeFontSizeOverride("font_size", 17);
        box.AddChild(submit);
        void SetCount(int amount)
        {
            count.Text = amount.ToString();
            UpdateAmount(count.Text);
        }
        void UpdateAmount(string input)
        {
            submit.Disabled = !int.TryParse(input, out var amount) || amount < 1 || amount > limit;
            minus.Disabled = amount <= 1;
            plus.Disabled = amount >= limit;
            if (submit.Disabled)
            {
                total.Text = $"请输入 1 至 {limit} 的整数";
                after.Text = "";
                stock.Text = $"行囊持有   {held:N0}";
                submit.Text = "数量无效";
                return;
            }
            state.Quantity = amount;
            var value = state.Quantity * price;
            stock.Text = $"行囊持有   {held:N0}   →   {held + (buying ? state.Quantity : -state.Quantity):N0}";
            total.Text = $"{(buying ? "合计" : "可得")}  {value:N0} 两";
            after.Text = $"余银   {s.Gold + (buying ? -value : value):N0} 两";
            submit.Text = $"{(buying ? "买入" : "卖出")}   × {state.Quantity}";
        }
        foreach (var n in new[] { 1, 5, 10, 30 })
        {
            var preset = Button(n.ToString(), width: 35);
            preset.Disabled = n > limit;
            quantityRow.AddChild(preset);
            preset.Pressed += () => SetCount(n);
        }
        var max = Button("最多");
        quantityRow.AddChild(max);

        minus.Pressed += () => SetCount(Math.Max(1, state.Quantity - 1));
        plus.Pressed += () => SetCount(Math.Min(limit, state.Quantity + 1));
        max.Pressed += () => SetCount(limit);
        count.TextChanged += UpdateAmount;
        count.TextSubmitted += _ => count.ReleaseFocus();
        UpdateAmount(count.Text);
        submit.Pressed += () =>
        {
            if (submit.Disabled) return;
            var quantity = state.Quantity;
            if (item == null)
                _session.Send(PacketType.BuyNpcItem, new BuyNpcItemPacket { NpcId = NpcId, ItemId = tpl.Id, Quantity = quantity });
            else
                Confirm("出售物品", $"{ItemPresentation.Name(item, s.Faction)} × {quantity}，将获得 {price * quantity:N0} 两碎银。此操作无法撤销。",
                    "确认出售", () => _session.Send(PacketType.SellItem, new SellItemPacket { ItemUid = item.Uid, Quantity = quantity }));
        };
    }
}
