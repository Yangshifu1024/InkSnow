using Godot;
using InkSnow.Client.Ui.Modals;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui;

public sealed partial class GameHud
{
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
        var activeQ = s.Quests.Where(q => q.Status is QuestStatus.Active or QuestStatus.Ready).Take(3).ToList();
        _questCard.Visible = activeQ.Count > 0;
        foreach (var qp in activeQ)
        {
            if (!GameDataCatalog.Shared.Quests.TryGetValue(qp.QuestId, out var qd)) continue;
            var btn = new Button
            {
                Text = $"[{qd.Code}] {qd.Title}{(qp.Status == QuestStatus.Ready ? "（可交）" : "")}",
                Alignment = HorizontalAlignment.Left,
            };
            btn.AddThemeFontSizeOverride("font_size", 11);
            btn.Pressed += () => _world.NavigateToNpc(qp.Status == QuestStatus.Ready ? qd.TurnInNpcId : qd.GiverNpcId);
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
        AddUtilButton("X", "回城", () => { _world.CancelMovementForRecall(); _session.SendEmpty(PacketType.StartRecall); }, s.ActiveCast?.Kind == ActiveCastKind.Recall);

        var mpId = !string.IsNullOrEmpty(s.Hotbar.MpPotionItemId) ? s.Hotbar.MpPotionItemId! : ItemIds.MpPotionSmall;
        var hpId = !string.IsNullOrEmpty(s.Hotbar.HpPotionItemId) ? s.Hotbar.HpPotionItemId! : ItemIds.HpPotionSmall;
        int mpCnt = s.Inventory.Where(x => x.ItemId == mpId).Sum(x => x.Quantity);
        int hpCnt = s.Inventory.Where(x => x.ItemId == hpId).Sum(x => x.Quantity);
        AddPotionSlot("C", mpId, mpCnt, Color.FromHtml("#9de1f5"), () => UsePotionById(mpId));
        AddPotionSlot("V", hpId, hpCnt, Color.FromHtml("#f8b4aa"), () => UsePotionById(hpId));

        _utilRow.AddChild(new VSeparator());
        AddUtilButton("Q", "轻功", () => _session.Send(PacketType.ToggleQinggong, new BoolTogglePacket { Enabled = !s.IsQinggongActive }), s.IsQinggongActive);
        AddUtilButton("E", "拾取", _world.PickupNearestLoot, _world.GetNearestLootId() is not null);
        RefreshTarget();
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
}
