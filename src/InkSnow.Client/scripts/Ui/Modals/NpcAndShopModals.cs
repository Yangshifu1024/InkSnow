using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

/// <summary>
/// NPC 交互总弹窗（整合城镇快捷服务 + 买/卖双页签商店 + 披风染坊 + 一转分宗与二~五转突破）。
/// </summary>
public sealed partial class NpcModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private readonly Action? _onOpenForge;
    private readonly Action? _onOpenWorldMap;
    private VBoxContainer _content = null!;
    private string _shopTab = "buy";
    private string _buyFilter = "all";
    private bool _buyMySectOnly;
    private string? _confirmSellUid;

    private static string StatusToCn(QuestStatus st) => st switch
    {
        QuestStatus.Available => "可接取",
        QuestStatus.Active => "进行中",
        QuestStatus.Ready => "可交付",
        QuestStatus.Completed => "已完结",
        _ => "进行中",
    };

    public NpcModal(GameClientSession session, Action? onOpenForge = null, Action? onOpenWorldMap = null)
        : base("江湖人物交谈", "谈", new Vector2(720, 520))
    {
        _session = session;
        _onOpenForge = onOpenForge;
        _onOpenWorldMap = onOpenWorldMap;
    }

    public override void _Ready()
    {
        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _content = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _content.AddThemeConstantOverride("separation", 8);
        scroll.AddChild(_content);
        Body.AddChild(scroll);
        Refresh();
    }

    public override void Refresh()
    {
        var dlg = _session.NpcDialogue.Value;
        var s = _session.Self.Value;
        if (dlg is null || s is null) return;
        TitleLbl.Text = $"{dlg.Name} · {dlg.Title}";
        foreach (var c in _content.GetChildren()) c.QueueFree();

        _content.AddChild(new Label { Text = $"「{dlg.Greeting}」", AutowrapMode = TextServer.AutowrapMode.Word });

        // 快捷城镇服务（免费喝茶回满 / 百炼台 / 驿站传送）
        var hasHeal = dlg.Services.Contains("heal");
        var hasForge = dlg.Services.Contains("forge") && _onOpenForge is not null;
        var hasTeleport = dlg.Services.Contains("teleport") && _onOpenWorldMap is not null;
        if (hasHeal || hasForge || hasTeleport)
        {
            var svcRow = new HBoxContainer();
            svcRow.AddThemeConstantOverride("separation", 8);
            if (hasHeal)
            {
                var healBtn = new Button { Text = "免费喝茶回满" };
                WuxiaTheme.StylePrimaryButton(healBtn, WuxiaTheme.Celadon);
                healBtn.Pressed += () => _session.Send(PacketType.HealAtNpc, new StringIdPacket { Id = dlg.NpcId });
                svcRow.AddChild(healBtn);
            }
            if (hasForge)
            {
                var forgeBtn = new Button { Text = "打开百炼台" };
                WuxiaTheme.StyleGoldButton(forgeBtn);
                forgeBtn.Pressed += () => { CloseModal(); _onOpenForge!(); };
                svcRow.AddChild(forgeBtn);
            }
            if (hasTeleport)
            {
                var tpBtn = new Button { Text = "驿站传送舆图" };
                WuxiaTheme.StylePrimaryButton(tpBtn, WuxiaTheme.Azure);
                tpBtn.Pressed += () => { CloseModal(); _onOpenWorldMap!(); };
                svcRow.AddChild(tpBtn);
            }
            _content.AddChild(svcRow);
        }

        // 任务往来
        if (dlg.Quests.Count > 0)
        {
            _content.AddChild(WuxiaTheme.MakeTitleLabel("任务往来", 15));
            foreach (var qp in dlg.Quests)
            {
                if (!GameDataCatalog.Shared.Quests.TryGetValue(qp.QuestId, out var qd)) continue;
                var row = new HBoxContainer();
                row.AddChild(new Label { Text = $"[{qd.Code}] {qd.Title} [{StatusToCn(qp.Status)}]", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                if (qp.Status == QuestStatus.Available)
                {
                    var acc = new Button { Text = "接取任务" };
                    WuxiaTheme.StylePrimaryButton(acc);
                    acc.Pressed += () => { _session.Send(PacketType.AcceptQuest, new StringIdPacket { Id = qp.QuestId }); _session.Send(PacketType.InteractNpc, new StringIdPacket { Id = dlg.NpcId }); };
                    row.AddChild(acc);
                }
                else if (qp.Status == QuestStatus.Ready)
                {
                    var comp = new Button { Text = "交付领奖" };
                    WuxiaTheme.StyleGoldButton(comp);
                    comp.Pressed += () => { _session.Send(PacketType.CompleteQuest, new StringIdPacket { Id = qp.QuestId }); _session.Send(PacketType.InteractNpc, new StringIdPacket { Id = dlg.NpcId }); };
                    row.AddChild(comp);
                }
                _content.AddChild(row);
            }
        }

        // 转职与分宗
        if (dlg.CanTransfer)
        {
            _content.AddChild(WuxiaTheme.MakeTitleLabel($"转职突破（目标 {dlg.TransferTargetTier} 转）", 15));
            var trRow = new HBoxContainer();
            trRow.AddThemeConstantOverride("separation", 8);
            if (dlg.TransferTargetTier == 1)
            {
                var rBtn = new Button { Text = "加入青云正盟（一转）" };
                WuxiaTheme.StylePrimaryButton(rBtn, WuxiaTheme.Azure);
                rBtn.Pressed += () => { _session.Send(PacketType.RequestTransferFaction, new TransferFactionPacket { Faction = "righteous" }); CloseModal(); };
                var eBtn = new Button { Text = "加入赤霄豪盟（一转）" };
                WuxiaTheme.StyleDangerButton(eBtn);
                eBtn.Pressed += () => { _session.Send(PacketType.RequestTransferFaction, new TransferFactionPacket { Faction = "evil" }); CloseModal(); };
                trRow.AddChild(rBtn);
                trRow.AddChild(eBtn);
            }
            else
            {
                var tBtn = new Button { Text = $"突破至 {dlg.TransferTargetTier} 转" };
                WuxiaTheme.StyleGoldButton(tBtn);
                tBtn.Pressed += () => { _session.Send(PacketType.RequestTransferFaction, new TransferFactionPacket { Faction = s.Faction }); CloseModal(); };
                trRow.AddChild(tBtn);
            }
            _content.AddChild(trRow);
        }

        // 商店（买/卖双页签）
        if (dlg.ShopItemIds.Count > 0)
        {
            _content.AddChild(WuxiaTheme.MakeTitleLabel($"掌柜货栈（碎银：{s.Gold:N0} 两）", 15));
            var tabRow = new HBoxContainer();
            tabRow.AddThemeConstantOverride("separation", 6);
            var buyTabBtn = new Button { Text = "购买货栈" };
            var sellTabBtn = new Button { Text = "出售行囊" };
            if (_shopTab == "buy") WuxiaTheme.StylePrimaryButton(buyTabBtn);
            else WuxiaTheme.StylePrimaryButton(sellTabBtn);
            buyTabBtn.Pressed += () => { _shopTab = "buy"; _confirmSellUid = null; Refresh(); };
            sellTabBtn.Pressed += () => { _shopTab = "sell"; _confirmSellUid = null; Refresh(); };
            tabRow.AddChild(buyTabBtn);
            tabRow.AddChild(sellTabBtn);
            tabRow.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
            var sellJunkBtn = new Button { Text = "一键卖白装" };
            WuxiaTheme.StyleGoldButton(sellJunkBtn);
            sellJunkBtn.Pressed += () => _session.SendEmpty(PacketType.BatchSellJunk);
            tabRow.AddChild(sellJunkBtn);
            _content.AddChild(tabRow);

            if (_shopTab == "buy") BuildBuyTab(dlg, s);
            else BuildSellTab(s);
        }

        // 锦绣染坊
        if (dlg.Services.Contains("dye"))
        {
            _content.AddChild(WuxiaTheme.MakeTitleLabel("锦绣染坊 · 披风配色", 15));
            var dyeGrid = new GridContainer { Columns = 3 };
            dyeGrid.AddThemeConstantOverride("h_separation", 6);
            dyeGrid.AddThemeConstantOverride("v_separation", 6);
            foreach (var kv in GameDataCatalog.Shared.CloakDyes)
            {
                bool active = kv.Key == s.CloakDye;
                var b = new Button { Text = active ? $"      {kv.Value.Label} ✓" : $"      {kv.Value.Label}", CustomMinimumSize = new Vector2(128, 32), Alignment = HorizontalAlignment.Left };
                if (active) WuxiaTheme.StyleGoldButton(b);
                var swatch = new ColorRect
                {
                    Color = Color.FromHtml(kv.Value.Hex),
                    Position = new Vector2(8, 9),
                    Size = new Vector2(14, 14),
                    MouseFilter = MouseFilterEnum.Ignore,
                };
                b.AddChild(swatch);
                b.Pressed += () => _session.Send(PacketType.SetCloakDye, new StringIdPacket { Id = kv.Key });
                dyeGrid.AddChild(b);
            }
            _content.AddChild(dyeGrid);
        }
    }

    private void BuildBuyTab(NpcDialogueDto dlg, PlayerSelfSnapshot s)
    {
        var filterRow = new HBoxContainer();
        filterRow.AddThemeConstantOverride("separation", 5);
        foreach (var (key, label) in new[] { ("all", "全部"), ("consumable", "丹药"), ("equip", "装备"), ("material", "材料") })
        {
            var b = new Button { Text = label };
            b.AddThemeFontSizeOverride("font_size", 10);
            if (_buyFilter == key) WuxiaTheme.StylePrimaryButton(b);
            b.Pressed += () => { _buyFilter = key; Refresh(); };
            filterRow.AddChild(b);
        }
        var sectCb = new CheckBox { Text = "仅本门派", ButtonPressed = _buyMySectOnly };
        sectCb.AddThemeFontSizeOverride("font_size", 10);
        sectCb.Toggled += on => { _buyMySectOnly = on; Refresh(); };
        filterRow.AddChild(sectCb);
        _content.AddChild(filterRow);

        var cat = GameDataCatalog.Shared;
        int shown = 0;
        foreach (var itemId in dlg.ShopItemIds)
        {
            if (!cat.Items.TryGetValue(itemId, out var tpl)) continue;
            if (_buyFilter == "equip" && !tpl.Category.IsEquipment()) continue;
            if (_buyFilter is "consumable" or "material" && tpl.Category.ToWireName() != _buyFilter) continue;
            if (_buyMySectOnly && tpl.Category.IsEquipment() && ItemComparisonHelper.GetUnusableSectReason(tpl, s.Sect) is not null) continue;

            shown++;
            var row = new HBoxContainer();
            row.AddThemeConstantOverride("separation", 6);
            var icon = new TextureRect
            {
                Texture = IsoAssetRegistry.Shared.GetItemIcon(itemId, tpl.Category.ToWireName()),
                CustomMinimumSize = new Vector2(28, 28),
                ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
                StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
            };
            row.AddChild(icon);
            var owned = 0;
            for (int i = 0; i < s.Inventory.Count; i++)
                if (s.Inventory[i].ItemId == itemId) owned += s.Inventory[i].Quantity;
            var nameLbl = new Label
            {
                Text = $"{cat.GetItemDisplayName(itemId, s.Faction)} — {tpl.BuyPrice} 碎银  (持有 {owned})",
                SizeFlagsHorizontal = SizeFlags.ExpandFill,
            };
            nameLbl.AddThemeFontSizeOverride("font_size", 12);
            row.AddChild(nameLbl);
            foreach (var qty in new[] { 1, 5, 10 })
            {
                int capQty = qty;
                var buyBtn = new Button { Text = $"买{qty}", Disabled = s.Gold < tpl.BuyPrice * qty };
                buyBtn.AddThemeFontSizeOverride("font_size", 11);
                buyBtn.Pressed += () => _session.Send(PacketType.BuyNpcItem, new BuyNpcItemPacket { NpcId = dlg.NpcId, ItemId = itemId, Quantity = capQty });
                row.AddChild(buyBtn);
            }
            _content.AddChild(row);
        }
        if (shown == 0)
            _content.AddChild(new Label { Text = "当前筛选下暂无货品。" });
    }

    private void BuildSellTab(PlayerSelfSnapshot s)
    {
        if (s.Inventory.Count == 0)
        {
            _content.AddChild(new Label { Text = "行囊空空，暂无可出售物品。" });
            return;
        }
        var cat = GameDataCatalog.Shared;
        foreach (var it in s.Inventory)
        {
            var row = new HBoxContainer();
            row.AddThemeConstantOverride("separation", 6);
            var icon = new TextureRect
            {
                Texture = IsoAssetRegistry.Shared.GetItemIcon(it.ItemId, it.SlotType.ToWireName()),
                CustomMinimumSize = new Vector2(28, 28),
                ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
                StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
            };
            row.AddChild(icon);
            var name = cat.GetItemDisplayName(it.ItemId, s.Faction);
            var totalPrice = GameFormulas.ComputeItemUnitSellPrice(it) * it.Quantity;
            var lbl = new Label
            {
                Text = $"{name}{(it.EnhanceLevel > 0 ? $" +{it.EnhanceLevel}" : "")} ×{it.Quantity} — {totalPrice:N0} 碎银",
                SizeFlagsHorizontal = SizeFlags.ExpandFill,
            };
            lbl.AddThemeFontSizeOverride("font_size", 12);
            lbl.AddThemeColorOverride("font_color", WuxiaTheme.RarityColor(it.Rarity.ToWireName()));
            row.AddChild(lbl);

            if (it.Locked)
            {
                var lockLbl = new Label { Text = "已锁定" };
                lockLbl.AddThemeFontSizeOverride("font_size", 11);
                lockLbl.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
                row.AddChild(lockLbl);
            }
            else
            {
                bool highValue = it.Rarity >= ItemRarity.Epic;
                bool confirming = _confirmSellUid == it.Uid;
                var sellBtn = new Button { Text = confirming ? "确认出售" : "出售" };
                sellBtn.AddThemeFontSizeOverride("font_size", 11);
                if (confirming) WuxiaTheme.StyleDangerButton(sellBtn);
                sellBtn.Pressed += () =>
                {
                    if (highValue && !confirming) { _confirmSellUid = it.Uid; Refresh(); return; }
                    _confirmSellUid = null;
                    _session.Send(PacketType.SellItem, new SellItemPacket { ItemUid = it.Uid, Quantity = it.Quantity });
                };
                row.AddChild(sellBtn);
                if (confirming)
                {
                    var cancelBtn = new Button { Text = "取消" };
                    cancelBtn.AddThemeFontSizeOverride("font_size", 11);
                    cancelBtn.Pressed += () => { _confirmSellUid = null; Refresh(); };
                    row.AddChild(cancelBtn);
                }
            }
            _content.AddChild(row);
        }
    }
}
