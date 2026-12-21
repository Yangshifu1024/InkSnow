using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;
using static InkSnow.Client.Ui.Modals.ModalUi;

namespace InkSnow.Client.Ui.Modals;

/// <summary>同一名 NPC 的交谈、货架和出售页共用会话，交付后原地更新。</summary>
public sealed partial class NpcModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private readonly Action? _onOpenForge;
    private readonly Action? _onOpenWorldMap;
    private Label? _wallet, _bagSpace;
    internal string NpcId { get; }
    private enum Page { Talk, Buy, Sell }
    private Page _page;
    private NpcDialogueDto? _lastDialogue;
    private int? _lastContent;
    private readonly Dictionary<Page, Button> _tabs = [];
    private readonly HBoxContainer _workspace = Row(18);
    private static GameDataCatalog Data => GameDataCatalog.Shared;
    private bool Trading => _page != Page.Talk;

    public NpcModal(GameClientSession session, Action? onOpenForge = null, Action? onOpenWorldMap = null)
        : base(session.NpcDialogue.Value?.Name ?? "江湖相逢", session.NpcDialogue.Value?.ShopItemIds.Count > 0 ? "商" : "谈",
            session.NpcDialogue.Value?.ShopItemIds.Count > 0 ? new Vector2(960, 634) : new Vector2(828, 472))
    {
        _session = session;
        _onOpenForge = onOpenForge;
        _onOpenWorldMap = onOpenWorldMap;
        NpcId = session.NpcDialogue.Value?.NpcId ?? "";
    }

    public override void _Ready()
    {
        if (_session.NpcDialogue.Value is not { } dlg) return;
        var shop = dlg.ShopItemIds.Count != 0;
        var place = Data.Maps.GetValueOrDefault(_session.CurrentMapId)?.Name.Split('·')[0].Trim();
        TitleLbl.Text = shop ? $"{dlg.Name}  ·  {dlg.Title}" : $"江湖相逢  ·  {place}";
        if (shop)
        {
            _wallet = Text("", 16, Cream, true);
            _bagSpace = Text("", 15, Muted);
            HeaderTools.AddChild(_wallet);
            _page = dlg.Quests.Count == 0 ? Page.Buy : Page.Talk;
            var tabs = Row();
            foreach (var (page, label) in new[] { (Page.Talk, "交谈"), (Page.Buy, "买入"), (Page.Sell, "卖出") })
            {
                var tab = Button(label, () =>
                {
                    if (_page == page) return;
                    _page = page;
                    _lastContent = null;
                    Refresh();
                }, 104, 36);
                tabs.AddChild(tab);
                _tabs.Add(page, tab);
            }
            tabs.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
            tabs.AddChild(_bagSpace);
            Body.AddChild(tabs);
        }
        _workspace.SizeFlagsVertical = SizeFlags.ExpandFill;
        Body.AddChild(_workspace);
        Refresh();
    }

    public override void Refresh()
    {
        if (_session.NpcDialogue.Value is not { } dlg || dlg.NpcId != NpcId || _session.Self.Value is not { } s) return;
        if (_wallet != null) _wallet.Text = $"碎银   {s.Gold:N0} 两";
        if (_bagSpace != null) _bagSpace.Text = $"行囊   {s.Inventory.Count} / {GameConstants.MaxInventorySlots}";
        var content = Trading ? HashCode.Combine(ItemPresentation.Fingerprint(s), s.Gold)
            : HashCode.Combine(s.Faction, s.JobTier, s.CloakDye, s.Level);
        if (ReferenceEquals(dlg, _lastDialogue) && content == _lastContent) return;
        _lastDialogue = dlg;
        _lastContent = content;
        DismissConfirmation();
        foreach (var (page, button) in _tabs) Tab(button, _page == page);
        Clear(_workspace);
        if (Trading) BuildShop(dlg, s);
        else BuildConversation(dlg, s);
    }

    private void BuildConversation(NpcDialogueDto dlg, PlayerSelfSnapshot s)
    {
        var portrait = Portrait(IsoAssetRegistry.Shared.GetNpcTexture(dlg.NpcId), dlg.Name, dlg.Title, true);
        portrait.CustomMinimumSize = new Vector2(236, 0);
        _workspace.AddChild(portrait);
        var right = Column(14);
        right.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _workspace.AddChild(right);
        var speech = Column(10);
        var scroll = Scroll(speech);
        right.AddChild(scroll);
        var greeting = Text($"「{dlg.Greeting}」", 18, wrap: true);
        greeting.AddThemeConstantOverride("line_spacing", 8);
        speech.AddChild(greeting);
        speech.AddChild(Line());
        if (dlg.Quests.Count > 0)
            speech.AddChild(Text("任务往来", 16, Jade, true));
        if (dlg.CanTransfer)
        {
            speech.AddChild(Text("选择阵营意向", 17, Rust, true));
            speech.AddChild(Text("交付试炼后正式分宗，决定同盟与交手对象。", 15, Muted, wrap: true));
            var row = Row();
            foreach (var (id, label) in new[] { ("righteous", "青云正盟 · 顾清川"), ("evil", "赤霄豪盟 · 烈千山") })
            {
                var choose = Button(label, () =>
                {
                    _session.Send(PacketType.RequestTransferFaction, new TransferFactionPacket { Faction = id });
                    CloseModal();
                }, 0, 38);
                choose.SizeFlagsHorizontal = SizeFlags.ExpandFill;
                WuxiaTheme.StylePrimaryButton(choose, id == "righteous" ? Jade : WuxiaTheme.Vermilion);
                row.AddChild(choose);
            }
            speech.AddChild(row);
        }
        foreach (var quest in dlg.Quests.OrderBy(q => q.Status == QuestStatus.Ready ? 0 : q.Status == QuestStatus.Available ? 1 : 2))
            if (Data.Quests.TryGetValue(quest.QuestId, out var def)) AddQuest(speech, def, quest, s);

        if (dlg.Services.Contains("transfer") && s.JobTier == 0 && !dlg.CanTransfer)
            speech.AddChild(Text("一转需达到 10 级，向沈青崖接取试炼并选择阵营。", 14, Muted, wrap: true));
        if (dlg.Services.Contains("dye"))
        {
            speech.AddChild(Text("锦绣染坊  ·  披风配色", 17, Jade, true));
            var grid = new GridContainer { Columns = 3 };
            foreach (var (key, dye) in Data.CloakDyes)
            {
                var button = Button(dye.Label, () => _session.Send(PacketType.SetCloakDye, new StringIdPacket { Id = key }), 140);
                Tab(button, key == s.CloakDye);
                button.AddChild(new ColorRect
                {
                    Color = Color.FromHtml(dye.Hex), MouseFilter = MouseFilterEnum.Ignore,
                    Position = new Vector2(8, 9), Size = new Vector2(14, 14)
                });
                grid.AddChild(button);
            }
            speech.AddChild(grid);
        }

        var services = Row();
        void Service(string label, Action open)
        {
            var button = Button(label, open, 154, 40);
            WuxiaTheme.StylePrimaryButton(button, Jade);
            services.AddChild(button);
        }
        if (dlg.Services.Contains("heal"))
            Service("免费喝茶回满", () => _session.Send(PacketType.HealAtNpc, new StringIdPacket { Id = NpcId }));
        if (dlg.Services.Contains("forge") && _onOpenForge != null)
            Service("打开百炼台", () => { CloseModal(); _onOpenForge(); });
        if (dlg.Services.Contains("teleport") && _onOpenWorldMap != null)
            Service("驿站传送舆图", () => { CloseModal(); _onOpenWorldMap(); });
        if (_tabs.Count > 0) Service("看看货品", () => { _page = Page.Buy; _lastContent = null; Refresh(); });
        services.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        services.AddChild(Button("告辞", CloseModal, 94, 40));
        right.AddChild(services);
    }

    private void AddQuest(VBoxContainer parent, QuestDef def, QuestProgressDto quest, PlayerSelfSnapshot s)
    {
        var card = Panel(Leaf, Rule, 15, 13);
        var content = Column(8);
        card.AddChild(content);
        var heading = Row();
        var ready = quest.Status == QuestStatus.Ready;
        var available = quest.Status == QuestStatus.Available;
        var title = Text(def.Title, 18, Pine, true, true);
        title.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        heading.AddChild(title);
        if (available || ready)
        {
            var button = Button(ready ? "交付领奖" : "接取任务", () =>
            {
                _session.Send(ready ? PacketType.CompleteQuest : PacketType.AcceptQuest, new StringIdPacket { Id = def.Id });
                _session.Send(PacketType.InteractNpc, new StringIdPacket { Id = NpcId });
            }, 112, 36);
            button.SetMeta("quest_id", def.Id);
            button.TooltipText = def.Code;
            if (ready) WuxiaTheme.StyleGoldButton(button);
            else WuxiaTheme.StylePrimaryButton(button, Jade);
            heading.AddChild(button);
        }
        else heading.AddChild(Text("进行中", 14, Rust));
        content.AddChild(heading);
        content.AddChild(Text(def.Description, 15, wrap: true));
        if (!available && !ready)
        {
            for (var i = 0; i < def.Objectives.Count; i++)
            {
                var target = def.Objectives[i];
                var n = quest.Progress.GetValueOrDefault(i.ToString());
                content.AddChild(Text($"{target.Label}   {n}/{target.Required}", 14, n >= target.Required ? Jade : Muted, wrap: true));
            }
        }
        content.AddChild(ItemPresentation.Rewards(def, s));
        parent.AddChild(card);
    }
}
