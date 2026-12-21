using Godot;
using InkSnow.Client.Ui.Modals;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Math;

namespace InkSnow.Client.Ui;

public sealed partial class GameHud
{
    private void BuildTopLeft()
    {
        var vb = new VBoxContainer { Position = new Vector2(12, 12), MouseFilter = MouseFilterEnum.Ignore };
        vb.AddThemeConstantOverride("separation", 6);
        AddChild(vb);

        var wrap = new Control { CustomMinimumSize = new Vector2(346, 134), MouseFilter = MouseFilterEnum.Ignore };
        vb.AddChild(wrap);

        // Right translucent pine-soot glass plate extending under portrait
        var plate = new PanelContainer { Position = new Vector2(44, 6), CustomMinimumSize = new Vector2(292, 0), MouseFilter = MouseFilterEnum.Stop };
        var ps = (StyleBoxFlat)WuxiaTheme.MakeHudGlassPanelStyle(10, strongBorder: true).Duplicate();
        ps.ContentMarginLeft = 48; ps.ContentMarginRight = 14; ps.ContentMarginTop = 7; ps.ContentMarginBottom = 7;
        plate.AddThemeStyleboxOverride("panel", ps);
        wrap.AddChild(plate);

        var info = new VBoxContainer();
        info.AddThemeConstantOverride("separation", 2);
        plate.AddChild(info);

        var nameRow = new HBoxContainer();
        nameRow.AddThemeConstantOverride("separation", 6);
        _selfNameLbl = WuxiaTheme.MakeTitleLabel("侠客", 15, WuxiaTheme.TextLight);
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
        _selfMetaLbl.AddThemeColorOverride("font_color", WuxiaTheme.TextMuted);
        _selfGoldLbl = new Label { Text = "0 两" };
        _selfGoldLbl.AddThemeFontSizeOverride("font_size", 10);
        _selfGoldLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
        metaRow.AddChild(_selfMetaLbl);
        metaRow.AddChild(_selfGoldLbl);
        info.AddChild(metaRow);

        (_selfHpFill, _selfHpTrail, _selfHpLbl) = AddAnchoredBarWithTrail(info, Color.FromHtml("#c84333"), 16);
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
        WuxiaTheme.StyleLacquerButton(_pkBtn);
        _pkBtn.Pressed += () => _session.Send(PacketType.TogglePkMode, new BoolTogglePacket { Enabled = !(_session.Self.Value?.PkMode ?? false) });
        var autoCfgBtn = new Button { Text = "挂机设置" };
        autoCfgBtn.AddThemeFontSizeOverride("font_size", 10);
        WuxiaTheme.StyleLacquerButton(autoCfgBtn);
        autoCfgBtn.Pressed += () => OpenModal(new AutoHuntSettingsModal(_session));
        _autoHuntBtn = new Button { Text = "挂机" };
        _autoHuntBtn.AddThemeFontSizeOverride("font_size", 10);
        WuxiaTheme.StyleLacquerButton(_autoHuntBtn);
        _autoHuntBtn.Pressed += _world.ToggleHunt;
        pillRow.AddChild(_pkBtn); pillRow.AddChild(autoCfgBtn); pillRow.AddChild(_autoHuntBtn);
        vb.AddChild(pillRow);

        _partyHudCard = new PanelContainer { Visible = false, CustomMinimumSize = new Vector2(246, 0), MouseFilter = MouseFilterEnum.Stop };
        _partyHudCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeHudGlassPanelStyle(8));
        _partyHudList = new VBoxContainer();
        _partyHudList.AddThemeConstantOverride("separation", 4);
        for (int i = 0; i < _partySlots.Length; i++)
        {
            var card = new PanelContainer { Visible = false };
            var cs = WuxiaTheme.MakePaperButtonStyle(new Color(0.08f, 0.12f, 0.14f, 0.65f), new Color(WuxiaTheme.Gold, 0.25f), 1, 6);
            cs.ContentMarginLeft = 6; cs.ContentMarginRight = 6; cs.ContentMarginTop = 4; cs.ContentMarginBottom = 4;
            card.AddThemeStyleboxOverride("panel", cs);
            var mvb = new VBoxContainer();
            mvb.AddThemeConstantOverride("separation", 2);

            var top = new HBoxContainer();
            top.AddThemeConstantOverride("separation", 3);
            var nameLbl = new Label { SizeFlagsHorizontal = SizeFlags.ExpandFill };
            nameLbl.AddThemeFontSizeOverride("font_size", 10);
            nameLbl.AddThemeColorOverride("font_color", WuxiaTheme.TextLight);
            top.AddChild(nameLbl);

            var hpBg = new ColorRect { CustomMinimumSize = new Vector2(0, 4), Color = new Color(0.10f, 0.08f, 0.06f, 0.78f), ClipContents = true };
            var hpFill = new ColorRect { Color = Color.FromHtml("#c84333") };
            hpFill.SetAnchorsPreset(LayoutPreset.LeftWide);
            hpFill.AnchorRight = 1f;
            hpFill.OffsetLeft = hpFill.OffsetRight = hpFill.OffsetTop = hpFill.OffsetBottom = 0;
            hpBg.AddChild(hpFill);

            var mpBg = new ColorRect { CustomMinimumSize = new Vector2(0, 3), Color = new Color(0.10f, 0.08f, 0.06f, 0.78f), ClipContents = true };
            var mpFill = new ColorRect { Color = Color.FromHtml("#3a8fb0") };
            mpFill.SetAnchorsPreset(LayoutPreset.LeftWide);
            mpFill.AnchorRight = 1f;
            mpFill.OffsetLeft = mpFill.OffsetRight = mpFill.OffsetTop = mpFill.OffsetBottom = 0;
            mpBg.AddChild(mpFill);

            var slot = new PartySlotView
            {
                Card = card,
                NameLbl = nameLbl,
                HpFill = hpFill,
                MpFill = mpFill,
            };
            _partySlots[i] = slot;

            var navBtn = new Button { Text = "寻", TooltipText = "同图寻路至队友", CustomMinimumSize = new Vector2(20, 18) };
            navBtn.AddThemeFontSizeOverride("font_size", 9);
            WuxiaTheme.StyleLacquerButton(navBtn);
            navBtn.Pressed += () =>
            {
                if (slot.MemberMapId == _session.CurrentMapId) _world.MoveToWorld(slot.MemberX, slot.MemberZ);
                else PushToast("info", "队友不在当前地图");
            };
            var inspBtn = new Button { Text = "查", TooltipText = "查看侠客档案", CustomMinimumSize = new Vector2(20, 18) };
            inspBtn.AddThemeFontSizeOverride("font_size", 9);
            WuxiaTheme.StyleLacquerButton(inspBtn);
            inspBtn.Pressed += () =>
            {
                if (!string.IsNullOrEmpty(slot.MemberCharId)) _session.Send(PacketType.InspectPlayer, new StringIdPacket { Id = slot.MemberCharId });
            };
            var chatBtn = new Button { Text = "聊", TooltipText = "私聊", CustomMinimumSize = new Vector2(20, 18) };
            chatBtn.AddThemeFontSizeOverride("font_size", 9);
            WuxiaTheme.StyleLacquerButton(chatBtn);
            chatBtn.Pressed += () =>
            {
                if (!string.IsNullOrEmpty(slot.MemberName)) { _chatInput.Text = $"/w {slot.MemberName} "; _chatInput.GrabFocus(); }
            };
            top.AddChild(navBtn); top.AddChild(inspBtn); top.AddChild(chatBtn);
            mvb.AddChild(top);
            mvb.AddChild(hpBg);
            mvb.AddChild(mpBg);

            card.AddChild(mvb);
            _partyHudList.AddChild(card);
        }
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
        _targetPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeHudGlassPanelStyle(6, strongBorder: true));
        var tvb = new VBoxContainer();
        tvb.AddThemeConstantOverride("separation", 4);
        var th = new HBoxContainer();
        th.AddThemeConstantOverride("separation", 6);
        _targetSealLbl = new Label { Text = "被动" };
        _targetSealLbl.AddThemeFontSizeOverride("font_size", 10);
        _targetSealLbl.AddThemeColorOverride("font_color", Colors.White);
        _targetSealLbl.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.Celadon, WuxiaTheme.CeladonDeep, 1, 4));
        _targetNameLbl = WuxiaTheme.MakeTitleLabel("", 13, WuxiaTheme.TextLight);
        _targetNameLbl.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _targetLvLbl = new Label { Text = "Lv.1" };
        _targetLvLbl.AddThemeFontSizeOverride("font_size", 11);
        _targetLvLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
        var clrBtn = new Button { Text = "✕", CustomMinimumSize = new Vector2(20, 20), TooltipText = "取消选中 (Esc)" };
        clrBtn.AddThemeFontSizeOverride("font_size", 9);
        WuxiaTheme.StyleLacquerButton(clrBtn);
        clrBtn.Pressed += _world.ClearTargetAndActions;
        th.AddChild(_targetSealLbl); th.AddChild(_targetNameLbl); th.AddChild(_targetLvLbl); th.AddChild(clrBtn);
        tvb.AddChild(th);
        (_targetHpFill, _targetHpTrail, _targetHpLbl) = AddAnchoredBarWithTrail(tvb, Color.FromHtml("#c84333"), 16);
        _targetPanel.AddChild(tvb);
        _targetOuter.AddChild(lRoller); _targetOuter.AddChild(_targetPanel); _targetOuter.AddChild(rRoller);
        anchor.AddChild(_targetOuter);

        _targetActions = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, Visible = false };
        _targetActions.AddThemeConstantOverride("separation", 6);
        var inspBtn = new Button { Text = "查看" };
        inspBtn.Pressed += () => { if (!string.IsNullOrEmpty(_targetPlayerCharId)) _session.Send(PacketType.InspectPlayer, new StringIdPacket { Id = _targetPlayerCharId }); };
        var invBtn = new Button { Text = "组队" };
        invBtn.Pressed += () => { if (!string.IsNullOrEmpty(_targetPlayerCharId)) _session.Send(PacketType.PartyInvite, new StringIdPacket { Id = _targetPlayerCharId }); };
        var frBtn = new Button { Text = "加好友" };
        frBtn.Pressed += () => { if (!string.IsNullOrEmpty(_targetPlayerName)) _session.Send(PacketType.FriendAdd, new StringIdPacket { Id = _targetPlayerName }); };
        var whBtn = new Button { Text = "私聊" };
        whBtn.Pressed += () => { if (!string.IsNullOrEmpty(_targetPlayerName)) { _chatInput.Text = $"/w {_targetPlayerName} "; _chatInput.GrabFocus(); } };
        _targetActions.AddChild(inspBtn); _targetActions.AddChild(invBtn); _targetActions.AddChild(frBtn); _targetActions.AddChild(whBtn);
        anchor.AddChild(_targetActions);

        _targetThreatLbl = new Label { Visible = false, HorizontalAlignment = HorizontalAlignment.Center };
        _targetThreatLbl.AddThemeFontSizeOverride("font_size", 10);
        _targetThreatLbl.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(Color.FromHtml("#f9e1dd"), WuxiaTheme.Vermilion, 1, 6));
        _targetThreatLbl.AddThemeColorOverride("font_color", Color.FromHtml("#942018"));
        anchor.AddChild(_targetThreatLbl);

        _castPanel = new PanelContainer { Visible = false, CustomMinimumSize = new Vector2(248, 0), MouseFilter = MouseFilterEnum.Ignore };
        _castPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeHudGlassPanelStyle(12, strongBorder: true));
        var cvb = new VBoxContainer();
        _castLbl = new Label { Text = "", HorizontalAlignment = HorizontalAlignment.Center };
        _castLbl.AddThemeFontSizeOverride("font_size", 11);
        _castLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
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
        _questCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeHudGlassPanelStyle(8));
        var qVb = new VBoxContainer();
        qVb.AddThemeConstantOverride("separation", 4);
        var qHead = new HBoxContainer();
        qHead.AddChild(WuxiaTheme.MakeTitleLabel("江湖任务", 13, WuxiaTheme.GoldSoft));
        var qDet = new Button { Text = "详情(L)", SizeFlagsHorizontal = SizeFlags.ShrinkEnd };
        qDet.AddThemeFontSizeOverride("font_size", 10);
        WuxiaTheme.StyleLacquerButton(qDet);
        qDet.Pressed += () => OpenModal(new QuestModal(_session, _world.NavigateToNpc));
        qHead.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        qHead.AddChild(qDet);
        qVb.AddChild(qHead);
        _questTracker = new VBoxContainer();
        _questTracker.AddThemeConstantOverride("separation", 4);
        for (int i = 0; i < _questSlots.Length; i++)
        {
            var card = new PanelContainer { Visible = false };
            var cs = WuxiaTheme.MakePaperButtonStyle(new Color(0.08f, 0.12f, 0.14f, 0.65f), new Color(WuxiaTheme.Gold, 0.30f), 1, 6);
            cs.ContentMarginLeft = 7; cs.ContentMarginRight = 7; cs.ContentMarginTop = 5; cs.ContentMarginBottom = 5;
            card.AddThemeStyleboxOverride("panel", cs);
            var box = new VBoxContainer();
            box.AddThemeConstantOverride("separation", 2);
            card.AddChild(box);
            _questSlots[i] = new QuestSlotView { Card = card, Box = box };
            _questTracker.AddChild(card);
        }
        qVb.AddChild(_questTracker);
        _questCard.AddChild(qVb);
        vb.AddChild(_questCard);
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

        var portraitKey = $"{s.Sect}_{s.Gender}";
        if (portraitKey != _lastPortraitKey)
        {
            _lastPortraitKey = portraitKey;
            _selfPortrait.Texture = IsoAssetRegistry.Shared.GetPortraitTexture(s.Sect, s.Gender);
        }
        if (s.Name != _lastSelfName)
        {
            _lastSelfName = s.Name;
            _selfNameLbl.Text = s.Name;
        }
        var title = string.IsNullOrEmpty(s.ActiveTitle) ? "初涉江湖" : s.ActiveTitle;
        if (title != _lastSelfTitle)
        {
            _lastSelfTitle = title;
            _selfTitleLbl.Text = title;
        }
        var sectName = GameDataCatalog.Shared.SectLabels.GetValueOrDefault(s.Sect, s.Sect);
        var facName = GameDataCatalog.Shared.FactionLabels.GetValueOrDefault(s.Faction, s.Faction);
        var meta = $"{sectName} · {s.JobTier}转 · {facName}";
        if (meta != _lastSelfMeta)
        {
            _lastSelfMeta = meta;
            _selfMetaLbl.Text = meta;
        }
        if (s.Gold != _lastSelfGold)
        {
            _lastSelfGold = s.Gold;
            _selfGoldLbl.Text = $"{s.Gold:N0} 两";
        }
        if (s.Level != _lastSelfLv)
        {
            _lastSelfLv = s.Level;
            _selfLvLbl.Text = s.Level.ToString();
        }

        if (s.Hp != _lastSelfHp || s.MaxHp != _lastSelfMaxHp)
        {
            _lastSelfHp = s.Hp; _lastSelfMaxHp = s.MaxHp;
            SetBarWithTrail(_selfHpFill, _selfHpTrail, _selfHpLbl, s.Hp, s.MaxHp, "气血", ref _lastSelfHpRatio);
        }
        if (s.Mp != _lastSelfMp || s.MaxMp != _lastSelfMaxMp)
        {
            _lastSelfMp = s.Mp; _lastSelfMaxMp = s.MaxMp;
            SetBar(_selfMpFill, _selfMpLbl, s.Mp, s.MaxMp, "内力");
        }
        if (s.Rage != _lastSelfRage || s.IsRageActive != _lastSelfRageActive)
        {
            _lastSelfRage = s.Rage; _lastSelfRageActive = s.IsRageActive;
            SetBar(_selfRageFill, _selfRageLbl, s.Rage, 100, s.IsRageActive ? "怒气·爆发" : "怒气");
            _rageArc.Ratio = Math.Clamp(s.Rage / 100f, 0f, 1f);
            _rageArc.Active = s.IsRageActive;
            _rageArc.QueueRedraw();
        }
        float expPct = s.ExpToNext > 0 ? Math.Clamp(s.Exp / (float)s.ExpToNext, 0f, 1f) : 1f;
        if (MathF.Abs(expPct - _lastExpPct) > 0.0005f)
        {
            _lastExpPct = expPct;
            SetBarAnchor(_selfExpFill, expPct);
            _selfExpLbl.Text = $"修为 {expPct * 100f:F1}%";
        }

        if (!_deathOverlayInit || s.PkMode != _lastPkMode)
        {
            _lastPkMode = s.PkMode;
            _pkBtn.Text = s.PkMode ? "PK中" : "和平";
            if (s.PkMode) WuxiaTheme.StyleDangerButton(_pkBtn);
            else WuxiaTheme.StyleLacquerButton(_pkBtn);
        }
        if (!_deathOverlayInit || s.AutoSettings.Enabled != _lastAutoEnabled)
        {
            _lastAutoEnabled = s.AutoSettings.Enabled;
            _autoHuntBtn.Text = s.AutoSettings.Enabled ? "挂机中" : "挂机";
            if (s.AutoSettings.Enabled) WuxiaTheme.StyleGoldButton(_autoHuntBtn);
            else WuxiaTheme.StyleLacquerButton(_autoHuntBtn);
        }
        bool isDead = s.Hp <= 0;
        if (!_deathOverlayInit || isDead != _lastIsDead)
        {
            _deathOverlayInit = true;
            _lastIsDead = isDead;
            _deathOverlay.Visible = isDead;
        }

        // 队伍列表固定 6 槽复用（含气血/内力条与寻路/查看/私聊快捷钮）
        bool hasParty = s.Party is not null;
        if (_partyHudCard.Visible != hasParty) _partyHudCard.Visible = hasParty;
        if (hasParty)
        {
            var members = s.Party!.Members;
            for (int i = 0; i < _partySlots.Length; i++)
            {
                var pv = _partySlots[i];
                if (i < members.Count)
                {
                    var m = members[i];
                    pv.MemberCharId = m.CharacterId;
                    pv.MemberName = m.Name;
                    pv.MemberMapId = m.MapId;
                    pv.MemberX = m.X;
                    pv.MemberZ = m.Z;
                    var txt = $"{(m.IsLeader ? "★ " : "")}{m.Name} Lv.{m.Level}";
                    if (pv.NameLbl.Text != txt) pv.NameLbl.Text = txt;
                    SetBarAnchor(pv.HpFill, m.MaxHp > 0 ? Math.Clamp(m.Hp / (float)m.MaxHp, 0f, 1f) : 0f);
                    SetBarAnchor(pv.MpFill, m.MaxMp > 0 ? Math.Clamp(m.Mp / (float)m.MaxMp, 0f, 1f) : 0f);
                    if (!pv.Card.Visible) pv.Card.Visible = true;
                }
                else if (pv.Card.Visible) pv.Card.Visible = false;
            }
        }

        // 任务追踪（展开子目标进度与点击寻路，指纹节流避免高频重建）
        RefreshQuestTracker(s);

        // 右下角导航红点与起舞状态同步
        int readyQuestCount = 0;
        for (int i = 0; i < s.Quests.Count; i++)
            if (s.Quests[i].Status == QuestStatus.Ready) readyQuestCount++;
        UpdateNavBadge("quest", readyQuestCount);
        UpdateNavBadge("qigong", s.QigongPoints);
        UpdateNavBadge("paragon", s.ParagonPoints);
        if (_navBadges.TryGetValue("dance", out var danceNav) && danceNav.LastBadge != (s.IsDancing ? 1 : 0))
        {
            danceNav.LastBadge = s.IsDancing ? 1 : 0;
            var cap = s.IsDancing ? "停舞" : "起舞";
            if (_lastDanceLabel != cap) { _lastDanceLabel = cap; danceNav.Caption.Text = cap; }
            if (_lastDanceActive != s.IsDancing)
            {
                _lastDanceActive = s.IsDancing;
                if (s.IsDancing) WuxiaTheme.StyleGoldButton(danceNav.Btn);
                else
                {
                    var bg = new Color(0.08f, 0.13f, 0.15f, 0.86f);
                    danceNav.Btn.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(bg, new Color(WuxiaTheme.Gold, 0.65f), 1, 19));
                    danceNav.Btn.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
                }
            }
        }

        // 动作条槽位差量更新（0 QueueFree、0 new Button）
        for (int i = 0; i < _skillSlots.Count; i++)
        {
            var skId = i < s.Hotbar.Slots.Count ? s.Hotbar.Slots[i] : null;
            UpdateSkillSlot(_skillSlots[i], skId, s.Faction);
        }

        UpdateUtilSlot(_meditateSlot, s.IsMeditating);
        UpdateUtilSlot(_recallSlot, s.ActiveCast?.Kind == ActiveCastKind.Recall);
        var qgIconId = GameDataCatalog.Shared.GetQinggongSkillForSect(s.Sect) ?? "blade_taxue_qinggong";
        UpdateUtilSlot(_qinggongSlot, s.IsQinggongActive, qgIconId);
        UpdateUtilSlot(_pickupSlot, _world.GetNearestLootId() is not null);

        var mpId = !string.IsNullOrEmpty(s.Hotbar.MpPotionItemId) ? s.Hotbar.MpPotionItemId! : ItemIds.MpPotionSmall;
        var hpId = !string.IsNullOrEmpty(s.Hotbar.HpPotionItemId) ? s.Hotbar.HpPotionItemId! : ItemIds.HpPotionSmall;
        int mpCnt = 0, hpCnt = 0;
        for (int i = 0; i < s.Inventory.Count; i++)
        {
            var it = s.Inventory[i];
            if (it.Locked) continue;
            if (it.ItemId == mpId) mpCnt += it.Quantity;
            else if (it.ItemId == hpId) hpCnt += it.Quantity;
        }
        UpdatePotionSlot(_mpPotionSlot, mpId, mpCnt);
        UpdatePotionSlot(_hpPotionSlot, hpId, hpCnt);

        RefreshTarget();
    }

    private void RefreshTarget()
    {
        var st = _world.SelectedTarget;
        if (st is null)
        {
            if (_targetOuter.Visible) _targetOuter.Visible = false;
            if (_targetActions.Visible) _targetActions.Visible = false;
            if (_targetThreatLbl.Visible) _targetThreatLbl.Visible = false;
            return;
        }
        if (_targetActions.Visible) _targetActions.Visible = false;
        if (_targetThreatLbl.Visible) _targetThreatLbl.Visible = false;
        var selfLv = _session.Self.Value?.Level ?? 1;

        if (st.Value.Kind == "monster" && _world.EntityLayer.Monsters.TryGetValue(st.Value.Id, out var m))
        {
            _targetOuter.Visible = true;
            var sealKey = m.IsBoss ? "boss" : m.IsAggressive ? "aggro" : "passive";
            _targetSealLbl.Text = m.IsBoss ? "首领" : m.IsAggressive ? "主动" : "被动";
            ApplyTargetSealColor(sealKey);
            _targetNameLbl.Text = m.BaseName;
            var tpl = GameDataCatalog.Shared.Monsters.GetValueOrDefault(m.TemplateId);
            int mLv = tpl?.Level ?? 1;
            _targetLvLbl.Text = $"Lv.{mLv}";
            SetBarWithTrail(_targetHpFill, _targetHpTrail, _targetHpLbl, m.Hp, m.MaxHp, "气血", ref _lastTargetHpRatio);
            int delta = mLv - selfLv;
            if (delta > GameConstants.ZeroRewardLevelDelta) { _targetThreatLbl.Text = $"境界压制（高出 {delta} 级）· 越级挑战，注意补给"; _targetThreatLbl.Visible = true; }
            else if (GameFormulas.IsZeroRewardDelta(selfLv, mLv)) { _targetThreatLbl.Text = $"等级过低（低出 {Math.Abs(delta)} 级）· 击杀无经验与掉落"; _targetThreatLbl.Visible = true; }
        }
        else if (st.Value.Kind == "npc" && _world.EntityLayer.Npcs.TryGetValue(st.Value.Id, out var n))
        {
            _targetOuter.Visible = true;
            _targetSealLbl.Text = "江湖";
            ApplyTargetSealColor("npc");
            _targetNameLbl.Text = $"{n.Def.Name} ({n.Def.Title})";
            _targetLvLbl.Text = "NPC";
            SetBarWithTrail(_targetHpFill, _targetHpTrail, _targetHpLbl, 1, 1, "气血", ref _lastTargetHpRatio);
        }
        else if (st.Value.Kind == "player" && _world.EntityLayer.Players.TryGetValue(st.Value.Id, out var p))
        {
            _targetOuter.Visible = true;
            _targetSealLbl.Text = "侠客";
            ApplyTargetSealColor("player");
            _targetNameLbl.Text = p.DisplayName;
            _targetLvLbl.Text = "";
            SetBarWithTrail(_targetHpFill, _targetHpTrail, _targetHpLbl, 1, 1, "气血", ref _lastTargetHpRatio);
            _targetPlayerCharId = p.CharId;
            _targetPlayerName = p.DisplayName;
            _targetActions.Visible = true;
        }
        else _targetOuter.Visible = false;
    }

    private void RefreshQuestTracker(PlayerSelfSnapshot s)
    {
        var fp = new HashCode();
        fp.Add(s.MapId, StringComparer.Ordinal);
        fp.Add(s.Level);
        fp.Add(s.JobTier);
        foreach (var q in s.Quests) { fp.Add(q.QuestId); fp.Add(q.Status); }
        int activeCount = 0;
        for (int i = 0; i < s.Quests.Count && activeCount < _questSlots.Length; i++)
        {
            var qp = s.Quests[i];
            if (qp.Status is not (QuestStatus.Active or QuestStatus.Ready)) continue;
            fp.Add(qp.QuestId, StringComparer.Ordinal);
            fp.Add(qp.Status);
            foreach (var kv in qp.Progress)
            {
                fp.Add(kv.Key, StringComparer.Ordinal);
                fp.Add(kv.Value);
            }
            activeCount++;
        }
        int hash = fp.ToHashCode();
        if (_hasQuestTrackerFp && hash == _lastQuestTrackerFp) return;
        _hasQuestTrackerFp = true;
        _lastQuestTrackerFp = hash;

        int qSlotIdx = 0;
        for (int i = 0; i < s.Quests.Count && qSlotIdx < _questSlots.Length; i++)
        {
            var qp = s.Quests[i];
            if (qp.Status is not (QuestStatus.Active or QuestStatus.Ready)) continue;
            if (!GameDataCatalog.Shared.Quests.TryGetValue(qp.QuestId, out var qd)) continue;

            var slot = _questSlots[qSlotIdx++];
            foreach (var c in slot.Box.GetChildren()) c.QueueFree();

            bool ready = qp.Status == QuestStatus.Ready;
            var head = new HBoxContainer();
            head.AddThemeConstantOverride("separation", 4);
            var titleBtn = new Button
            {
                Text = $"[{qd.Code}] {qd.Title}",
                Alignment = HorizontalAlignment.Left,
                SizeFlagsHorizontal = SizeFlags.ExpandFill,
                Flat = true,
                MouseDefaultCursorShape = CursorShape.PointingHand,
            };
            titleBtn.AddThemeFontSizeOverride("font_size", 11);
            titleBtn.AddThemeColorOverride("font_color", ready ? Color.FromHtml("#7de3a6") : WuxiaTheme.GoldSoft);
            var npcTarget = ready ? qd.TurnInFor(qp, s.Faction) : qd.GiverNpcId;
            titleBtn.Pressed += () => _world.NavigateToNpc(npcTarget);
            head.AddChild(titleBtn);

            if (ready)
            {
                var turnInBtn = new Button { Text = "去交付", MouseDefaultCursorShape = CursorShape.PointingHand };
                turnInBtn.AddThemeFontSizeOverride("font_size", 9);
                WuxiaTheme.StylePrimaryButton(turnInBtn, WuxiaTheme.Celadon);
                turnInBtn.Pressed += () => _world.NavigateToNpc(npcTarget);
                head.AddChild(turnInBtn);
            }
            slot.Box.AddChild(head);

            for (int oi = 0; oi < qd.Objectives.Count; oi++)
            {
                var obj = qd.Objectives[oi];
                int cur = qp.Progress.TryGetValue(oi.ToString(), out var pv) ? pv : 0;
                bool done = cur >= obj.Required;

                var oRow = new HBoxContainer();
                oRow.AddThemeConstantOverride("separation", 4);
                var oLbl = new Label
                {
                    Text = $"· {obj.Label}：{cur}/{obj.Required}",
                    SizeFlagsHorizontal = SizeFlags.ExpandFill,
                    AutowrapMode = TextServer.AutowrapMode.Word,
                };
                oLbl.AddThemeFontSizeOverride("font_size", 10);
                oLbl.AddThemeColorOverride("font_color", done ? Color.FromHtml("#7de3a6") : WuxiaTheme.TextLight);
                oRow.AddChild(oLbl);

                if (!done)
                {
                    var navBtn = new Button
                    {
                        Text = "寻路",
                        Flat = true,
                        MouseDefaultCursorShape = CursorShape.PointingHand,
                    };
                    navBtn.AddThemeFontSizeOverride("font_size", 9);
                    navBtn.AddThemeColorOverride("font_color", Color.FromHtml("#7dd3fc"));
                    var capturedObj = obj;
                    var capturedQd = qd;
                    navBtn.Pressed += () => NavigateQuestObjective(s.MapId, capturedObj, capturedQd);
                    oRow.AddChild(navBtn);
                }
                slot.Box.AddChild(oRow);
            }

            if (!slot.Card.Visible) slot.Card.Visible = true;
        }

        var cat = GameDataCatalog.Shared;
        if (qSlotIdx < _questSlots.Length)
        {
            var next = cat.QuestOrder.Select(id => cat.Quests[id]).FirstOrDefault(q =>
                q.Category is "main" or "transfer" && s.Level >= q.MinLevel && s.JobTier >= q.RequiredJobTier &&
                cat.NpcsById.TryGetValue(q.GiverNpcId, out var npc) && npc.MapId == s.MapId &&
                !s.Quests.Any(t => t.QuestId == q.Id) &&
                (string.IsNullOrEmpty(q.PrereqQuestId) || s.Quests.Any(t => t.QuestId == q.PrereqQuestId && t.Status == QuestStatus.Completed)));
            if (next is not null)
            {
                var slot = _questSlots[qSlotIdx++];
                foreach (var c in slot.Box.GetChildren()) c.QueueFree();
                var btn = new Button { Text = $"可接 · {next.Title} › {cat.NpcsById[next.GiverNpcId].Name}", TooltipText = next.Description };
                btn.AddThemeFontSizeOverride("font_size", 11);
                WuxiaTheme.StyleGoldButton(btn);
                btn.Pressed += () => _world.NavigateToNpc(next.GiverNpcId);
                slot.Box.AddChild(btn);
                slot.Card.Visible = true;
            }
        }
        bool hasQuest = qSlotIdx > 0;
        if (_questCard.Visible != hasQuest) _questCard.Visible = hasQuest;
        for (int i = qSlotIdx; i < _questSlots.Length; i++)
            if (_questSlots[i].Card.Visible) _questSlots[i].Card.Visible = false;
    }

    internal void NavigateQuestObjective(string currentMapId, QuestObjectiveDef obj, QuestDef qd)
    {
        if (obj.Type == QuestObjectiveType.Talk && !string.IsNullOrEmpty(obj.TargetId))
        {
            _world.NavigateToNpc(obj.TargetId);
            return;
        }
        if (obj.Type is QuestObjectiveType.Faction or QuestObjectiveType.Enhance)
        {
            _world.NavigateToNpc(qd.GiverNpcId);
            return;
        }
        var cat = GameDataCatalog.Shared;
        var pos = _world.GetSelfPosition();
        var self = _session.Self.Value;
        var grid = _world.MapRenderer.NavGrid;
        double best = double.PositiveInfinity;
        SpawnZoneDef? chosen = null;
        foreach (var zone in cat.GetSpawnZonesForMap(currentMapId))
        {
            if (!cat.Monsters.TryGetValue(zone.MonsterId, out var monster)) continue;
            if (obj.Type == QuestObjectiveType.Collect)
            {
                if (!monster.Drops.Any(drop => drop.ItemId == obj.TargetId || drop.ItemPool?.Contains(obj.TargetId!) == true)) continue;
            }
            else if (obj.TargetId?.EndsWith("_any", StringComparison.Ordinal) == true)
            {
                if (cat.NpcsById[qd.GiverNpcId].MapId != currentMapId || monster.IsBoss ||
                    GameFormulas.IsZeroRewardDelta(self?.Level ?? 1, monster.Level)) continue;
            }
            else if (zone.MonsterId != obj.TargetId) continue;
            var x = (zone.XMin + zone.XMax) / 2;
            var z = (zone.ZMin + zone.ZMax) / 2;
            double cost = 0, px = pos.X, pz = pos.Z;
            if (grid is not null)
            {
                var path = grid.FindPath(px, pz, x, z);
                if (path.Count == 0) continue;
                foreach (var point in path)
                {
                    cost += IsoProjection.Distance2D(px, pz, point.X, point.Z);
                    px = point.X;
                    pz = point.Z;
                }
            }
            cost += IsoProjection.Distance2D(px, pz, x, z);
            if (cost < best) { best = cost; chosen = zone; }
        }
        if (chosen is null) { PushToast("info", "本图没有对应猎场，请查看任务卷宗或舆图"); return; }
        _world.MoveToWorld((chosen.XMin + chosen.XMax) / 2, (chosen.ZMin + chosen.ZMax) / 2);
        PushToast("info", $"前往{chosen.Name}，约 {best:F0} 米");
    }

    private void ApplyTargetSealColor(string sealKey)
    {
        if (sealKey == _lastTargetSealKey) return;
        _lastTargetSealKey = sealKey;
        var (bg, border) = sealKey switch
        {
            "boss" => (WuxiaTheme.Brass, WuxiaTheme.GoldSoft),
            "aggro" => (WuxiaTheme.Vermilion, WuxiaTheme.VermilionBright),
            "passive" => (Color.FromHtml("#9d7921"), WuxiaTheme.GoldSoft),
            "player" => (WuxiaTheme.Azure, Color.FromHtml("#7dd3fc")),
            _ => (WuxiaTheme.Celadon, WuxiaTheme.CeladonSoft),
        };
        _targetSealLbl.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(bg, border, 1, 4));
    }
}
