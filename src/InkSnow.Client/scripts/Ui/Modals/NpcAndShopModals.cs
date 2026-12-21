using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

/// <summary>
/// NPC 交互总弹窗（整合 NpcModal + NpcShopPanel + 披风染坊 + 一转分宗与二~五转突破）。
/// </summary>
public sealed partial class NpcModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private VBoxContainer _content = null!;

    private static string StatusToCn(QuestStatus st) => st switch
    {
        QuestStatus.Available => "可接取",
        QuestStatus.Active => "进行中",
        QuestStatus.Ready => "可交付",
        QuestStatus.Completed => "已完结",
        _ => "进行中",
    };

    public NpcModal(GameClientSession session) : base("江湖人物交谈", "谈", new Vector2(680, 480)) => _session = session;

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

        // Quests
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

        // Transfer / Faction
        if (dlg.CanTransfer)
        {
            _content.AddChild(WuxiaTheme.MakeTitleLabel($"转职突破（目标 {dlg.TransferTargetTier} 转）", 15));
            var trRow = new HBoxContainer();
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

        // Shop
        if (dlg.ShopItemIds.Count > 0)
        {
            _content.AddChild(WuxiaTheme.MakeTitleLabel($"掌柜货栈（你的碎银：{s.Gold}）", 15));
            foreach (var itemId in dlg.ShopItemIds)
            {
                if (!GameDataCatalog.Shared.Items.TryGetValue(itemId, out var tpl)) continue;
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
                row.AddChild(new Label { Text = $"{GameDataCatalog.Shared.GetItemDisplayName(itemId, s.Faction)} — {tpl.BuyPrice} 碎银", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                foreach (var qty in new[] { 1, 5, 10 })
                {
                    int capQty = qty;
                    var buyBtn = new Button { Text = $"买{qty}", Disabled = s.Gold < tpl.BuyPrice * qty };
                    buyBtn.Pressed += () => _session.Send(PacketType.BuyNpcItem, new BuyNpcItemPacket { NpcId = dlg.NpcId, ItemId = itemId, Quantity = capQty });
                    row.AddChild(buyBtn);
                }
                _content.AddChild(row);
            }
        }

        // Dye workshop
        if (dlg.Services.Contains("dye"))
        {
            _content.AddChild(WuxiaTheme.MakeTitleLabel("锦绣染坊 · 披风配色", 15));
            var dyeGrid = new GridContainer { Columns = 3 };
            dyeGrid.AddThemeConstantOverride("h_separation", 6);
            dyeGrid.AddThemeConstantOverride("v_separation", 6);
            foreach (var kv in GameDataCatalog.Shared.CloakDyes)
            {
                bool active = kv.Key == s.CloakDye;
                var b = new Button { Text = active ? $"      {kv.Value.Label} ✓" : $"      {kv.Value.Label}", CustomMinimumSize = new Vector2(120, 32), Alignment = HorizontalAlignment.Left };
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
}
