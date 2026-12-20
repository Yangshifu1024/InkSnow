using Godot;
using InkSnow.Client.Audio;
using InkSnow.Client.Net;
using InkSnow.Client.Ui.Modals;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;
using R3;

namespace InkSnow.Client.Ui;

/// <summary>
/// 1:1 复刻 Web GameHud 完整布局与交互：
/// 左上角色头像与血蓝怒条 + 小队面板 | 中上目标框/飞鸽公告/施法读条 | 右上罗盘小地图(含 FPS 徽标)+任务追踪
/// 左下 4 页签可折叠聊天框 | 底部中央经验条、7 键武功技能栏、红蓝药、轻功/打坐/回城/挂机/PK/GM、11 枚导航按钮
/// </summary>
public sealed partial class GameHud : Control
{
    private readonly GameClientSession _session;
    private readonly WorldScene _world;
    private readonly Action _onLeaveWorld;

    private Label _selfNameLbl = null!, _selfMetaLbl = null!, _selfHpLbl = null!, _selfMpLbl = null!, _selfRageLbl = null!;
    private ColorRect _selfHpFill = null!, _selfMpFill = null!, _selfRageFill = null!, _expFill = null!;
    private TextureRect _selfPortrait = null!;

    private PanelContainer _targetPanel = null!;
    private Label _targetNameLbl = null!, _targetHpLbl = null!;
    private ColorRect _targetHpFill = null!;
    private HBoxContainer _targetActions = null!;

    private MinimapCompassCard _minimap = null!;
    private VBoxContainer _questTracker = null!;
    private VBoxContainer _partyHudList = null!;
    private PanelContainer _partyHudCard = null!;

    private PanelContainer _castPanel = null!;
    private Label _castLbl = null!;
    private ColorRect _castFill = null!;

    private VBoxContainer _toastBox = null!;
    private VBoxContainer _chatLog = null!;
    private LineEdit _chatInput = null!;
    private string _chatTab = "world";
    private readonly List<ChatMessageDto> _chatHistory = [];

    private HBoxContainer _skillBar = null!;
    private Control _modalHost = null!;
    private WuxiaModalBase? _activeModal;
    private PanelContainer _deathOverlay = null!;
    private PanelContainer _inviteBanner = null!;
    private Label _inviteLbl = null!;

    private readonly CompositeDisposable _subs = new();

    public GameHud(GameClientSession session, WorldScene world, Action onLeaveWorld)
    {
        _session = session;
        _world = world;
        _onLeaveWorld = onLeaveWorld;
        SetAnchorsPreset(LayoutPreset.FullRect);
        MouseFilter = MouseFilterEnum.Ignore;
    }

