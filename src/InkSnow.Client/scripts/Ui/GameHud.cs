using Godot;
using InkSnow.Client.Audio;
using InkSnow.Client.Net;
using InkSnow.Client.Ui.Modals;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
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
    private Control _selfHpFill = null!, _selfHpTrail = null!, _selfMpFill = null!, _selfRageFill = null!, _selfExpFill = null!;
    private float _lastSelfHpRatio = -1f, _lastTargetHpRatio = -1f;
    private readonly Dictionary<string, Button> _chatTabBtns = new(StringComparer.Ordinal);
    private string? _lastTargetSealKey;
    private TextureRect _selfPortrait = null!;
    private RageArcNode _rageArc = null!;
    private Button _pkBtn = null!, _autoHuntBtn = null!;

    private PanelContainer _targetPanel = null!;
    private HBoxContainer _targetOuter = null!;
    private Label _targetSealLbl = null!, _targetNameLbl = null!, _targetLvLbl = null!, _targetHpLbl = null!;
    private Control _targetHpFill = null!, _targetHpTrail = null!;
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
    private readonly List<SkillSlotView> _skillSlots = new(5);
    private UtilSlotView _meditateSlot = null!, _recallSlot = null!, _qinggongSlot = null!, _pickupSlot = null!;
    private PotionSlotView _mpPotionSlot = null!, _hpPotionSlot = null!;
    private readonly PartySlotView[] _partySlots = new PartySlotView[6];
    private readonly QuestSlotView[] _questSlots = new QuestSlotView[3];
    private readonly Label[] _chatSlots = new Label[24];
    private readonly Dictionary<string, NavMedallionView> _navBadges = new(StringComparer.Ordinal);
    private string? _targetPlayerCharId, _targetPlayerName;
    private WuxiaTooltipCard _tooltipCard = null!;
    private PopupMenu _potionMenu = null!;
    private bool _potionMenuIsHp;
    private int _lastQuestTrackerFp = int.MinValue;
    private bool _hasQuestTrackerFp;
    private string? _lastDanceLabel;
    private bool _lastDanceActive;

    // 脏检查缓存，消除相同数值下对 Godot Label/Style/Texture 的冗余 Interop 写入
    private string? _lastPortraitKey, _lastSelfName, _lastSelfTitle, _lastSelfMeta;
    private long _lastSelfGold = long.MinValue, _lastSelfHp = -1, _lastSelfMaxHp = -1, _lastSelfMp = -1, _lastSelfMaxMp = -1;
    private int _lastSelfLv = -1, _lastSelfRage = -1;
    private bool _lastSelfRageActive, _lastPkMode, _lastAutoEnabled, _lastIsDead;
    private float _lastExpPct = -1f;
    private bool _deathOverlayInit;
    private static StyleBoxFlat? _emptySkillStyle;
    private static StyleBoxFlat? _emptySkillHoverStyle;
    private static StyleBoxFlat? _skillSlotRighteousStyle;
    private static StyleBoxFlat? _skillSlotEvilStyle;
    private static StyleBoxFlat? _skillSlotNoneStyle;
    private static StyleBoxFlat? _skillSlotHoverStyle;

    private sealed class SkillSlotView
    {
        public required Button Btn { get; init; }
        public required Label CdLbl { get; init; }
        public required Label EmptyLbl { get; init; }
        public required Label SubLbl { get; init; }
        public required string KeyLabel { get; init; }
        public string? BoundSkillId;
        public string? BoundFaction;
        public string? LastCdText;
        public bool LastOnCd;
    }

    private sealed class UtilSlotView
    {
        public required Button Btn { get; init; }
        public required TextureRect IconRect { get; init; }
        public required Label NameLbl { get; init; }
        public string? BoundIconId;
        public bool LastActive;
        public bool Initialized;
    }

    private sealed class PotionSlotView
    {
        public required Button Btn { get; init; }
        public required Button DropBtn { get; init; }
        public required TextureRect IconRect { get; init; }
        public required Label CountLbl { get; init; }
        public required string KeyLabel { get; init; }
        public string? LastItemId;
        public int LastCount = -1;
    }

    private sealed class PartySlotView
    {
        public required PanelContainer Card { get; init; }
        public required Label NameLbl { get; init; }
        public required Control HpFill { get; init; }
        public required Control MpFill { get; init; }
        public string? MemberCharId;
        public string? MemberName;
        public string? MemberMapId;
        public float MemberX;
        public float MemberZ;
    }

    private sealed class QuestSlotView
    {
        public required PanelContainer Card { get; init; }
        public required VBoxContainer Box { get; init; }
    }

    private sealed class NavMedallionView
    {
        public required Button Btn { get; init; }
        public required Label Caption { get; init; }
        public required Label Badge { get; init; }
        public int LastBadge = -1;
    }

    private Control _modalHost = null!;
    private WuxiaModalBase? _activeModal;
    private PanelContainer _deathOverlay = null!;
    private PanelContainer _inviteBanner = null!;
    private Label _inviteLbl = null!;
    private double _cdRefreshAccum;
    private bool _chatDirty;
    private static StyleBoxFlat? _toastErrorStyle;
    private static StyleBoxFlat? _toastInfoStyle;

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
    public void OpenWorldMapModal() => OpenModal(new WorldMapModal(_session, (wx, wz) => _world.MoveToWorld(wx, wz), _world.NavigateToNpc));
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

        _tooltipCard = new WuxiaTooltipCard();
        AddChild(_tooltipCard);

        _potionMenu = new PopupMenu();
        _potionMenu.IdPressed += OnPotionMenuSelected;
        AddChild(_potionMenu);

        _world.OnHudMetrics += (x, z, fps) =>
        {
            var lp = _session.Self.Value is { } self && _world.EntityLayer.Players.TryGetValue(self.Id, out var pv) ? pv : null;
            _minimap.UpdateMetrics(_session.CurrentMapId, x, z, lp?.Yaw ?? 0f, fps, _world.FpsCapMode, _world.Waypoints);
        };
        _world.OnTargetChanged += (_, _) => RefreshTarget();
        _world.OnWaypointInteract += _ => OpenWorldMapModal();
        _world.OnClientNotice += PushToast;

        _session.Self.Subscribe(s => { RefreshSelf(s); _activeModal?.Refresh(); }).AddTo(_subs);
        _session.NpcDialogue.Subscribe(d =>
        {
            if (d is null) return;
            if (_activeModal is NpcModal current && current.NpcId == d.NpcId) current.Refresh();
            else OpenModal(new NpcModal(_session, () => OpenModal(new ForgeModal(_session)), OpenWorldMapModal));
        }).AddTo(_subs);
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
        _session.Mails.Subscribe(list =>
        {
            UpdateNavBadge("social", list?.Count(m => !m.Claimed) ?? 0);
            _activeModal?.Refresh();
        }).AddTo(_subs);
        _session.StallList.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.InspectedStall.Subscribe(_ => _activeModal?.Refresh()).AddTo(_subs);
        _session.InspectedPlayer.Subscribe(p => { if (p is not null) OpenModal(new PlayerInspectModal(_session)); }).AddTo(_subs);
        _session.PendingPartyInvite.Subscribe(inv =>
        {
            _inviteBanner.Visible = inv is not null;
            if (inv is not null) _inviteLbl.Text = $"{inv.InviterName} 邀请你加入队伍";
        }).AddTo(_subs);

        _session.OnNotice += HandleSessionNotice;
        _session.OnCombatEvent += HandleSessionCombatEvent;
        _session.OnChatMessage += HandleSessionChatMessage;
    }

    private void HandleSessionNotice(string lvl, string msg)
    {
        PushToast(lvl, msg);
        if (msg.Contains("拾取")) AudioManager.Instance?.PlaySfx("loot.ogg");
        else if (msg.Contains("购买") || msg.Contains("出售") || msg.Contains("购走")) AudioManager.Instance?.PlaySfx("trade.ogg");
    }

    private void HandleSessionCombatEvent(CombatEventDto ev)
    {
        var ts = DateTime.Now.ToString("HH:mm:ss");
        var selfId = _session.Self.Value?.Id;
        if (ev.Kind == CombatEventKind.Skill) AudioManager.Instance?.PlaySfx($"slash_{Random.Shared.Next(3)}.ogg");
        else if (ev.Kind == CombatEventKind.Damage)
        {
            AudioManager.Instance?.PlaySfx(ev.IsCrit ? "crit.ogg" : "hit.ogg");
            var skName = !string.IsNullOrEmpty(ev.SkillId) && GameDataCatalog.Shared.Skills.TryGetValue(ev.SkillId, out var skDef) ? $"（{skDef.Name}）" : "";
            if (ev.IsMiss)
                _combatLogs.Add($"[{ts}] [闪] {(ev.TargetId == selfId ? "你闪避了攻击" : "攻击被闪避")}{skName}");
            else if (ev.TargetId == selfId)
                _combatLogs.Add($"[{ts}] [受] 承受 {ev.Amount} 点伤害{skName}");
            else
                _combatLogs.Add($"[{ts}] [{(ev.IsCrit ? "暴" : "攻")}] 造成 {ev.Amount} 点伤害{skName}");
            if (_combatLogs.Count > 500) _combatLogs.RemoveAt(0);
            if (_chatTab == "combat") _chatDirty = true;
        }
        else if (ev.Kind == CombatEventKind.Heal)
        {
            AudioManager.Instance?.PlaySfx("heal.ogg");
            _combatLogs.Add($"[{ts}] [疗] 恢复 {ev.Amount} 点气血");
            if (_combatLogs.Count > 500) _combatLogs.RemoveAt(0);
            if (_chatTab == "combat") _chatDirty = true;
        }
        else if (ev.Kind == CombatEventKind.Death && !string.IsNullOrEmpty(ev.Label))
        {
            _combatLogs.Add($"[{ts}] [斩] 击败了 {ev.Label}");
            if (_combatLogs.Count > 500) _combatLogs.RemoveAt(0);
            if (_chatTab == "combat") _chatDirty = true;
        }
        else if (ev.Kind == CombatEventKind.Levelup) AudioManager.Instance?.PlaySfx("levelup.ogg");
    }

    private void HandleSessionChatMessage(ChatMessageDto msg)
    {
        _chatHistory.Add(msg);
        if (_chatHistory.Count > 80) _chatHistory.RemoveAt(0);
        RefreshChat();
    }

    public override void _Process(double delta)
    {
        _cdRefreshAccum += delta;
        if (_cdRefreshAccum >= 0.1)
        {
            _cdRefreshAccum = 0;
            if (_chatDirty)
            {
                _chatDirty = false;
                RefreshChat();
            }
            long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var self = _session.Self.Value;
            if (self is not null)
            {
                for (int i = 0; i < _skillSlots.Count; i++)
                {
                    var slot = _skillSlots[i];
                    var skId = slot.BoundSkillId;
                    bool onCd = !string.IsNullOrEmpty(skId) && self.Cooldowns.TryGetValue(skId, out var cdEnd) && cdEnd > nowMs;
                    if (onCd)
                    {
                        var cdEndVal = self.Cooldowns[skId!];
                        var txt = $"{(cdEndVal - nowMs) / 1000.0:F1}s";
                        if (txt != slot.LastCdText)
                        {
                            slot.LastCdText = txt;
                            slot.CdLbl.Text = txt;
                        }
                        if (!slot.LastOnCd)
                        {
                            slot.LastOnCd = true;
                            slot.CdLbl.Visible = true;
                            slot.Btn.Modulate = new Color(0.62f, 0.62f, 0.62f, 0.92f);
                        }
                    }
                    else if (slot.LastOnCd)
                    {
                        slot.LastOnCd = false;
                        slot.LastCdText = null;
                        slot.CdLbl.Visible = false;
                        slot.Btn.Modulate = Colors.White;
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
                if (_targetOuter.Visible) RefreshTarget();
            }
        }
    }

    private void PushToast(string level, string message)
    {
        var isErr = level == "error";
        _toastErrorStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(0.24f, 0.08f, 0.07f, 0.86f), WuxiaTheme.VermilionBright, 1, 8);
        _toastInfoStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(0.06f, 0.09f, 0.11f, 0.84f), new Color(WuxiaTheme.Gold, 0.65f), 1, 8);
        while (_toastBox.GetChildCount() >= 4)
        {
            var oldest = _toastBox.GetChild(0);
            _toastBox.RemoveChild(oldest);
            oldest.QueueFree();
        }

        var p = new PanelContainer { Modulate = new Color(1f, 1f, 1f, 0f) };
        p.AddThemeStyleboxOverride("panel", isErr ? _toastErrorStyle : _toastInfoStyle);
        var l = new Label { Text = message };
        l.AddThemeColorOverride("font_color", isErr ? Color.FromHtml("#ffd4ce") : WuxiaTheme.TextLight);
        l.AddThemeFontSizeOverride("font_size", 12);
        p.AddChild(l);
        _toastBox.AddChild(p);

        var enterTw = CreateTween().SetTrans(Tween.TransitionType.Cubic).SetEase(Tween.EaseType.Out);
        enterTw.TweenProperty(p, "modulate:a", 1f, 0.14);

        GetTree().CreateTimer(3.2).Timeout += () =>
        {
            if (!IsInsideTree() || !IsInstanceValid(p)) return;
            var exitTw = CreateTween();
            exitTw.TweenProperty(p, "modulate:a", 0f, 0.24);
            exitTw.TweenCallback(Callable.From(() => { if (IsInstanceValid(p)) p.QueueFree(); }));
        };
    }

    private void OpenModal(WuxiaModalBase modal)
    {
        _activeModal?.QueueFree();
        modal.Theme = WuxiaTheme.GetModalTheme();
        _activeModal = modal;
        modal.OnClosed += () => { if (_activeModal == modal) _activeModal = null; };
        _modalHost.AddChild(modal);
    }

    private void ToggleModal<T>(Func<T> factory) where T : WuxiaModalBase
    {
        if (_activeModal is T)
        {
            _activeModal.QueueFree();
            _activeModal = null;
            return;
        }
        OpenModal(factory());
    }

    private static (Control Fill, Control Trail, Label Lbl) AddAnchoredBarWithTrail(Control parent, Color color, int h)
    {
        var bg = new ColorRect { CustomMinimumSize = new Vector2(0, h), Color = new Color(0.10f, 0.08f, 0.06f, 0.72f), ClipContents = true };
        var trail = new ColorRect { Color = new Color(1f, 0.88f, 0.62f, 0.62f) };
        trail.SetAnchorsPreset(LayoutPreset.LeftWide);
        trail.AnchorRight = 1f;
        trail.OffsetLeft = trail.OffsetRight = trail.OffsetTop = trail.OffsetBottom = 0;
        bg.AddChild(trail);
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
        return (fill, trail, lbl);
    }

    private void SetBarWithTrail(Control fill, Control trail, Label lbl, long cur, long max, string prefix, ref float lastRatio)
    {
        float ratio = max > 0 ? Math.Clamp(cur / (float)max, 0f, 1f) : 0f;
        SetBarAnchor(fill, ratio);
        lbl.Text = string.IsNullOrEmpty(prefix) ? $"{cur}/{max}" : $"{prefix} {cur}/{max}";
        if (!IsInsideTree() || lastRatio < 0f || ratio >= lastRatio)
        {
            SetBarAnchor(trail, ratio);
        }
        else
        {
            var tw = CreateTween().SetTrans(Tween.TransitionType.Cubic).SetEase(Tween.EaseType.Out);
            tw.TweenProperty(trail, "anchor_right", ratio, 0.36);
        }
        lastRatio = ratio;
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

    public override void _ExitTree()
    {
        _session.OnNotice -= HandleSessionNotice;
        _session.OnCombatEvent -= HandleSessionCombatEvent;
        _session.OnChatMessage -= HandleSessionChatMessage;
        _subs.Dispose();
    }
}
