using Godot;
using InkSnow.Client.Net;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class PartyModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private VBoxContainer _content = null!;
    private LineEdit _inviteEdit = null!;

    public PartyModal(GameClientSession session) : base("江湖小队", "队", new Vector2(560, 400)) => _session = session;

    public override void _Ready()
    {
        var top = new HBoxContainer();
        _inviteEdit = new LineEdit { PlaceholderText = "输入在线侠客名号邀请入队", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        var invBtn = new Button { Text = "邀请" };
        WuxiaTheme.StylePrimaryButton(invBtn);
        invBtn.Pressed += () => { if (_inviteEdit.Text.Trim().Length > 0) _session.Send(PacketType.PartyInvite, new StringIdPacket { Id = _inviteEdit.Text.Trim() }); _inviteEdit.Text = ""; };
        var createBtn = new Button { Text = "创建队伍" };
        createBtn.Pressed += () => _session.SendEmpty(PacketType.PartyCreate);
        top.AddChild(_inviteEdit);
        top.AddChild(invBtn);
        top.AddChild(createBtn);
        Body.AddChild(top);

        _content = new VBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _content.AddThemeConstantOverride("separation", 6);
        Body.AddChild(_content);
        Refresh();
    }

    public override void Refresh()
    {
        foreach (var c in _content.GetChildren()) c.QueueFree();
        var s = _session.Self.Value;
        var p = s?.Party;
        if (p is null)
        {
            _content.AddChild(new Label { Text = "当前未加入队伍。组队同图 80m 内享受经验共享加成（最多 +50%）。" });
            return;
        }
        foreach (var m in p.Members)
        {
            var row = new HBoxContainer();
            row.AddChild(new Label { Text = $"{(m.IsLeader ? "[队长] " : "")}{m.Name}  Lv.{m.Level}  HP {m.Hp}/{m.MaxHp}", SizeFlagsHorizontal = SizeFlags.ExpandFill });
            if (p.LeaderId == s!.Id && m.CharacterId != s.Id)
            {
                var kick = new Button { Text = "移出" };
                kick.Pressed += () => _session.Send(PacketType.PartyKick, new StringIdPacket { Id = m.CharacterId });
                var tr = new Button { Text = "转队长" };
                tr.Pressed += () => _session.Send(PacketType.PartyTransferLeader, new StringIdPacket { Id = m.CharacterId });
                row.AddChild(tr);
                row.AddChild(kick);
            }
            _content.AddChild(row);
        }
        var leave = new Button { Text = "离开队伍" };
        WuxiaTheme.StyleDangerButton(leave);
        leave.Pressed += () => _session.SendEmpty(PacketType.PartyLeave);
        _content.AddChild(leave);
    }
}