    public override void _Ready()
    {
        BuildTopLeft();
        BuildTopCenter();
        BuildTopRight();
        BuildBottomLeftChat();
        BuildBottomBar();
        BuildOverlays();

        _modalHost = new Control { MouseFilter = MouseFilterEnum.Ignore };
        _modalHost.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(_modalHost);

        _world.OnHudMetrics += (x, z, fps) =>
        {
            var lp = _session.Self.Value is { } self && _world.EntityLayer.Players.TryGetValue(self.Id, out var pv) ? pv : null;
            _minimap.UpdateMetrics(_session.CurrentMapId, x, z, lp?.Yaw ?? 0f, fps, _world.FpsCapMode, _world.Waypoints);
        };
        _world.OnTargetChanged += (_, _) => RefreshTarget();

        _session.Self.Subscribe(s => { RefreshSelf(s); _activeModal?.Refresh(); }).AddTo(_subs);
        _session.NpcDialogue.Subscribe(d => { if (d is not null) OpenModal(new NpcModal(_session)); }).AddTo(_subs);
        _session.LastEnhanceResult.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.SocialState.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.GuildInfo.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.GuildList.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.Leaderboard.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.Titles.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.Mails.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.StallList.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.InspectedStall.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.InspectedPlayer.Subscribe(p => { if (p is not null) OpenModal(new PlayerInspectModal(_session)); }).AddTo(_subs);
        _session.PendingPartyInvite.Subscribe(inv =>
        {
            _inviteBanner.Visible = inv is not null;
            if (inv is not null) _inviteLbl.Text = $"{inv.InviterName} 邀请你加入队伍";
        }).AddTo(_subs);

        _session.OnNotice += (lvl, msg) =>
        {
            PushToast(lvl, msg);
            if (msg.Contains("拾取")) AudioManager.Instance?.PlaySfx("loot.ogg");
            else if (msg.Contains("购买") || msg.Contains("出售") || msg.Contains("购走")) AudioManager.Instance?.PlaySfx("trade.ogg");
        };
        _session.OnCombatEvent += ev =>
        {
            if (ev.Kind == "skill") AudioManager.Instance?.PlaySfx($"slash_{Random.Shared.Next(3)}.ogg");
            else if (ev.Kind == "damage") AudioManager.Instance?.PlaySfx(ev.IsCrit ? "crit.ogg" : "hit.ogg");
            else if (ev.Kind == "heal") AudioManager.Instance?.PlaySfx("heal.ogg");
            else if (ev.Kind == "levelup") AudioManager.Instance?.PlaySfx("levelup.ogg");
        };
        _session.LastEnhanceResult.Subscribe(res =>
        {
            if (res is not null) AudioManager.Instance?.PlaySfx(res.Success ? "enhance_ok.ogg" : "enhance_fail.ogg");
            _activeModal?.Refresh();
        }).AddTo(_subs);
        _session.OnChatMessage += msg => { _chatHistory.Add(msg); if (_chatHistory.Count > 80) _chatHistory.RemoveAt(0); RefreshChat(); };
    }

