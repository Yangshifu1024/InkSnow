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
/// 1:1 复刻 Web GameHud（方案 B 宣纸竹木风）：
/// 左上圆形头像盘 + 225° 怒气弧环 + 朱砂等级菱徽 + 气血/内力/怒气/经验条 + 和平/挂机设置/挂机
/// 中上双轴小卷轴目标框 + 飞鸽提示 | 右上圆形罗盘小地图(含 FPS 徽标) + 宣纸任务便笺
/// 左下 4 页签宣纸聊天框（世/队/帮/战） | 底部中央两行纯动作条（1-5 + Z打坐/X回城/C蓝药/V红药/Q轻功/E拾取） | 右下 11 枚导航钮
/// </summary>
public sealed partial class GameHud : Control
{
    private readonly GameClientSession _session;
    private readonly WorldScene _world;
    private readonly Action _onLeaveWorld;

    private Label _selfNameLbl = null!, _selfTitleLbl = null!, _selfMetaLbl = null!, _selfGoldLbl = null!, _selfLvLbl = null!;
    private Label _selfHpLbl = null!, _selfMpLbl = null!, _selfRageLbl = null!, _selfExpLbl = null!;
    private Control _selfHpFill = null!, _selfMpFill = null!, _selfRageFill = null!, _selfExpFill = null!;
    private TextureRect _selfPortrait = null!;
    private RageArcNode _rageArc = null!;
    private Button _pkBtn = null!, _autoHuntBtn = null!;

    private PanelContainer _targetPanel = null!;
    private HBoxContainer _targetOuter = null!;
    private Label _targetSealLbl = null!, _targetNameLbl = null!, _targetLvLbl = null!, _targetHpLbl = null!;
    private Control _targetHpFill = null!;
    private Label _targetThreatLbl = null!;
    private HBoxContainer _targetActions = null!;

    private MinimapCompassCard _minimap = null!;
    private PanelContainer _questCard = null!;
    private VBoxContainer _questTracker = null!;
    private VBoxContainer _partyHudList = null!;
    private PanelContainer _partyHudCard = null!;

    private PanelContainer _castPanel = null!;
    private Label _castLbl = null!;
    private Control _castFill = null!;

    private VBoxContainer _toastBox = null!;
    private PanelContainer _chatCard = null!;
    private ScrollContainer _chatScroll = null!;
    private VBoxContainer _chatLog = null!;
    private LineEdit _chatInput = null!;
    private string _chatTab = "world";
    private bool _chatCollapsed;
    private readonly List<ChatMessageDto> _chatHistory = [];
    private readonly List<string> _combatLogs = [];

    private HBoxContainer _skillRow = null!;
    private HBoxContainer _utilRow = null!;
    private readonly List<(string SkillId, Button Btn, Label CdLbl)> _skillButtons = [];
    private Control _modalHost = null!;
    private WuxiaModalBase? _activeModal;
    private PanelContainer _deathOverlay = null!;
    private PanelContainer _inviteBanner = null!;
    private Label _inviteLbl = null!;
    private double _cdRefreshAccum;

    private readonly CompositeDisposable _subs = new();

    private sealed partial class RageArcNode : Control
    {
        public float Ratio;
        public bool Active;
        public override void _Draw()
        {
            var ctr = Size * 0.5f;
            float r = 41f;
            DrawArc(ctr, r, Mathf.DegToRad(115f), Mathf.DegToRad(340f), 40, new Color(0.19f, 0.14f, 0.09f, 0.55f), 5f, true);
            if (Ratio > 0.01f)
                DrawArc(ctr, r, Mathf.DegToRad(115f), Mathf.DegToRad(115f + 225f * Ratio), 40, Active ? Color.FromHtml("#f7cf62") : Color.FromHtml("#e07d24"), 4f, true);
        }
    }

    public GameHud(GameClientSession session, WorldScene world, Action onLeaveWorld)
    {
        _session = session;
        _world = world;
        _onLeaveWorld = onLeaveWorld;
        Theme = WuxiaTheme.GetGlobalTheme();
        SetAnchorsPreset(LayoutPreset.FullRect);
        MouseFilter = MouseFilterEnum.Ignore;
    }

    public void OpenWorldMapForTest() => OpenWorldMapModal();
    public void OpenWorldMapModal() => OpenModal(new WorldMapModal(_session, (wx, wz) => _world.MoveToWorld(wx, wz)));
    public void CloseActiveModalForTest() { _activeModal?.QueueFree(); _activeModal = null; }