public sealed partial class SocialModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private int _tab;
    private VBoxContainer _list = null!;
    private LineEdit _inputEdit = null!;
    private readonly Button[] _tabBtns = new Button[3];

    private static string RankToCn(GuildRank r) => r switch
    {
        GuildRank.Leader => "帮主",
        GuildRank.Vice => "副帮主",
        _ => "帮众",
    };

    public SocialModal(GameClientSession session) : base("江湖社交 · 帮派总舵", "盟", new Vector2(680, 480)) => _session = session;

    public override void _Ready()
    {
        var tabs = new HBoxContainer();
        tabs.AddThemeConstantOverride("separation", 6);
        foreach (var (i, l) in new[] { (0, "好友"), (1, "黑名单"), (2, "帮派") })
        {
            var b = new Button { Text = l, SizeFlagsHorizontal = SizeFlags.ExpandFill };
            b.Pressed += () => { _tab = i; _session.SendEmpty(i == 2 ? PacketType.RequestGuildList : PacketType.RequestSocialState); Refresh(); };
            _tabBtns[i] = b;
            tabs.AddChild(b);
        }
        Body.AddChild(tabs);

        var row = new HBoxContainer();
        _inputEdit = new LineEdit { PlaceholderText = "输入侠客名 / 帮派名", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        var actBtn = new Button { Text = "添加/创建" };
        WuxiaTheme.StylePrimaryButton(actBtn);
        actBtn.Pressed += () =>
        {
            var val = _inputEdit.Text.Trim();
            if (string.IsNullOrEmpty(val)) return;
            if (_tab == 0) _session.Send(PacketType.FriendAdd, new StringIdPacket { Id = val });
            else if (_tab == 1) _session.Send(PacketType.BlacklistAdd, new StringIdPacket { Id = val });
            else _session.Send(PacketType.GuildCreate, new GuildCreatePacket { Name = val });
            _inputEdit.Text = "";
        };
        row.AddChild(_inputEdit);
        row.AddChild(actBtn);
        Body.AddChild(row);

        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _list.AddThemeConstantOverride("separation", 6);
        scroll.AddChild(_list);
        Body.AddChild(scroll);

        _session.SendEmpty(PacketType.RequestSocialState);
        _session.SendEmpty(PacketType.RequestGuildList);
        Refresh();
    }

    public override void Refresh()
    {
        for (int i = 0; i < _tabBtns.Length; i++)
        {
            if (i == _tab) WuxiaTheme.StylePrimaryButton(_tabBtns[i]);
            else { _tabBtns[i].RemoveThemeStyleboxOverride("normal"); _tabBtns[i].RemoveThemeColorOverride("font_color"); }
        }
        foreach (var c in _list.GetChildren()) c.QueueFree();
        if (_tab == 0)
        {
            var friends = _session.SocialState.Value?.Friends ?? [];
            if (friends.Count == 0)
                _list.AddChild(new Label { Text = "江湖路远，暂未结交挚友。可在上方输入侠客名号添加。", HorizontalAlignment = HorizontalAlignment.Center });
            foreach (var f in friends)
            {
                var r = new HBoxContainer();
                r.AddThemeConstantOverride("separation", 4);
                r.AddChild(new Label { Text = $"{f.Name}  Lv.{f.Level}  {(f.Online ? "[在线]" : "[离线]")}", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                if (f.Online)
                {
                    var inv = new Button { Text = "组队" };
                    inv.AddThemeFontSizeOverride("font_size", 11);
                    WuxiaTheme.StylePrimaryButton(inv);
                    inv.Pressed += () => _session.Send(PacketType.PartyInvite, new StringIdPacket { Id = f.CharacterId });
                    r.AddChild(inv);
                }
                var del = new Button { Text = "移除" };
                del.AddThemeFontSizeOverride("font_size", 11);
                del.Pressed += () => _session.Send(PacketType.FriendRemove, new StringIdPacket { Id = f.CharacterId });
                r.AddChild(del);
                _list.AddChild(r);
            }
        }
        else if (_tab == 1)
        {
            var blacks = _session.SocialState.Value?.Blacklist ?? [];
            if (blacks.Count == 0)
                _list.AddChild(new Label { Text = "当前黑名单为空，江湖一片清朗。", HorizontalAlignment = HorizontalAlignment.Center });
            foreach (var b in blacks)
            {
                var r = new HBoxContainer();
                r.AddChild(new Label { Text = b.Name, SizeFlagsHorizontal = SizeFlags.ExpandFill });
                var del = new Button { Text = "解除" };
                del.Pressed += () => _session.Send(PacketType.BlacklistRemove, new StringIdPacket { Id = b.CharacterId });
                r.AddChild(del);
                _list.AddChild(r);
            }
        }
        else
        {
            var g = _session.GuildInfo.Value;
            if (g is not null)
            {
                var myId = _session.Self.Value?.Id;
                bool isLeader = g.Members.Any(m => m.CharacterId == myId && m.Rank == GuildRank.Leader);
                _list.AddChild(WuxiaTheme.MakeTitleLabel($"{g.Name}  总贡献: {g.TotalContribution}  成员: {g.Members.Count}/{GameConstants.GuildMaxMembers}", 16));
                _list.AddChild(new Label { Text = $"公告：{g.Notice}", AutowrapMode = TextServer.AutowrapMode.Word });
                if (isLeader)
                {
                    var nRow = new HBoxContainer();
                    nRow.AddThemeConstantOverride("separation", 6);
                    var nEdit = new LineEdit { Text = g.Notice, PlaceholderText = "编辑帮派公告...", SizeFlagsHorizontal = SizeFlags.ExpandFill };
                    var nBtn = new Button { Text = "更新公告" };
                    WuxiaTheme.StylePrimaryButton(nBtn);
                    nBtn.Pressed += () => _session.Send(PacketType.GuildUpdateNotice, new StringIdPacket { Id = nEdit.Text.Trim() });
                    nRow.AddChild(nEdit);
                    nRow.AddChild(nBtn);
                    _list.AddChild(nRow);
                }
                var actions = new HBoxContainer();
                var checkin = new Button { Text = "每日签到" };
                WuxiaTheme.StyleGoldButton(checkin);
                checkin.Pressed += () => _session.SendEmpty(PacketType.GuildCheckin);
                var leave = new Button { Text = "退出帮派" };
                WuxiaTheme.StyleDangerButton(leave);
                leave.Pressed += () => _session.SendEmpty(PacketType.GuildLeave);
                actions.AddChild(checkin);
                actions.AddChild(leave);
                _list.AddChild(actions);
                foreach (var m in g.Members)
                {
                    var mr = new HBoxContainer();
                    mr.AddChild(new Label { Text = $"[{RankToCn(m.Rank)}] {m.Name} Lv.{m.Level} 贡献 {m.Contribution} {(m.Online ? "●" : "○")}", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                    if (isLeader && m.CharacterId != myId)
                    {
                        var kick = new Button { Text = "踢出" };
                        kick.AddThemeFontSizeOverride("font_size", 10);
                        WuxiaTheme.StyleDangerButton(kick);
                        kick.Pressed += () => _session.Send(PacketType.GuildKick, new StringIdPacket { Id = m.CharacterId });
                        mr.AddChild(kick);
                    }
                    _list.AddChild(mr);
                }
            }
            else
            {
                _list.AddChild(new Label { Text = $"尚未加入帮派。可在上方输入帮派名花费 {GameConstants.GuildCreateGoldCost} 碎银创建，或加入下方帮派：" });
                if (_session.GuildList.Value.Count == 0)
                    _list.AddChild(new Label { Text = "（暂无可加入帮派，不如开山立派！）", HorizontalAlignment = HorizontalAlignment.Center });
                foreach (var gs in _session.GuildList.Value)
                {
                    var r = new HBoxContainer();
                    r.AddChild(new Label { Text = $"{gs.Name}（帮主：{gs.LeaderName} · {gs.MemberCount}人）", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                    var jb = new Button { Text = "加入" };
                    jb.Pressed += () => _session.Send(PacketType.GuildJoin, new StringIdPacket { Id = gs.Id });
                    r.AddChild(jb);
                    _list.AddChild(r);
                }
            }
        }
    }
}

public sealed partial class EndgameModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private int _tab;
    private string _lbCat = "level";
    private VBoxContainer _list = null!;
    private readonly Button[] _tabBtns = new Button[3];

    public EndgameModal(GameClientSession session) : base("江湖风云榜 · 称号 · 驿邮", "榜", new Vector2(720, 500)) => _session = session;

    public override void _Ready()
    {
        var tabs = new HBoxContainer();
        tabs.AddThemeConstantOverride("separation", 6);
        foreach (var (i, l) in new[] { (0, "排行榜"), (1, "江湖称号"), (2, "驿邮信箱") })
        {
            var b = new Button { Text = l, SizeFlagsHorizontal = SizeFlags.ExpandFill };
            b.Pressed += () => { _tab = i; RequestData(); Refresh(); };
            _tabBtns[i] = b;
            tabs.AddChild(b);
        }
        Body.AddChild(tabs);

        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _list.AddThemeConstantOverride("separation", 6);
        scroll.AddChild(_list);
        Body.AddChild(scroll);

        RequestData();
        Refresh();
    }

    private void RequestData()
    {
        if (_tab == 0) _session.Send(PacketType.RequestLeaderboard, new StringIdPacket { Id = _lbCat });
        else if (_tab == 1) _session.SendEmpty(PacketType.RequestTitles);
        else _session.SendEmpty(PacketType.RequestMailList);
    }

    public override void Refresh()
    {
        for (int i = 0; i < _tabBtns.Length; i++)
        {
            if (i == _tab) WuxiaTheme.StylePrimaryButton(_tabBtns[i]);
            else { _tabBtns[i].RemoveThemeStyleboxOverride("normal"); _tabBtns[i].RemoveThemeColorOverride("font_color"); }
        }
        foreach (var c in _list.GetChildren()) c.QueueFree();
        if (_tab == 0)
        {
            var catBar = new HBoxContainer();
            catBar.AddThemeConstantOverride("separation", 6);
            foreach (var (k, l) in new[] { ("level", "等级榜"), ("enhance", "神兵榜"), ("faction", "盟主榜") })
            {
                var b = new Button { Text = l };
                if (k == _lbCat) WuxiaTheme.StyleGoldButton(b);
                b.Pressed += () => { _lbCat = k; RequestData(); };
                catBar.AddChild(b);
            }
            _list.AddChild(catBar);
            var entries = _session.Leaderboard.Value?.Entries ?? [];
            if (entries.Count == 0)
                _list.AddChild(new Label { Text = "风云榜暂虚位以待，静候少侠登顶。", HorizontalAlignment = HorizontalAlignment.Center });
            foreach (var e in entries)
                _list.AddChild(new Label { Text = $"#{e.Rank}  {e.Name}  ({GameDataCatalog.Shared.SectLabels.GetValueOrDefault(e.Sect, e.Sect)})  —  {e.Detail}" });
        }
        else if (_tab == 1)
        {
            var tData = _session.Titles.Value;
            var unlocked = tData?.UnlockedIds ?? [];
            foreach (var def in GameDataCatalog.Shared.TitleCatalog)
            {
                bool has = unlocked.Contains(def.Id);
                var r = new HBoxContainer();
                r.AddChild(new Label { Text = $"{def.Title} — {def.Requirement} {(has ? "[已解锁]" : "")}", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                if (has)
                {
                    var b = new Button { Text = tData?.ActiveTitle == def.Id ? "卸下" : "佩戴" };
                    if (tData?.ActiveTitle == def.Id) WuxiaTheme.StylePrimaryButton(b);
                    b.Pressed += () => _session.Send(PacketType.EquipTitle, new StringIdPacket { Id = tData?.ActiveTitle == def.Id ? "" : def.Id });
                    r.AddChild(b);
                }
                _list.AddChild(r);
            }
        }
        else
        {
            var mails = _session.Mails.Value;
            var unclaimed = mails.Where(m => !m.Claimed).ToList();
            if (unclaimed.Count > 0)
            {
                var claimAll = new Button { Text = $"一键领取全部未领驿邮（{unclaimed.Count} 封）" };
                WuxiaTheme.StyleGoldButton(claimAll);
                claimAll.Pressed += () =>
                {
                    foreach (var m in unclaimed)
                        _session.Send(PacketType.ClaimMail, new StringIdPacket { Id = m.Id });
                };
                _list.AddChild(claimAll);
            }
            if (mails.Count == 0)
                _list.AddChild(new Label { Text = "驿站风平浪静，暂无飞鸽来信。", HorizontalAlignment = HorizontalAlignment.Center });
            foreach (var m in mails)
            {
                var r = new HBoxContainer();
                r.AddChild(new Label { Text = $"[{m.SenderName}] {m.Title} — 碎银 {m.Gold} {(m.Claimed ? "[已领]" : "")}", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                if (!m.Claimed)
                {
                    var cb = new Button { Text = "领取" };
                    WuxiaTheme.StyleGoldButton(cb);
                    cb.Pressed += () => _session.Send(PacketType.ClaimMail, new StringIdPacket { Id = m.Id });
                    r.AddChild(cb);
                }
                var db = new Button { Text = "删" };
                db.Pressed += () => _session.Send(PacketType.DeleteMail, new StringIdPacket { Id = m.Id });
                r.AddChild(db);
                _list.AddChild(r);
            }
        }
    }
}

public sealed partial class StallModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private int _tab;
    private LineEdit _titleEdit = null!;
    private LineEdit _priceEdit = null!;
    private HBoxContainer _stallInputRow = null!;
    private readonly Button[] _tabBtns = new Button[2];
    private VBoxContainer _list = null!;

    public StallModal(GameClientSession session) : base("青墨集市 · 摆摊交易", "摊", new Vector2(680, 480)) => _session = session;

    public override void _Ready()
    {
        var tabs = new HBoxContainer();
        var t0 = new Button { Text = "我的摊位", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        var t1 = new Button { Text = "逛附近集市", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _tabBtns[0] = t0;
        _tabBtns[1] = t1;
        t0.Pressed += () => { _tab = 0; Refresh(); };
        t1.Pressed += () => { _tab = 1; _session.SendEmpty(PacketType.RequestStallList); Refresh(); };
        tabs.AddChild(t0);
        tabs.AddChild(t1);
        Body.AddChild(tabs);

        _stallInputRow = new HBoxContainer();
        _titleEdit = new LineEdit { PlaceholderText = "摊位招牌（最多16字）", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _priceEdit = new LineEdit { PlaceholderText = "上架单价", CustomMinimumSize = new Vector2(100, 0), Text = "100" };
        _stallInputRow.AddChild(_titleEdit);
        _stallInputRow.AddChild(_priceEdit);
        Body.AddChild(_stallInputRow);

        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _list.AddThemeConstantOverride("separation", 6);
        scroll.AddChild(_list);
        Body.AddChild(scroll);
        Refresh();
    }

    public override void Refresh()
    {
        var s = _session.Self.Value;
        if (s is null) return;
        for (int i = 0; i < _tabBtns.Length; i++)
        {
            if (i == _tab) WuxiaTheme.StylePrimaryButton(_tabBtns[i]);
            else { _tabBtns[i].RemoveThemeStyleboxOverride("normal"); _tabBtns[i].RemoveThemeColorOverride("font_color"); }
        }
        _stallInputRow.Visible = _tab == 0;
        foreach (var c in _list.GetChildren()) c.QueueFree();
        if (_tab == 0)
        {
            if (s.Stall is null)
            {
                var openBtn = new Button { Text = "在当前安全区开摊" };
                WuxiaTheme.StyleGoldButton(openBtn);
                openBtn.Pressed += () => _session.Send(PacketType.OpenStall, new StallOpenPacket { Title = _titleEdit.Text });
                _list.AddChild(openBtn);
            }
            else
            {
                var closeBtn = new Button { Text = $"收摊（{s.Stall.Title}）" };
                WuxiaTheme.StyleDangerButton(closeBtn);
                closeBtn.Pressed += () => _session.SendEmpty(PacketType.CloseStall);
                _list.AddChild(closeBtn);
                _list.AddChild(new Label { Text = "已上架商品：" });
                foreach (var sl in s.Stall.Slots)
                {
                    var r = new HBoxContainer();
                    r.AddChild(new Label { Text = $"{GameDataCatalog.Shared.GetItemDisplayName(sl.Item.ItemId, s.Faction)} ×{sl.Item.Quantity} — {sl.Price} 碎银", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                    var rm = new Button { Text = "下架" };
                    rm.Pressed += () => _session.Send(PacketType.StallRemoveSlot, new StringIdPacket { Id = sl.SlotIndex.ToString() });
                    r.AddChild(rm);
                    _list.AddChild(r);
                }
                _list.AddChild(new Label { Text = "点击背包物品上架：" });
                foreach (var it in s.Inventory.Where(x => !x.Locked))
                {
                    var b = new Button { Text = $"上架：{GameDataCatalog.Shared.GetItemDisplayName(it.ItemId, s.Faction)} ×{it.Quantity}" };
                    b.Pressed += () =>
                    {
                        if (long.TryParse(_priceEdit.Text, out var price))
                            _session.Send(PacketType.StallAddSlot, new StallAddSlotPacket { ItemUid = it.Uid, Price = price });
                    };
                    _list.AddChild(b);
                }
            }
        }
        else
        {
            if (_session.StallList.Value.Count == 0)
                _list.AddChild(new Label { Text = "附近集市暂时冷清，尚未有侠客开摊。", HorizontalAlignment = HorizontalAlignment.Center });
            foreach (var st in _session.StallList.Value)
            {
                var r = new HBoxContainer();
                r.AddChild(new Label { Text = $"{st.Title}（摊主：{st.OwnerName} · {st.ItemCount}件）", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                var vb = new Button { Text = "查看" };
                vb.Pressed += () => _session.Send(PacketType.InspectStall, new StringIdPacket { Id = st.OwnerCharacterId });
                r.AddChild(vb);
                _list.AddChild(r);
            }
            if (_session.InspectedStall.Value is { } insp)
            {
                _list.AddChild(new HSeparator());
                _list.AddChild(WuxiaTheme.MakeTitleLabel($"正在逛：{insp.Title}", 15));
                foreach (var sl in insp.Slots)
                {
                    var r = new HBoxContainer();
                    r.AddChild(new Label { Text = $"{GameDataCatalog.Shared.GetItemDisplayName(sl.Item.ItemId, s.Faction)} ×{sl.Item.Quantity} — {sl.Price} 碎银", SizeFlagsHorizontal = SizeFlags.ExpandFill });
                    var buy = new Button { Text = "购买" };
                    WuxiaTheme.StyleGoldButton(buy);
                    buy.Pressed += () => _session.Send(PacketType.BuyStallSlot, new StallBuySlotPacket { SellerCharId = insp.OwnerCharacterId, SlotIndex = sl.SlotIndex });
                    r.AddChild(buy);
                    _list.AddChild(r);
                }
            }
        }
    }
}