    private void BuildTopLeft()
    {
        var vb = new VBoxContainer { Position = new Vector2(14, 14), MouseFilter = MouseFilterEnum.Ignore };
        vb.AddThemeConstantOverride("separation", 8);
        AddChild(vb);

        var card = new PanelContainer { CustomMinimumSize = new Vector2(280, 0), MouseFilter = MouseFilterEnum.Stop };
        card.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(10, strongBorder: true));
        vb.AddChild(card);

        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 10);
        card.AddChild(row);

        _selfPortrait = new TextureRect
        {
            CustomMinimumSize = new Vector2(58, 58),
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
        };
        row.AddChild(_selfPortrait);

        var info = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        info.AddThemeConstantOverride("separation", 3);
        row.AddChild(info);

        var nameRow = new HBoxContainer();
        _selfNameLbl = WuxiaTheme.MakeTitleLabel("侠客", 15);
        _selfNameLbl.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _selfMetaLbl = new Label { Text = "Lv.1" };
        _selfMetaLbl.AddThemeFontSizeOverride("font_size", 11);
        _selfMetaLbl.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
        nameRow.AddChild(_selfNameLbl);
        nameRow.AddChild(_selfMetaLbl);
        info.AddChild(nameRow);

        (_selfHpFill, _selfHpLbl) = AddBar(info, Color.FromHtml("#c84333"), 13);
        (_selfMpFill, _selfMpLbl) = AddBar(info, Color.FromHtml("#3a8fb0"), 11);
        (_selfRageFill, _selfRageLbl) = AddBar(info, Color.FromHtml("#d9a74a"), 9);

        // Party HUD card
        _partyHudCard = new PanelContainer { Visible = false, CustomMinimumSize = new Vector2(240, 0), MouseFilter = MouseFilterEnum.Stop };
        _partyHudCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(8));
        _partyHudList = new VBoxContainer();
        _partyHudCard.AddChild(_partyHudList);
        vb.AddChild(_partyHudCard);
    }

    private void BuildTopCenter()
    {
        var anchor = new VBoxContainer
        {
            Alignment = BoxContainer.AlignmentMode.Center,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        anchor.SetAnchorsPreset(LayoutPreset.CenterTop);
        anchor.Position = new Vector2(-180, 14);
        anchor.CustomMinimumSize = new Vector2(360, 0);
        anchor.AddThemeConstantOverride("separation", 6);
        AddChild(anchor);

        _targetPanel = new PanelContainer { Visible = false, CustomMinimumSize = new Vector2(300, 0), MouseFilter = MouseFilterEnum.Stop };
        _targetPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(10));
        var tvb = new VBoxContainer();
        _targetNameLbl = WuxiaTheme.MakeTitleLabel("", 14, WuxiaTheme.GoldSoft);
        (_targetHpFill, _targetHpLbl) = AddBar(tvb, Color.FromHtml("#e05a47"), 14);
        _targetActions = new HBoxContainer();
        _targetActions.AddThemeConstantOverride("separation", 6);
        tvb.AddChild(_targetNameLbl);
        tvb.AddChild(_targetActions);
        _targetPanel.AddChild(tvb);
        anchor.AddChild(_targetPanel);

        _castPanel = new PanelContainer { Visible = false, CustomMinimumSize = new Vector2(240, 0), MouseFilter = MouseFilterEnum.Ignore };
        _castPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(8));
        var cvb = new VBoxContainer();
        _castLbl = new Label { Text = "", HorizontalAlignment = HorizontalAlignment.Center };
        _castLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
        var (cf, _) = AddBar(cvb, WuxiaTheme.Gold, 8);
        _castFill = cf;
        cvb.AddChild(_castLbl);
        _castPanel.AddChild(cvb);
        anchor.AddChild(_castPanel);

        _toastBox = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        _toastBox.AddThemeConstantOverride("separation", 4);
        anchor.AddChild(_toastBox);
    }

    private void BuildTopRight()
    {
        var vb = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        vb.SetAnchorsPreset(LayoutPreset.TopRight);
        vb.OffsetLeft = -244;
        vb.OffsetRight = -12;
        vb.OffsetTop = 10;
        vb.AddThemeConstantOverride("separation", 8);
        AddChild(vb);

        _minimap = new MinimapCompassCard(_session);
        _minimap.OnOpenWorldMap += () => OpenModal(new WorldMapModal(_session, _world.MoveToWorld));
        _minimap.OnMinimapMove += _world.MoveToWorld;
        _minimap.OnCycleFpsCap += () => _world.CycleFpsCap();
        vb.AddChild(_minimap);

        var qCard = new PanelContainer { CustomMinimumSize = new Vector2(226, 0), MouseFilter = MouseFilterEnum.Stop };
        qCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(8));
        var qVb = new VBoxContainer();
        qVb.AddThemeConstantOverride("separation", 4);
        qVb.AddChild(WuxiaTheme.MakeTitleLabel("江湖任务追踪", 13));
        _questTracker = new VBoxContainer();
        _questTracker.AddThemeConstantOverride("separation", 4);
        qVb.AddChild(_questTracker);
        qCard.AddChild(qVb);
        vb.AddChild(qCard);
    }

    private void BuildBottomLeftChat()
    {
        var card = new PanelContainer { CustomMinimumSize = new Vector2(360, 186), MouseFilter = MouseFilterEnum.Stop };
        card.SetAnchorsPreset(LayoutPreset.BottomLeft);
        card.OffsetLeft = 14;
        card.OffsetBottom = -14;
        card.OffsetTop = -200;
        card.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(10));
        AddChild(card);

        var vb = new VBoxContainer();
        vb.AddThemeConstantOverride("separation", 4);
        card.AddChild(vb);

        var tabs = new HBoxContainer();
        tabs.AddThemeConstantOverride("separation", 4);
        foreach (var (k, l) in new[] { ("world", "世界"), ("party", "队伍"), ("guild", "帮派"), ("whisper", "私聊") })
        {
            var b = new Button { Text = l };
            b.AddThemeFontSizeOverride("font_size", 11);
            b.Pressed += () => { _chatTab = k; RefreshChat(); };
            tabs.AddChild(b);
        }
        vb.AddChild(tabs);

        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _chatLog = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        scroll.AddChild(_chatLog);
        vb.AddChild(scroll);

        var inRow = new HBoxContainer();
        _chatInput = new LineEdit { PlaceholderText = "回车发言（/w 角色名 内容 私聊）", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _chatInput.TextSubmitted += SendChat;
        var sendBtn = new Button { Text = "发" };
        sendBtn.Pressed += () => SendChat(_chatInput.Text);
        inRow.AddChild(_chatInput);
        inRow.AddChild(sendBtn);
        vb.AddChild(inRow);
    }

    private void SendChat(string text)
    {
        var t = (text ?? "").Trim();
        _chatInput.Text = "";
        _chatInput.ReleaseFocus();
        if (string.IsNullOrEmpty(t)) return;
        if (t.StartsWith("/w ", StringComparison.OrdinalIgnoreCase))
        {
            var sp = t[3..].Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
            if (sp.Length == 2)
                _session.Send(PacketType.ChatSend, new ChatSendPacket { Channel = "whisper", RecipientName = sp[0], Content = sp[1] });
            return;
        }
        if (t.StartsWith('/'))
        {
            _session.Send(PacketType.GmCommand, new GmCommandPacket { Command = t });
            return;
        }
        _session.Send(PacketType.ChatSend, new ChatSendPacket { Channel = _chatTab, Content = t });
    }

    private void BuildBottomBar()
    {
        var outer = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        outer.SetAnchorsPreset(LayoutPreset.CenterBottom);
        outer.OffsetLeft = -420;
        outer.OffsetRight = 420;
        outer.OffsetBottom = -12;
        outer.OffsetTop = -110;
        outer.Alignment = BoxContainer.AlignmentMode.End;
        outer.AddThemeConstantOverride("separation", 6);
        AddChild(outer);

        // Quick action toggles + 11 nav buttons
        var navRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, MouseFilter = MouseFilterEnum.Ignore };
        navRow.AddThemeConstantOverride("separation", 4);
        foreach (var (lbl, act) in new (string, Action)[]
        {
            ("轻功", () => _session.Send(PacketType.ToggleQinggong, new BoolTogglePacket { Enabled = !(_session.Self.Value?.IsQinggongActive ?? false) })),
            ("打坐", () => _session.Send(PacketType.ToggleMeditate, new BoolTogglePacket { Enabled = !(_session.Self.Value?.IsMeditating ?? false) })),
            ("爆气", () => _session.SendEmpty(PacketType.TriggerBurst)),
            ("回城", () => _session.SendEmpty(PacketType.StartRecall)),
            ("挂机", () => OpenModal(new AutoHuntSettingsModal(_session))),
            ("PK", () => _session.Send(PacketType.TogglePkMode, new BoolTogglePacket { Enabled = !(_session.Self.Value?.PkMode ?? false) })),
        })
        {
            var b = new Button { Text = lbl };
            b.AddThemeFontSizeOverride("font_size", 11);
            b.Pressed += act;
            navRow.AddChild(b);
        }

        navRow.AddChild(new VSeparator());

        foreach (var (lbl, act) in new (string, Action)[]
        {
            ("行囊(B)", () => OpenModal(new CharacterAndBagModal(_session))),
            ("百炼", () => OpenModal(new ForgeModal(_session))),
            ("武功(J)", () => OpenModal(new SkillsModal(_session))),
            ("气功(K)", () => OpenModal(new QigongModal(_session))),
            ("巅峰(P)", () => OpenModal(new ParagonModal(_session))),
            ("任务(L)", () => OpenModal(new QuestModal(_session, _world.NavigateToNpc))),
            ("舆图(M)", () => OpenModal(new WorldMapModal(_session, _world.MoveToWorld))),
            ("组队(T)", () => OpenModal(new PartyModal(_session))),
            ("社交", () => OpenModal(new SocialModal(_session))),
            ("风云", () => OpenModal(new EndgameModal(_session))),
            ("摆摊", () => OpenModal(new StallModal(_session))),
            ("GM", () => OpenModal(new GmModal(_session))),
            ("退", _onLeaveWorld),
        })
        {
            var b = new Button { Text = lbl };
            b.AddThemeFontSizeOverride("font_size", 11);
            WuxiaTheme.StylePrimaryButton(b, WuxiaTheme.CeladonDeep);
            b.Pressed += act;
            navRow.AddChild(b);
        }
        outer.AddChild(navRow);

        // Skill bar panel + EXP bar
        var barPanel = new PanelContainer { MouseFilter = MouseFilterEnum.Stop };
        barPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(10));
        var barVb = new VBoxContainer();
        barVb.AddThemeConstantOverride("separation", 4);
        _skillBar = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _skillBar.AddThemeConstantOverride("separation", 8);
        barVb.AddChild(_skillBar);

        var expBg = new ColorRect { CustomMinimumSize = new Vector2(0, 6), Color = new Color(0, 0, 0, 0.55f) };
        _expFill = new ColorRect { Size = new Vector2(0, 6), Color = WuxiaTheme.Gold };
        expBg.AddChild(_expFill);
        barVb.AddChild(expBg);
        barPanel.AddChild(barVb);
        outer.AddChild(barPanel);
    }

    private void BuildOverlays()
    {
        // Party invite toast
        _inviteBanner = new PanelContainer { Visible = false, MouseFilter = MouseFilterEnum.Stop };
        _inviteBanner.SetAnchorsPreset(LayoutPreset.CenterTop);
        _inviteBanner.Position = new Vector2(-150, 140);
        _inviteBanner.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(10, true));
        var invH = new HBoxContainer();
        _inviteLbl = new Label();
        var accBtn = new Button { Text = "接受" };
        WuxiaTheme.StylePrimaryButton(accBtn);
        accBtn.Pressed += () =>
        {
            var inv = _session.PendingPartyInvite.Value;
            if (inv is not null) _session.Send(PacketType.PartyAcceptInvite, new StringIdPacket { Id = inv.PartyId });
            _session.PendingPartyInvite.Value = null;
        };
        var decBtn = new Button { Text = "谢绝" };
        decBtn.Pressed += () =>
        {
            _session.SendEmpty(PacketType.PartyDeclineInvite);
            _session.PendingPartyInvite.Value = null;
        };
        invH.AddChild(_inviteLbl);
        invH.AddChild(accBtn);
        invH.AddChild(decBtn);
        _inviteBanner.AddChild(invH);
        AddChild(_inviteBanner);

        // Death respawn overlay
        _deathOverlay = new PanelContainer { Visible = false, MouseFilter = MouseFilterEnum.Stop };
        _deathOverlay.SetAnchorsPreset(LayoutPreset.Center);
        _deathOverlay.Position = new Vector2(-170, -70);
        _deathOverlay.CustomMinimumSize = new Vector2(340, 140);
        _deathOverlay.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(12));
        var dvb = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        dvb.AddThemeConstantOverride("separation", 10);
        var dt = WuxiaTheme.MakeTitleLabel("力竭重伤", 24, WuxiaTheme.VermilionBright);
        dt.HorizontalAlignment = HorizontalAlignment.Center;
        var dd = new Label { Text = "不掉级、不掉装（仅扣当前升级经验 1%）", HorizontalAlignment = HorizontalAlignment.Center };
        dd.AddThemeColorOverride("font_color", WuxiaTheme.TextLight);
        var revBtn = new Button { Text = "返回青墨镇复活", CustomMinimumSize = new Vector2(0, 38) };
        WuxiaTheme.StyleGoldButton(revBtn);
        revBtn.Pressed += () => _session.SendEmpty(PacketType.Respawn);
        dvb.AddChild(dt);
        dvb.AddChild(dd);
        dvb.AddChild(revBtn);
        _deathOverlay.AddChild(dvb);
        AddChild(_deathOverlay);
    }

    private void RefreshSelf(PlayerSelfSnapshot? s)
    {
        if (s is null) return;
        _selfPortrait.Texture = IsoAssetRegistry.Shared.GetPortraitTexture(s.Sect, s.Gender);
        var sectName = GameDataCatalog.Shared.SectLabels.GetValueOrDefault(s.Sect, s.Sect);
        _selfNameLbl.Text = s.Name;
        _selfMetaLbl.Text = $"Lv.{s.Level} · {sectName} · {s.JobTier}转";
        SetBar(_selfHpFill, _selfHpLbl, s.Hp, s.MaxHp, "气血");
        SetBar(_selfMpFill, _selfMpLbl, s.Mp, s.MaxMp, "内力");
        SetBar(_selfRageFill, _selfRageLbl, s.Rage, 100, "怒气");
        _deathOverlay.Visible = s.Hp <= 0;

        float expPct = s.ExpToNext > 0 ? Math.Clamp(s.Exp / (float)s.ExpToNext, 0f, 1f) : 1f;
        _expFill.Size = new Vector2(Math.Max(1f, _expFill.GetParent<Control>().Size.X) * expPct, 6f);

        // Cast bar
        _castPanel.Visible = s.ActiveCast is not null;
        if (s.ActiveCast is not null) _castLbl.Text = s.ActiveCast.Label;

        // Party HUD
        _partyHudCard.Visible = s.Party is not null;
        if (s.Party is not null)
        {
            foreach (var c in _partyHudList.GetChildren()) c.QueueFree();
            foreach (var m in s.Party.Members)
            {
                var l = new Label { Text = $"{(m.IsLeader ? "★ " : "")}{m.Name} Lv.{m.Level} ({m.Hp}/{m.MaxHp})" };
                l.AddThemeFontSizeOverride("font_size", 11);
                _partyHudList.AddChild(l);
            }
        }

        // Quest tracker (max 3 active/ready)
        foreach (var c in _questTracker.GetChildren()) c.QueueFree();
        foreach (var qp in s.Quests.Where(q => q.Status is "active" or "ready").Take(3))
        {
            if (!GameDataCatalog.Shared.Quests.TryGetValue(qp.QuestId, out var qd)) continue;
            var btn = new Button
            {
                Text = $"[{qd.Code}] {qd.Title}{(qp.Status == "ready" ? "（可交）" : "")}",
                Alignment = HorizontalAlignment.Left,
            };
            btn.AddThemeFontSizeOverride("font_size", 11);
            btn.Pressed += () => _world.NavigateToNpc(qp.Status == "ready" ? qd.TurnInNpcId : qd.GiverNpcId);
            _questTracker.AddChild(btn);
        }

        // Skill bar
        foreach (var c in _skillBar.GetChildren()) c.QueueFree();
        var basicId = GameDataCatalog.Shared.SkillOrderBySect.GetValueOrDefault(s.Sect)?.FirstOrDefault() ?? "blade_putong_zhanji";
        AddSkillSlot("A", basicId, "普攻");
        for (int i = 0; i < s.Hotbar.Slots.Count; i++)
        {
            var skId = s.Hotbar.Slots[i];
            AddSkillSlot((i + 1).ToString(), skId, null);
        }
        // Quick HP / MP potion buttons with real icons & bag counts
        var hpCount = s.Inventory.Where(x => GameDataCatalog.Shared.HpPotionIds.Contains(x.ItemId)).Sum(x => x.Quantity);
        var hpBtn = new Button
        {
            Text = $"Q×{hpCount}",
            Icon = IsoAssetRegistry.Shared.GetItemIcon("hp_potion_small", "consumable"),
            ExpandIcon = true,
            CustomMinimumSize = new Vector2(68, 48),
            TooltipText = "快捷气血丹药 (Q)",
        };
        hpBtn.Pressed += () =>
        {
            var pItem = s.Inventory.FirstOrDefault(x => GameDataCatalog.Shared.HpPotionIds.Contains(x.ItemId));
            if (pItem is not null) { AudioManager.Instance?.PlaySfx("heal.ogg"); _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = pItem.Uid, Quantity = 1 }); }
        };
        var mpCount = s.Inventory.Where(x => GameDataCatalog.Shared.MpPotionIds.Contains(x.ItemId)).Sum(x => x.Quantity);
        var mpBtn = new Button
        {
            Text = $"E×{mpCount}",
            Icon = IsoAssetRegistry.Shared.GetItemIcon("mp_potion_small", "consumable"),
            ExpandIcon = true,
            CustomMinimumSize = new Vector2(68, 48),
            TooltipText = "快捷内力丹药 (E)",
        };
        mpBtn.Pressed += () =>
        {
            var pItem = s.Inventory.FirstOrDefault(x => GameDataCatalog.Shared.MpPotionIds.Contains(x.ItemId));
            if (pItem is not null) { AudioManager.Instance?.PlaySfx("heal.ogg"); _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = pItem.Uid, Quantity = 1 }); }
        };
        _skillBar.AddChild(hpBtn);
        _skillBar.AddChild(mpBtn);
        RefreshTarget();
    }

    private void AddSkillSlot(string keyLabel, string? skillId, string? fallback)
    {
        var label = fallback ?? keyLabel;
        Texture2D? icon = null;
        double cdRemainSec = 0;
        if (!string.IsNullOrEmpty(skillId) && GameDataCatalog.Shared.Skills.TryGetValue(skillId, out var sk))
        {
            label = sk.Name[..Math.Min(2, sk.Name.Length)];
            icon = IsoAssetRegistry.Shared.GetSkillIcon(skillId);
            if (_session.Self.Value?.Cooldowns.TryGetValue(skillId, out var cdEnd) == true)
            {
                var remMs = cdEnd - DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                if (remMs > 0) cdRemainSec = remMs / 1000.0;
            }
        }
        var btn = new Button
        {
            Text = cdRemainSec > 0.05 ? $"{cdRemainSec:F1}s" : $"{keyLabel}\n{label}",
            Icon = icon,
            ExpandIcon = true,
            CustomMinimumSize = new Vector2(64, 48),
            Disabled = string.IsNullOrEmpty(skillId),
            Modulate = cdRemainSec > 0.05 ? new Color(0.65f, 0.65f, 0.65f, 0.9f) : Colors.White,
            TooltipText = !string.IsNullOrEmpty(skillId) && GameDataCatalog.Shared.Skills.TryGetValue(skillId, out var def)
                ? $"{def.Name}\n{def.Description}"
                : "",
        };
        btn.AddThemeFontSizeOverride("font_size", 10);
        if (!string.IsNullOrEmpty(skillId)) btn.Pressed += () => _world.CastSkill(skillId);
        _skillBar.AddChild(btn);
    }

    private void RefreshTarget()
    {
        var st = _world.SelectedTarget;
        if (st is null) { _targetPanel.Visible = false; return; }
        foreach (var c in _targetActions.GetChildren()) c.QueueFree();
        if (st.Value.Kind == "monster" && _world.EntityLayer.Monsters.TryGetValue(st.Value.Id, out var m))
        {
            _targetPanel.Visible = true;
            _targetNameLbl.Text = $"{m.NameLabel.Text}";
            SetBar(_targetHpFill, _targetHpLbl, m.Hp, m.MaxHp, "");
        }
        else if (st.Value.Kind == "npc" && _world.EntityLayer.Npcs.TryGetValue(st.Value.Id, out var n))
        {
            _targetPanel.Visible = true;
            _targetNameLbl.Text = $"{n.Def.Name} ({n.Def.Title})";
            SetBar(_targetHpFill, _targetHpLbl, 1, 1, "NPC");
        }
        else if (st.Value.Kind == "player" && _world.EntityLayer.Players.TryGetValue(st.Value.Id, out var p))
        {
            _targetPanel.Visible = true;
            _targetNameLbl.Text = $"{p.NameLabel.Text}";
            SetBar(_targetHpFill, _targetHpLbl, 1, 1, "侠客");
            var insp = new Button { Text = "查看" };
            insp.Pressed += () => _session.Send(PacketType.InspectPlayer, new StringIdPacket { Id = p.CharId });
            var inv = new Button { Text = "邀队" };
            inv.Pressed += () => _session.Send(PacketType.PartyInvite, new StringIdPacket { Id = p.CharId });
            _targetActions.AddChild(insp);
            _targetActions.AddChild(inv);
        }
        else _targetPanel.Visible = false;
    }

    private void RefreshChat()
    {
        foreach (var c in _chatLog.GetChildren()) c.QueueFree();
        foreach (var m in _chatHistory.Where(x => _chatTab == "world" || x.Channel == _chatTab).TakeLast(20))
        {
            var l = new Label
            {
                Text = $"[{m.Channel}] {m.SenderName}: {m.Content}",
                AutowrapMode = TextServer.AutowrapMode.Word,
            };
            l.AddThemeFontSizeOverride("font_size", 11);
            l.AddThemeColorOverride("font_color", m.Channel == "whisper" ? Color.FromHtml("#f9a8d4") : WuxiaTheme.TextLight);
            _chatLog.AddChild(l);
        }
    }

    private void PushToast(string level, string message)
    {
        var p = new PanelContainer();
        p.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(level == "error" ? WuxiaTheme.Vermilion : WuxiaTheme.CeladonDeep, WuxiaTheme.GoldSoft, 1, 8));
        var l = new Label { Text = message };
        l.AddThemeColorOverride("font_color", Colors.White);
        l.AddThemeFontSizeOverride("font_size", 12);
        p.AddChild(l);
        _toastBox.AddChild(p);
        GetTree().CreateTimer(3.5).Timeout += () => { if (IsInstanceValid(p)) p.QueueFree(); };
    }

    private void OpenModal(WuxiaModalBase modal)
    {
        _activeModal?.QueueFree();
        _activeModal = modal;
        modal.OnClosed += () => { if (_activeModal == modal) _activeModal = null; };
        _modalHost.AddChild(modal);
    }

    public override void _UnhandledKeyInput(InputEvent @event)
    {
        if (@event is not InputEventKey ek || !ek.Pressed || ek.Echo) return;
        if (GetViewport().GuiGetFocusOwner() is LineEdit or TextEdit) return;
        switch (ek.Keycode)
        {
            case Key.B or Key.C: OpenModal(new CharacterAndBagModal(_session)); break;
            case Key.J: OpenModal(new SkillsModal(_session)); break;
            case Key.K: OpenModal(new QigongModal(_session)); break;
            case Key.P: OpenModal(new ParagonModal(_session)); break;
            case Key.L: OpenModal(new QuestModal(_session, _world.NavigateToNpc)); break;
            case Key.M: OpenModal(new WorldMapModal(_session, _world.MoveToWorld)); break;
            case Key.T: OpenModal(new PartyModal(_session)); break;
            case Key.F12: OpenModal(new GmModal(_session)); break;
            case Key.Space:
                if (_session.Self.Value is { } s0 && GameDataCatalog.Shared.SkillOrderBySect.TryGetValue(s0.Sect, out var ord))
                    _world.CastSkill(ord[0]);
                break;
            case Key.Key1 or Key.Key2 or Key.Key3 or Key.Key4 or Key.Key5 or Key.Key6:
                int slot = (int)(ek.Keycode - Key.Key1);
                var skId = _session.Self.Value?.Hotbar.Slots.ElementAtOrDefault(slot);
                if (!string.IsNullOrEmpty(skId)) _world.CastSkill(skId);
                break;
        }
    }

    private static (ColorRect Fill, Label Lbl) AddBar(Control parent, Color color, int h)
    {
        var bg = new ColorRect { CustomMinimumSize = new Vector2(0, h), Color = new Color(0.12f, 0.1f, 0.08f, 0.72f) };
        var fill = new ColorRect { Size = new Vector2(180, h), Color = color };
        bg.AddChild(fill);
        var lbl = new Label { Text = "", HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        lbl.SetAnchorsPreset(LayoutPreset.FullRect);
        lbl.AddThemeFontSizeOverride("font_size", 10);
        lbl.AddThemeColorOverride("font_color", Colors.White);
        bg.AddChild(lbl);
        parent.AddChild(bg);
        return (fill, lbl);
    }

    private static void SetBar(ColorRect fill, Label lbl, long cur, long max, string prefix)
    {
        float ratio = max > 0 ? Math.Clamp(cur / (float)max, 0f, 1f) : 0f;
        var parentW = fill.GetParent<Control>().Size.X;
        fill.Size = new Vector2(Math.Max(0f, parentW > 1f ? parentW : 180f) * ratio, fill.Size.Y);
        lbl.Text = string.IsNullOrEmpty(prefix) ? $"{cur}/{max}" : $"{prefix} {cur}/{max}";
    }

    public override void _ExitTree() => _subs.Dispose();
}