    public override void _Ready()
    {
        BuildTopLeft();
        BuildTopCenter();
        BuildTopRight();
        BuildBottomLeftChat();
        BuildBottomBar();
        BuildBottomRightNav();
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
        _world.OnWaypointInteract += _ => OpenWorldMapModal();
        _world.OnClientNotice += PushToast;

        _session.Self.Subscribe(s => { RefreshSelf(s); _activeModal?.Refresh(); }).AddTo(_subs);
        _session.NpcDialogue.Subscribe(d => { if (d is not null) OpenModal(new NpcModal(_session)); }).AddTo(_subs);
        _session.LastEnhanceResult.Subscribe(res =>
        {
            if (res is not null) AudioManager.Instance?.PlaySfx(res.Success ? "enhance_ok.ogg" : "enhance_fail.ogg");
            _activeModal?.Refresh();
        }).AddTo(_subs);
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
            else if (ev.Kind == "damage")
            {
                AudioManager.Instance?.PlaySfx(ev.IsCrit ? "crit.ogg" : "hit.ogg");
                var skName = !string.IsNullOrEmpty(ev.SkillId) && GameDataCatalog.Shared.Skills.TryGetValue(ev.SkillId, out var skDef) ? skDef.Name : "";
                _combatLogs.Add($"[{(ev.IsCrit ? "暴" : "攻")}] 造成 {ev.Amount} 点伤害{(string.IsNullOrEmpty(skName) ? "" : $"（{skName}）")}");
                if (_combatLogs.Count > 200) _combatLogs.RemoveAt(0);
                if (_chatTab == "combat") RefreshChat();
            }
            else if (ev.Kind == "heal")
            {
                AudioManager.Instance?.PlaySfx("heal.ogg");
                _combatLogs.Add($"[疗] 恢复 {ev.Amount} 点气血");
                if (_chatTab == "combat") RefreshChat();
            }
            else if (ev.Kind == "levelup") AudioManager.Instance?.PlaySfx("levelup.ogg");
        };
        _session.OnChatMessage += msg => { _chatHistory.Add(msg); if (_chatHistory.Count > 80) _chatHistory.RemoveAt(0); RefreshChat(); };
    }

    public override void _Process(double delta)
    {
        _cdRefreshAccum += delta;
        if (_cdRefreshAccum >= 0.1)
        {
            _cdRefreshAccum = 0;
            long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var self = _session.Self.Value;
            if (self is not null)
            {
                foreach (var (skId, btn, cdLbl) in _skillButtons)
                {
                    if (self.Cooldowns.TryGetValue(skId, out var cdEnd) && cdEnd > nowMs)
                    {
                        cdLbl.Text = $"{(cdEnd - nowMs) / 1000.0:F1}s";
                        cdLbl.Visible = true;
                        btn.Modulate = new Color(0.62f, 0.62f, 0.62f, 0.92f);
                    }
                    else
                    {
                        cdLbl.Visible = false;
                        btn.Modulate = Colors.White;
                    }
                }
                if (self.ActiveCast is not null && self.ActiveCast.EndsAt > nowMs)
                {
                    _castPanel.Visible = true;
                    _castLbl.Text = $"{self.ActiveCast.Label}  {(self.ActiveCast.EndsAt - nowMs) / 1000.0:F1}s";
                    float p = Math.Clamp((nowMs - self.ActiveCast.StartedAt) / (float)Math.Max(1, self.ActiveCast.EndsAt - self.ActiveCast.StartedAt), 0f, 1f);
                    SetBarAnchor(_castFill, p);
                }
                else _castPanel.Visible = false;
            }
        }
    }

    private void BuildTopLeft()
    {
        var vb = new VBoxContainer { Position = new Vector2(12, 12), MouseFilter = MouseFilterEnum.Ignore };
        vb.AddThemeConstantOverride("separation", 6);
        AddChild(vb);

        var wrap = new Control { CustomMinimumSize = new Vector2(342, 118), MouseFilter = MouseFilterEnum.Ignore };
        vb.AddChild(wrap);

        // Right Xuan-paper plate extending under portrait
        var plate = new PanelContainer { Position = new Vector2(44, 6), CustomMinimumSize = new Vector2(292, 0), MouseFilter = MouseFilterEnum.Stop };
        var ps = WuxiaTheme.MakePaperPanelStyle(10, strongBorder: true);
        ps.ContentMarginLeft = 48; ps.ContentMarginRight = 14; ps.ContentMarginTop = 7; ps.ContentMarginBottom = 7;
        plate.AddThemeStyleboxOverride("panel", ps);
        wrap.AddChild(plate);

        var info = new VBoxContainer();
        info.AddThemeConstantOverride("separation", 2);
        plate.AddChild(info);

        var nameRow = new HBoxContainer();
        nameRow.AddThemeConstantOverride("separation", 6);
        _selfNameLbl = WuxiaTheme.MakeTitleLabel("侠客", 15, Color.FromHtml("#241b12"));
        _selfTitleLbl = new Label { Text = "初涉江湖" };
        _selfTitleLbl.AddThemeFontSizeOverride("font_size", 10);
        _selfTitleLbl.AddThemeColorOverride("font_color", Colors.White);
        _selfTitleLbl.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.Celadon, WuxiaTheme.CeladonDeep, 1, 4));
        nameRow.AddChild(_selfNameLbl);
        nameRow.AddChild(_selfTitleLbl);
        info.AddChild(nameRow);

        var metaRow = new HBoxContainer();
        _selfMetaLbl = new Label { Text = "断雪门 · 0转", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _selfMetaLbl.AddThemeFontSizeOverride("font_size", 10);
        _selfMetaLbl.AddThemeColorOverride("font_color", Color.FromHtml("#5d4e3b"));
        _selfGoldLbl = new Label { Text = "0 两" };
        _selfGoldLbl.AddThemeFontSizeOverride("font_size", 10);
        _selfGoldLbl.AddThemeColorOverride("font_color", Color.FromHtml("#8a5b12"));
        metaRow.AddChild(_selfMetaLbl);
        metaRow.AddChild(_selfGoldLbl);
        info.AddChild(metaRow);

        (_selfHpFill, _selfHpLbl) = AddAnchoredBar(info, Color.FromHtml("#c84333"), 16);
        (_selfMpFill, _selfMpLbl) = AddAnchoredBar(info, Color.FromHtml("#3a8fb0"), 14);
        (_selfRageFill, _selfRageLbl) = AddAnchoredBar(info, Color.FromHtml("#e07d24"), 13);
        (_selfExpFill, _selfExpLbl) = AddAnchoredBar(info, Color.FromHtml("#b8842d"), 13);

        // Circular clipped portrait on top-left
        var portraitHost = new Control { Position = new Vector2(0, 2), Size = new Vector2(92, 92), MouseFilter = MouseFilterEnum.Ignore };
        wrap.AddChild(portraitHost);

        _rageArc = new RageArcNode { Size = new Vector2(92, 92), MouseFilter = MouseFilterEnum.Ignore };
        portraitHost.AddChild(_rageArc);

        var clipCircle = new Polygon2D
        {
            Position = new Vector2(46, 46),
            Polygon = BuildCirclePoly(37f, 48),
            Color = Color.FromHtml("#f3ead6"),
            ClipChildren = ClipChildrenMode.AndDraw,
        };
        portraitHost.AddChild(clipCircle);

        _selfPortrait = new TextureRect
        {
            Position = new Vector2(-37, -37),
            Size = new Vector2(74, 74),
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCovered,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        clipCircle.AddChild(_selfPortrait);

        var rimOverlay = new Control { Size = new Vector2(92, 92), MouseFilter = MouseFilterEnum.Ignore };
        rimOverlay.Draw += () =>
        {
            rimOverlay.DrawArc(new Vector2(46, 46), 37f, 0, Mathf.Tau, 48, WuxiaTheme.Brass, 2.8f, true);
            rimOverlay.DrawArc(new Vector2(46, 46), 39f, 0, Mathf.Tau, 48, WuxiaTheme.BambooDark, 1.5f, true);
            // Vermilion diamond level badge
            var dCtr = new Vector2(18, 72);
            rimOverlay.DrawColoredPolygon([dCtr + new Vector2(0, -14), dCtr + new Vector2(14, 0), dCtr + new Vector2(0, 14), dCtr + new Vector2(-14, 0)], WuxiaTheme.Vermilion);
            rimOverlay.DrawPolyline([dCtr + new Vector2(0, -14), dCtr + new Vector2(14, 0), dCtr + new Vector2(0, 14), dCtr + new Vector2(-14, 0), dCtr + new Vector2(0, -14)], Color.FromHtml("#f2dfb2"), 1.6f, true);
        };
        portraitHost.AddChild(rimOverlay);

        _selfLvLbl = new Label { Text = "1", Position = new Vector2(4, 62), Size = new Vector2(28, 20), HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        _selfLvLbl.AddThemeFontSizeOverride("font_size", 10);
        _selfLvLbl.AddThemeColorOverride("font_color", Color.FromHtml("#fff8ee"));
        portraitHost.AddChild(_selfLvLbl);

        // 3 medallion pills under plate: 和平/PK, 挂机设置, 挂机
        var pillRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        pillRow.AddThemeConstantOverride("separation", 6);
        var indent = new Control { CustomMinimumSize = new Vector2(86, 0), MouseFilter = MouseFilterEnum.Ignore };
        pillRow.AddChild(indent);

        _pkBtn = new Button { Text = "和平" };
        _pkBtn.AddThemeFontSizeOverride("font_size", 10);
        _pkBtn.Pressed += () => _session.Send(PacketType.TogglePkMode, new BoolTogglePacket { Enabled = !(_session.Self.Value?.PkMode ?? false) });
        var autoCfgBtn = new Button { Text = "挂机设置" };
        autoCfgBtn.AddThemeFontSizeOverride("font_size", 10);
        autoCfgBtn.Pressed += () => OpenModal(new AutoHuntSettingsModal(_session));
        _autoHuntBtn = new Button { Text = "挂机" };
        _autoHuntBtn.AddThemeFontSizeOverride("font_size", 10);
        _autoHuntBtn.Pressed += () =>
        {
            var cur = _session.Self.Value?.AutoSettings.Enabled ?? false;
            _session.Send(PacketType.ToggleAutoHunt, new BoolTogglePacket { Enabled = !cur });
        };
        pillRow.AddChild(_pkBtn); pillRow.AddChild(autoCfgBtn); pillRow.AddChild(_autoHuntBtn);
        vb.AddChild(pillRow);

        _partyHudCard = new PanelContainer { Visible = false, CustomMinimumSize = new Vector2(240, 0), MouseFilter = MouseFilterEnum.Stop };
        _partyHudCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(8));
        _partyHudList = new VBoxContainer();
        _partyHudCard.AddChild(_partyHudList);
        vb.AddChild(_partyHudCard);
    }

    private void BuildTopCenter()
    {
        var anchor = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, MouseFilter = MouseFilterEnum.Ignore };
        anchor.SetAnchorsPreset(LayoutPreset.CenterTop);
        anchor.OffsetLeft = -180; anchor.OffsetRight = 180; anchor.OffsetTop = 12;
        anchor.AddThemeConstantOverride("separation", 6);
        AddChild(anchor);

        _targetOuter = new HBoxContainer { Visible = false, Alignment = BoxContainer.AlignmentMode.Center, MouseFilter = MouseFilterEnum.Stop };
        _targetOuter.AddThemeConstantOverride("separation", 0);
        var lRoller = new ColorRect { CustomMinimumSize = new Vector2(10, 0), Color = Color.FromHtml("#9d7942") };
        var rRoller = new ColorRect { CustomMinimumSize = new Vector2(10, 0), Color = Color.FromHtml("#9d7942") };
        _targetPanel = new PanelContainer { CustomMinimumSize = new Vector2(304, 0) };
        _targetPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(4, strongBorder: true));
        var tvb = new VBoxContainer();
        tvb.AddThemeConstantOverride("separation", 4);
        var th = new HBoxContainer();
        th.AddThemeConstantOverride("separation", 6);
        _targetSealLbl = new Label { Text = "被动" };
        _targetSealLbl.AddThemeFontSizeOverride("font_size", 10);
        _targetSealLbl.AddThemeColorOverride("font_color", Colors.White);
        _targetSealLbl.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.Celadon, WuxiaTheme.CeladonDeep, 1, 4));
        _targetNameLbl = WuxiaTheme.MakeTitleLabel("", 13, Color.FromHtml("#241b12"));
        _targetNameLbl.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _targetLvLbl = new Label { Text = "Lv.1" };
        _targetLvLbl.AddThemeFontSizeOverride("font_size", 11);
        var clrBtn = new Button { Text = "✕", CustomMinimumSize = new Vector2(20, 20), TooltipText = "取消选中 (Esc)" };
        clrBtn.AddThemeFontSizeOverride("font_size", 9);
        clrBtn.Pressed += _world.ClearTargetAndActions;
        th.AddChild(_targetSealLbl); th.AddChild(_targetNameLbl); th.AddChild(_targetLvLbl); th.AddChild(clrBtn);
        tvb.AddChild(th);
        (_targetHpFill, _targetHpLbl) = AddAnchoredBar(tvb, Color.FromHtml("#c84333"), 16);
        _targetPanel.AddChild(tvb);
        _targetOuter.AddChild(lRoller); _targetOuter.AddChild(_targetPanel); _targetOuter.AddChild(rRoller);
        anchor.AddChild(_targetOuter);

        _targetActions = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, Visible = false };
        _targetActions.AddThemeConstantOverride("separation", 6);
        anchor.AddChild(_targetActions);

        _targetThreatLbl = new Label { Visible = false, HorizontalAlignment = HorizontalAlignment.Center };
        _targetThreatLbl.AddThemeFontSizeOverride("font_size", 10);
        _targetThreatLbl.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(Color.FromHtml("#f9e1dd"), WuxiaTheme.Vermilion, 1, 6));
        _targetThreatLbl.AddThemeColorOverride("font_color", Color.FromHtml("#942018"));
        anchor.AddChild(_targetThreatLbl);

        _castPanel = new PanelContainer { Visible = false, CustomMinimumSize = new Vector2(248, 0), MouseFilter = MouseFilterEnum.Ignore };
        _castPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(12, strongBorder: true));
        var cvb = new VBoxContainer();
        _castLbl = new Label { Text = "", HorizontalAlignment = HorizontalAlignment.Center };
        _castLbl.AddThemeFontSizeOverride("font_size", 11);
        var (cf, _) = AddAnchoredBar(cvb, WuxiaTheme.Gold, 8);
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
        vb.OffsetLeft = -238; vb.OffsetRight = -12; vb.OffsetTop = 10;
        vb.AddThemeConstantOverride("separation", 8);
        AddChild(vb);

        _minimap = new MinimapCompassCard(_session);
        _minimap.OnOpenWorldMap += OpenWorldMapModal;
        _minimap.OnMinimapMove += (wx, wz) => _world.MoveToWorld(wx, wz);
        _minimap.OnCycleFpsCap += () => _world.CycleFpsCap();
        vb.AddChild(_minimap);

        _questCard = new PanelContainer { Visible = false, CustomMinimumSize = new Vector2(226, 0), MouseFilter = MouseFilterEnum.Stop };
        _questCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(8));
        var qVb = new VBoxContainer();
        qVb.AddThemeConstantOverride("separation", 4);
        var qHead = new HBoxContainer();
        qHead.AddChild(WuxiaTheme.MakeTitleLabel("江湖任务", 13));
        var qDet = new Button { Text = "详情(L)", SizeFlagsHorizontal = SizeFlags.ShrinkEnd };
        qDet.AddThemeFontSizeOverride("font_size", 10);
        qDet.Pressed += () => OpenModal(new QuestModal(_session, _world.NavigateToNpc));
        qHead.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        qHead.AddChild(qDet);
        qVb.AddChild(qHead);
        _questTracker = new VBoxContainer();
        _questTracker.AddThemeConstantOverride("separation", 4);
        qVb.AddChild(_questTracker);
        _questCard.AddChild(qVb);
        vb.AddChild(_questCard);
    }

    private void BuildBottomLeftChat()
    {
        _chatCard = new PanelContainer { CustomMinimumSize = new Vector2(340, 178), MouseFilter = MouseFilterEnum.Stop };
        _chatCard.SetAnchorsPreset(LayoutPreset.BottomLeft);
        _chatCard.OffsetLeft = 12; _chatCard.OffsetBottom = -12; _chatCard.OffsetTop = -190;
        _chatCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(10));
        AddChild(_chatCard);

        var vb = new VBoxContainer();
        vb.AddThemeConstantOverride("separation", 4);
        _chatCard.AddChild(vb);

        var tabs = new HBoxContainer();
        tabs.AddThemeConstantOverride("separation", 4);
        foreach (var (k, l) in new[] { ("world", "世"), ("party", "队"), ("guild", "帮"), ("combat", "战") })
        {
            var b = new Button { Text = l, CustomMinimumSize = new Vector2(28, 22) };
            b.AddThemeFontSizeOverride("font_size", 10);
            b.Pressed += () => { _chatTab = k; RefreshChat(); };
            tabs.AddChild(b);
        }
        tabs.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        var gmBtn = new Button { Text = "GM", CustomMinimumSize = new Vector2(32, 22) };
        gmBtn.AddThemeFontSizeOverride("font_size", 10);
        gmBtn.Pressed += () => OpenModal(new GmModal(_session));
        var colBtn = new Button { Text = "▾", CustomMinimumSize = new Vector2(24, 22) };
        colBtn.Pressed += () =>
        {
            _chatCollapsed = !_chatCollapsed;
            _chatScroll.Visible = !_chatCollapsed;
            colBtn.Text = _chatCollapsed ? "▴" : "▾";
            _chatCard.OffsetTop = _chatCollapsed ? -84 : -190;
        };
        tabs.AddChild(gmBtn); tabs.AddChild(colBtn);
        vb.AddChild(tabs);

        _chatScroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _chatLog = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _chatScroll.AddChild(_chatLog);
        vb.AddChild(_chatScroll);

        var inRow = new HBoxContainer();
        inRow.AddThemeConstantOverride("separation", 4);
        _chatInput = new LineEdit { PlaceholderText = "传音或 /gm 打开调试面板...", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _chatInput.TextSubmitted += SendChat;
        var sendBtn = new Button { Text = "发送" };
        WuxiaTheme.StylePrimaryButton(sendBtn, WuxiaTheme.Vermilion);
        sendBtn.Pressed += () => SendChat(_chatInput.Text);
        inRow.AddChild(_chatInput); inRow.AddChild(sendBtn);
        vb.AddChild(inRow);
    }

    private void BuildBottomBar()
    {
        var dock = new PanelContainer { MouseFilter = MouseFilterEnum.Stop };
        dock.SetAnchorsPreset(LayoutPreset.CenterBottom);
        dock.OffsetLeft = -230; dock.OffsetRight = 230; dock.OffsetBottom = -12; dock.OffsetTop = -124;
        dock.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(14));
        AddChild(dock);

        var vb = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        vb.AddThemeConstantOverride("separation", 6);
        dock.AddChild(vb);

        _skillRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _skillRow.AddThemeConstantOverride("separation", 6);
        _utilRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _utilRow.AddThemeConstantOverride("separation", 6);
        vb.AddChild(_skillRow);
        vb.AddChild(_utilRow);
    }

    private void BuildBottomRightNav()
    {
        var navBox = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        navBox.SetAnchorsPreset(LayoutPreset.BottomRight);
        navBox.OffsetRight = -14; navBox.OffsetBottom = -12; navBox.OffsetLeft = -540; navBox.OffsetTop = -92;
        navBox.Alignment = BoxContainer.AlignmentMode.End;
        navBox.AddThemeConstantOverride("separation", 6);
        AddChild(navBox);

        var row1 = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        row1.AddThemeConstantOverride("separation", 4);
        foreach (var (lbl, act) in new (string, Action)[]
        {
            ("背包(B)", () => OpenModal(new CharacterAndBagModal(_session))),
            ("百炼", () => OpenModal(new ForgeModal(_session))),
            ("武功(J)", () => OpenModal(new SkillsModal(_session))),
            ("气功(K)", () => OpenModal(new QigongModal(_session))),
            ("巅峰(P)", () => OpenModal(new ParagonModal(_session))),
            ("任务(L)", () => OpenModal(new QuestModal(_session, _world.NavigateToNpc))),
            ("舆图(M)", OpenWorldMapModal),
        })
        {
            var b = new Button { Text = lbl };
            b.AddThemeFontSizeOverride("font_size", 11);
            var sb = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, WuxiaTheme.Bamboo, 1, 6);
            sb.ContentMarginLeft = 8; sb.ContentMarginRight = 8;
            b.AddThemeStyleboxOverride("normal", sb);
            b.Pressed += act;
            row1.AddChild(b);
        }

        var row2 = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        row2.AddThemeConstantOverride("separation", 4);
        foreach (var (lbl, act) in new (string, Action)[]
        {
            ("组队(T)", () => OpenModal(new PartyModal(_session))),
            ("社交", () => OpenModal(new SocialModal(_session))),
            ("风云", () => OpenModal(new EndgameModal(_session))),
            ("摆摊", () => OpenModal(new StallModal(_session))),
            ("退", _onLeaveWorld),
        })
        {
            var b = new Button { Text = lbl };
            b.AddThemeFontSizeOverride("font_size", 11);
            var sb = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, WuxiaTheme.Bamboo, 1, 6);
            sb.ContentMarginLeft = 8; sb.ContentMarginRight = 8;
            b.AddThemeStyleboxOverride("normal", sb);
            b.Pressed += act;
            row2.AddChild(b);
        }
        navBox.AddChild(row1);
        navBox.AddChild(row2);
    }

    private void BuildOverlays()
    {
        _inviteBanner = new PanelContainer { Visible = false, MouseFilter = MouseFilterEnum.Stop };
        _inviteBanner.SetAnchorsPreset(LayoutPreset.CenterTop);
        _inviteBanner.OffsetLeft = -150; _inviteBanner.OffsetRight = 150; _inviteBanner.OffsetTop = 140;
        _inviteBanner.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(10, true));
        var invH = new HBoxContainer();
        _inviteLbl = new Label();
        var accBtn = new Button { Text = "欣然入队" };
        WuxiaTheme.StylePrimaryButton(accBtn);
        accBtn.Pressed += () =>
        {
            var inv = _session.PendingPartyInvite.Value;
            if (inv is not null) _session.Send(PacketType.PartyAcceptInvite, new StringIdPacket { Id = inv.PartyId });
            _session.PendingPartyInvite.Value = null;
        };
        var decBtn = new Button { Text = "婉拒" };
        decBtn.Pressed += () => { _session.SendEmpty(PacketType.PartyDeclineInvite); _session.PendingPartyInvite.Value = null; };
        invH.AddChild(_inviteLbl); invH.AddChild(accBtn); invH.AddChild(decBtn);
        _inviteBanner.AddChild(invH);
        AddChild(_inviteBanner);

        _deathOverlay = new PanelContainer { Visible = false, MouseFilter = MouseFilterEnum.Stop };
        _deathOverlay.SetAnchorsPreset(LayoutPreset.Center);
        _deathOverlay.OffsetLeft = -170; _deathOverlay.OffsetRight = 170; _deathOverlay.OffsetTop = -70; _deathOverlay.OffsetBottom = 70;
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
        dvb.AddChild(dt); dvb.AddChild(dd); dvb.AddChild(revBtn);
        _deathOverlay.AddChild(dvb);
        AddChild(_deathOverlay);
    }

    private void RefreshSelf(PlayerSelfSnapshot? s)
    {
        if (s is null) return;
        _selfPortrait.Texture = IsoAssetRegistry.Shared.GetPortraitTexture(s.Sect, s.Gender);
        var sectName = GameDataCatalog.Shared.SectLabels.GetValueOrDefault(s.Sect, s.Sect);
        var facName = GameDataCatalog.Shared.FactionLabels.GetValueOrDefault(s.Faction, s.Faction);
        _selfNameLbl.Text = s.Name;
        _selfTitleLbl.Text = string.IsNullOrEmpty(s.ActiveTitle) ? "初涉江湖" : s.ActiveTitle;
        _selfMetaLbl.Text = $"{sectName} · {s.JobTier}转 · {facName}";
        _selfGoldLbl.Text = $"{s.Gold:N0} 两";
        _selfLvLbl.Text = s.Level.ToString();

        SetBar(_selfHpFill, _selfHpLbl, s.Hp, s.MaxHp, "气血");
        SetBar(_selfMpFill, _selfMpLbl, s.Mp, s.MaxMp, "内力");
        SetBar(_selfRageFill, _selfRageLbl, s.Rage, 100, s.IsRageActive ? "怒气·爆发" : "怒气");
        float expPct = s.ExpToNext > 0 ? Math.Clamp(s.Exp / (float)s.ExpToNext, 0f, 1f) : 1f;
        SetBarAnchor(_selfExpFill, expPct);
        _selfExpLbl.Text = $"修为 {expPct * 100f:F1}%";
        _rageArc.Ratio = Math.Clamp(s.Rage / 100f, 0f, 1f);
        _rageArc.Active = s.IsRageActive;
        _rageArc.QueueRedraw();

        _pkBtn.Text = s.PkMode ? "PK中" : "和平";
        if (s.PkMode) WuxiaTheme.StyleDangerButton(_pkBtn);
        else { _pkBtn.RemoveThemeStyleboxOverride("normal"); _pkBtn.RemoveThemeColorOverride("font_color"); }
        _autoHuntBtn.Text = s.AutoSettings.Enabled ? "挂机中" : "挂机";
        if (s.AutoSettings.Enabled) WuxiaTheme.StyleGoldButton(_autoHuntBtn);
        else { _autoHuntBtn.RemoveThemeStyleboxOverride("normal"); _autoHuntBtn.RemoveThemeColorOverride("font_color"); }

        _deathOverlay.Visible = s.Hp <= 0;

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

        // Quest tracker
        foreach (var c in _questTracker.GetChildren()) c.QueueFree();
        var activeQ = s.Quests.Where(q => q.Status is "active" or "ready").Take(3).ToList();
        _questCard.Visible = activeQ.Count > 0;
        foreach (var qp in activeQ)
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

        // Row 1: 1-5 active martial skill slots
        foreach (var c in _skillRow.GetChildren()) c.QueueFree();
        _skillButtons.Clear();
        for (int i = 0; i < 5; i++)
        {
            var skId = i < s.Hotbar.Slots.Count ? s.Hotbar.Slots[i] : null;
            AddSkillSlot((i + 1).ToString(), skId);
        }

        // Row 2: Z 打坐 / X 回城 / C 蓝药 / V 红药 | Q 轻功 / E 拾取
        foreach (var c in _utilRow.GetChildren()) c.QueueFree();
        AddUtilButton("Z", "打坐", () => _session.Send(PacketType.ToggleMeditate, new BoolTogglePacket { Enabled = !s.IsMeditating }), s.IsMeditating);
        AddUtilButton("X", "回城", () => { _world.CancelMovementForRecall(); _session.SendEmpty(PacketType.StartRecall); }, s.ActiveCast?.Kind == "recall");

        var mpId = !string.IsNullOrEmpty(s.Hotbar.MpPotionItemId) ? s.Hotbar.MpPotionItemId! : "mp_potion_small";
        var hpId = !string.IsNullOrEmpty(s.Hotbar.HpPotionItemId) ? s.Hotbar.HpPotionItemId! : "hp_potion_small";
        int mpCnt = s.Inventory.Where(x => x.ItemId == mpId).Sum(x => x.Quantity);
        int hpCnt = s.Inventory.Where(x => x.ItemId == hpId).Sum(x => x.Quantity);
        AddPotionSlot("C", mpId, mpCnt, Color.FromHtml("#9de1f5"), () => UsePotionById(mpId));
        AddPotionSlot("V", hpId, hpCnt, Color.FromHtml("#f8b4aa"), () => UsePotionById(hpId));

        _utilRow.AddChild(new VSeparator());
        AddUtilButton("Q", "轻功", () => _session.Send(PacketType.ToggleQinggong, new BoolTogglePacket { Enabled = !s.IsQinggongActive }), s.IsQinggongActive);
        AddUtilButton("E", "拾取", _world.PickupNearestLoot, _world.GetNearestLootId() is not null);
        RefreshTarget();
    }

    private void AddSkillSlot(string keyLabel, string? skillId)
    {
        var btn = new Button
        {
            CustomMinimumSize = new Vector2(68, 52),
            Disabled = string.IsNullOrEmpty(skillId),
            TooltipText = !string.IsNullOrEmpty(skillId) && GameDataCatalog.Shared.Skills.TryGetValue(skillId, out var def)
                ? $"{def.Name}\n{def.Description}" : "空武功槽位（按 J 装配）",
        };
        if (string.IsNullOrEmpty(skillId))
        {
            btn.AddThemeStyleboxOverride("disabled", WuxiaTheme.MakePaperButtonStyle(new Color(0.08f, 0.11f, 0.13f, 0.78f), new Color(0.85f, 0.7f, 0.42f, 0.30f), 1, 8));
        }
        else
        {
            btn.Icon = IsoAssetRegistry.Shared.GetSkillIcon(skillId);
            btn.ExpandIcon = true;
            btn.Pressed += () => _world.CastSkill(skillId);
        }
        var keyLbl = new Label { Text = keyLabel, Position = new Vector2(4, 2) };
        keyLbl.AddThemeFontSizeOverride("font_size", 9);
        keyLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
        keyLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        keyLbl.AddThemeConstantOverride("outline_size", 2);
        btn.AddChild(keyLbl);

        var cdLbl = new Label { Visible = false, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        cdLbl.SetAnchorsPreset(LayoutPreset.FullRect);
        cdLbl.AddThemeFontSizeOverride("font_size", 12);
        cdLbl.AddThemeColorOverride("font_color", Color.FromHtml("#fff8e2"));
        cdLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        cdLbl.AddThemeConstantOverride("outline_size", 3);
        btn.AddChild(cdLbl);

        _skillRow.AddChild(btn);
        if (!string.IsNullOrEmpty(skillId)) _skillButtons.Add((skillId, btn, cdLbl));
    }

    private void AddUtilButton(string key, string label, Action onClick, bool active)
    {
        var b = new Button { Text = $"{key}\n{label}", CustomMinimumSize = new Vector2(56, 44) };
        b.AddThemeFontSizeOverride("font_size", 10);
        if (active) WuxiaTheme.StyleGoldButton(b);
        else WuxiaTheme.StyleLacquerButton(b);
        b.Pressed += onClick;
        _utilRow.AddChild(b);
    }

    private void AddPotionSlot(string key, string itemId, int count, Color textCol, Action onClick)
    {
        var b = new Button
        {
            Text = $"{key}×{count}",
            Icon = IsoAssetRegistry.Shared.GetItemIcon(itemId, "consumable"),
            ExpandIcon = true,
            CustomMinimumSize = new Vector2(68, 44),
        };
        b.AddThemeFontSizeOverride("font_size", 11);
        WuxiaTheme.StyleLacquerButton(b);
        b.AddThemeColorOverride("font_color", textCol);
        b.Pressed += onClick;
        _utilRow.AddChild(b);
    }

    private void UsePotionById(string itemId)
    {
        var s = _session.Self.Value;
        if (s is null) return;
        var pItem = s.Inventory.FirstOrDefault(x => x.ItemId == itemId);
        if (pItem is null) { PushToast("error", "背包中暂无此丹药"); return; }
        AudioManager.Instance?.PlaySfx("heal.ogg");
        _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = pItem.Uid, Quantity = 1 });
    }

    private void RefreshTarget()
    {
        var st = _world.SelectedTarget;
        if (st is null) { _targetOuter.Visible = false; _targetActions.Visible = false; _targetThreatLbl.Visible = false; return; }
        foreach (var c in _targetActions.GetChildren()) c.QueueFree();
        _targetActions.Visible = false;
        _targetThreatLbl.Visible = false;
        var selfLv = _session.Self.Value?.Level ?? 1;

        if (st.Value.Kind == "monster" && _world.EntityLayer.Monsters.TryGetValue(st.Value.Id, out var m))
        {
            _targetOuter.Visible = true;
            _targetSealLbl.Text = m.IsBoss ? "首领" : m.IsAggressive ? "主动" : "被动";
            _targetNameLbl.Text = m.NameLabel.Text;
            var tpl = GameDataCatalog.Shared.Monsters.GetValueOrDefault(m.TemplateId);
            int mLv = tpl?.Level ?? 1;
            _targetLvLbl.Text = $"Lv.{mLv}";
            SetBar(_targetHpFill, _targetHpLbl, m.Hp, m.MaxHp, "气血");
            int delta = mLv - selfLv;
            if (delta > 5) { _targetThreatLbl.Text = $"境界压制（高出 {delta} 级）· 命中骤降且无经验掉落"; _targetThreatLbl.Visible = true; }
            else if (delta < -5) { _targetThreatLbl.Text = $"等级过低（低出 {Math.Abs(delta)} 级）· 击杀无经验与掉落"; _targetThreatLbl.Visible = true; }
        }
        else if (st.Value.Kind == "npc" && _world.EntityLayer.Npcs.TryGetValue(st.Value.Id, out var n))
        {
            _targetOuter.Visible = true;
            _targetSealLbl.Text = "江湖";
            _targetNameLbl.Text = $"{n.Def.Name} ({n.Def.Title})";
            _targetLvLbl.Text = "NPC";
            SetBar(_targetHpFill, _targetHpLbl, 1, 1, "气血");
        }
        else if (st.Value.Kind == "player" && _world.EntityLayer.Players.TryGetValue(st.Value.Id, out var p))
        {
            _targetOuter.Visible = true;
            _targetSealLbl.Text = "侠客";
            _targetNameLbl.Text = p.NameLabel.Text;
            _targetLvLbl.Text = "";
            SetBar(_targetHpFill, _targetHpLbl, 1, 1, "气血");
            _targetActions.Visible = true;
            var insp = new Button { Text = "查看" }; insp.Pressed += () => _session.Send(PacketType.InspectPlayer, new StringIdPacket { Id = p.CharId });
            var inv = new Button { Text = "组队" }; inv.Pressed += () => _session.Send(PacketType.PartyInvite, new StringIdPacket { Id = p.CharId });
            var fr = new Button { Text = "加好友" }; fr.Pressed += () => _session.Send(PacketType.FriendAdd, new StringIdPacket { Id = p.NameLabel.Text });
            var wh = new Button { Text = "私聊" }; wh.Pressed += () => { _chatInput.Text = $"/w {p.NameLabel.Text} "; _chatInput.GrabFocus(); };
            _targetActions.AddChild(insp); _targetActions.AddChild(inv); _targetActions.AddChild(fr); _targetActions.AddChild(wh);
        }
        else _targetOuter.Visible = false;
    }

    private void SendChat(string text)
    {
        var t = (text ?? "").Trim();
        _chatInput.Text = "";
        _chatInput.ReleaseFocus();
        if (string.IsNullOrEmpty(t)) return;
        if (t.Equals("/gm", StringComparison.OrdinalIgnoreCase)) { OpenModal(new GmModal(_session)); return; }
        if (t.StartsWith("/w ", StringComparison.OrdinalIgnoreCase))
        {
            var sp = t[3..].Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
            if (sp.Length == 2) _session.Send(PacketType.ChatSend, new ChatSendPacket { Channel = "whisper", RecipientName = sp[0], Content = sp[1] });
            return;
        }
        if (t.StartsWith('/')) { _session.Send(PacketType.GmCommand, new GmCommandPacket { Command = t }); return; }
        _session.Send(PacketType.ChatSend, new ChatSendPacket { Channel = _chatTab == "combat" ? "world" : _chatTab, Content = t });
    }

    private void RefreshChat()
    {
        foreach (var c in _chatLog.GetChildren()) c.QueueFree();
        if (_chatTab == "combat")
        {
            foreach (var line in _combatLogs.TakeLast(24))
            {
                var l = new Label { Text = line, AutowrapMode = TextServer.AutowrapMode.Word };
                l.AddThemeFontSizeOverride("font_size", 11);
                l.AddThemeColorOverride("font_color", Color.FromHtml("#7c4d0e"));
                _chatLog.AddChild(l);
            }
            return;
        }
        foreach (var m in _chatHistory.Where(x => _chatTab == "world" || x.Channel == _chatTab).TakeLast(24))
        {
            var l = new Label { Text = $"[{m.Channel}] {m.SenderName}: {m.Content}", AutowrapMode = TextServer.AutowrapMode.Word };
            l.AddThemeFontSizeOverride("font_size", 11);
            l.AddThemeColorOverride("font_color", m.Channel == "whisper" ? Color.FromHtml("#9e315c") : Color.FromHtml("#261e16"));
            _chatLog.AddChild(l);
        }
    }

    private void PushToast(string level, string message)
    {
        var p = new PanelContainer();
        p.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(level == "error" ? Color.FromHtml("#fbe4e0") : Color.FromHtml("#faf3e2"), level == "error" ? WuxiaTheme.Vermilion : WuxiaTheme.Bamboo, 1, 8));
        var l = new Label { Text = message };
        l.AddThemeColorOverride("font_color", level == "error" ? Color.FromHtml("#8f2217") : Color.FromHtml("#2d2217"));
        l.AddThemeFontSizeOverride("font_size", 12);
        p.AddChild(l);
        _toastBox.AddChild(p);
        GetTree().CreateTimer(3.5).Timeout += () => { if (IsInstanceValid(p)) p.QueueFree(); };
    }

    private void OpenModal(WuxiaModalBase modal)
    {
        _activeModal?.QueueFree();
        modal.Theme = WuxiaTheme.GetGlobalTheme();
        _activeModal = modal;
        modal.OnClosed += () => { if (_activeModal == modal) _activeModal = null; };
        _modalHost.AddChild(modal);
    }

    public override void _UnhandledKeyInput(InputEvent @event)
    {
        if (@event is not InputEventKey ek || !ek.Pressed || ek.Echo) return;
        if (GetViewport().GuiGetFocusOwner() is LineEdit or TextEdit) return;
        var s = _session.Self.Value;
        switch (ek.Keycode)
        {
            case Key.Tab: _world.CycleTabTarget(); GetViewport().SetInputAsHandled(); break;
            case Key.Escape:
                if (_activeModal is not null) { _activeModal.QueueFree(); _activeModal = null; }
                else _world.ClearTargetAndActions();
                break;
            case Key.B: OpenModal(new CharacterAndBagModal(_session)); break;
            case Key.J: OpenModal(new SkillsModal(_session)); break;
            case Key.K: OpenModal(new QigongModal(_session)); break;
            case Key.P: OpenModal(new ParagonModal(_session)); break;
            case Key.L: OpenModal(new QuestModal(_session, _world.NavigateToNpc)); break;
            case Key.M: OpenWorldMapModal(); break;
            case Key.T: OpenModal(new PartyModal(_session)); break;
            case Key.F12: OpenModal(new GmModal(_session)); break;
            case Key.Key1 or Key.Key2 or Key.Key3 or Key.Key4 or Key.Key5:
                int slot = (int)(ek.Keycode - Key.Key1);
                var skId = s?.Hotbar.Slots.ElementAtOrDefault(slot);
                if (!string.IsNullOrEmpty(skId)) _world.CastSkill(skId);
                break;
            case Key.R:
                if (s is not null && GameDataCatalog.Shared.GetBurstSkillForSect(s.Sect) is { } bId)
                    _world.CastSkill(bId);
                break;
            case Key.Q:
                _session.Send(PacketType.ToggleQinggong, new BoolTogglePacket { Enabled = !(s?.IsQinggongActive ?? false) });
                break;
            case Key.Z:
                _session.Send(PacketType.ToggleMeditate, new BoolTogglePacket { Enabled = !(s?.IsMeditating ?? false) });
                break;
            case Key.N:
                _session.Send(PacketType.ToggleDance, new BoolTogglePacket { Enabled = !(s?.IsDancing ?? false) });
                break;
            case Key.X:
                _world.CancelMovementForRecall();
                _session.SendEmpty(PacketType.StartRecall);
                break;
            case Key.C:
                UsePotionById(s?.Hotbar.MpPotionItemId ?? "mp_potion_small");
                break;
            case Key.V:
                UsePotionById(s?.Hotbar.HpPotionItemId ?? "hp_potion_small");
                break;
            case Key.E or Key.Space:
                _world.PickupNearestLoot();
                break;
            case Key.F:
                _world.InteractOrBasicAttack();
                break;
        }
    }

    private static (Control Fill, Label Lbl) AddAnchoredBar(Control parent, Color color, int h)
    {
        var bg = new ColorRect { CustomMinimumSize = new Vector2(0, h), Color = new Color(0.14f, 0.11f, 0.08f, 0.78f), ClipContents = true };
        var fill = new ColorRect { Color = color };
        fill.SetAnchorsPreset(LayoutPreset.LeftWide);
        fill.AnchorRight = 1f;
        fill.OffsetLeft = fill.OffsetRight = fill.OffsetTop = fill.OffsetBottom = 0;
        bg.AddChild(fill);
        var lbl = new Label { Text = "", HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        lbl.SetAnchorsPreset(LayoutPreset.FullRect);
        lbl.AddThemeFontOverride("font", WuxiaTheme.CreateChineseFont(true));
        lbl.AddThemeFontSizeOverride("font_size", Math.Max(10, h - 3));
        lbl.AddThemeColorOverride("font_color", Color.FromHtml("#fffaf0"));
        lbl.AddThemeColorOverride("font_shadow_color", new Color(0, 0, 0, 0.9f));
        lbl.AddThemeConstantOverride("shadow_offset_y", 1);
        lbl.AddThemeColorOverride("font_outline_color", new Color(0, 0, 0, 0.65f));
        lbl.AddThemeConstantOverride("outline_size", 1);
        bg.AddChild(lbl);
        parent.AddChild(bg);
        return (fill, lbl);
    }

    private static void SetBarAnchor(Control fill, float ratio)
    {
        fill.AnchorLeft = 0f;
        fill.AnchorRight = Math.Clamp(ratio, 0f, 1f);
        fill.OffsetLeft = fill.OffsetRight = 0f;
    }

    private static void SetBar(Control fill, Label lbl, long cur, long max, string prefix)
    {
        float ratio = max > 0 ? Math.Clamp(cur / (float)max, 0f, 1f) : 0f;
        SetBarAnchor(fill, ratio);
        lbl.Text = string.IsNullOrEmpty(prefix) ? $"{cur}/{max}" : $"{prefix} {cur}/{max}";
    }

    private static Vector2[] BuildCirclePoly(float r, int segs)
    {
        var pts = new Vector2[segs];
        for (int i = 0; i < segs; i++) { float a = i * Mathf.Tau / segs; pts[i] = new Vector2(MathF.Cos(a) * r, MathF.Sin(a) * r); }
        return pts;
    }

    public override void _ExitTree() => _subs.Dispose();
}
