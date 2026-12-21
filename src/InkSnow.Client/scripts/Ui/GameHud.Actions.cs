using Godot;
using InkSnow.Client.Audio;
using InkSnow.Client.Ui.Modals;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui;

public sealed partial class GameHud
{
    private void BuildBottomLeftChat()
    {
        _chatCard = new PanelContainer { CustomMinimumSize = new Vector2(332, 178), MouseFilter = MouseFilterEnum.Stop };
        _chatCard.SetAnchorsPreset(LayoutPreset.BottomLeft);
        _chatCard.OffsetLeft = 12; _chatCard.OffsetBottom = -12; _chatCard.OffsetTop = -190;
        _chatCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeHudGlassPanelStyle(10));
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
            b.Pressed += () => { _chatTab = k; UpdateChatTabHighlight(); RefreshChat(); };
            _chatTabBtns[k] = b;
            tabs.AddChild(b);
        }
        UpdateChatTabHighlight();
        tabs.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        var gmBtn = new Button { Text = "GM", CustomMinimumSize = new Vector2(32, 22) };
        gmBtn.AddThemeFontSizeOverride("font_size", 10);
        WuxiaTheme.StyleLacquerButton(gmBtn);
        gmBtn.Pressed += () => OpenModal(new GmModal(_session));
        var colBtn = new Button { Text = "▾", CustomMinimumSize = new Vector2(24, 22) };
        WuxiaTheme.StyleLacquerButton(colBtn);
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
        for (int i = 0; i < _chatSlots.Length; i++)
        {
            var l = new Label { AutowrapMode = TextServer.AutowrapMode.Word, Visible = false };
            l.AddThemeFontSizeOverride("font_size", 11);
            _chatSlots[i] = l;
            _chatLog.AddChild(l);
        }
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
        dock.OffsetLeft = -246; dock.OffsetRight = 246; dock.OffsetBottom = -12; dock.OffsetTop = -142;
        dock.GrowVertical = GrowDirection.Begin;
        dock.GrowHorizontal = GrowDirection.Both;
        var dockStyle = (StyleBoxFlat)WuxiaTheme.MakeHudGlassPanelStyle(14, strongBorder: true).Duplicate();
        dockStyle.BorderColor = new Color(WuxiaTheme.CeladonSoft, 0.58f);
        dockStyle.ContentMarginLeft = 14; dockStyle.ContentMarginRight = 14;
        dockStyle.ContentMarginTop = 9; dockStyle.ContentMarginBottom = 9;
        dock.AddThemeStyleboxOverride("panel", dockStyle);
        AddChild(dock);

        var vb = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        vb.AddThemeConstantOverride("separation", 6);
        dock.AddChild(vb);

        _skillRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _skillRow.AddThemeConstantOverride("separation", 7);
        _utilRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _utilRow.AddThemeConstantOverride("separation", 6);
        vb.AddChild(_skillRow);
        vb.AddChild(_utilRow);

        // 一次性创建持久化动作条槽位，后续 RefreshSelf 仅做差量更新（0 QueueFree、0 new Button）
        for (int i = 0; i < 5; i++)
            _skillSlots.Add(CreateSkillSlot((i + 1).ToString()));

        _meditateSlot = CreateUtilSlot("Z", "打坐", "action_meditate",
            () => _session.Send(PacketType.ToggleMeditate, new BoolTogglePacket { Enabled = !(_session.Self.Value?.IsMeditating ?? false) }),
            () => ("盘膝打坐", "调息回复", WuxiaTheme.Celadon, "盘膝静坐快速回复气血与内力，移动或出招自动中断。", "点击或按 [Z] 切换打坐状态"));
        _recallSlot = CreateUtilSlot("X", "回城", "action_recall",
            () => { _world.CancelMovementForRecall(); _session.SendEmpty(PacketType.StartRecall); },
            () => ("回城符印", "安全传送", WuxiaTheme.Azure, "原地读条后传送返回青墨镇驿站（受攻击可能打断）。", "点击或按 [X] 施展回城"));
        _mpPotionSlot = CreatePotionSlot("C", false, Color.FromHtml("#9de1f5"),
            () => UsePotionById(!string.IsNullOrEmpty(_session.Self.Value?.Hotbar.MpPotionItemId) ? _session.Self.Value!.Hotbar.MpPotionItemId! : ItemIds.MpPotionSmall));
        _hpPotionSlot = CreatePotionSlot("V", true, Color.FromHtml("#f8b4aa"),
            () => UsePotionById(!string.IsNullOrEmpty(_session.Self.Value?.Hotbar.HpPotionItemId) ? _session.Self.Value!.Hotbar.HpPotionItemId! : ItemIds.HpPotionSmall));
        _utilRow.AddChild(new VSeparator());
        _qinggongSlot = CreateUtilSlot("Q", "轻功", "blade_taxue_qinggong",
            () => _session.Send(PacketType.ToggleQinggong, new BoolTogglePacket { Enabled = !(_session.Self.Value?.IsQinggongActive ?? false) }),
            () =>
            {
                var s = _session.Self.Value;
                var qgId = s is not null ? GameDataCatalog.Shared.GetQinggongSkillForSect(s.Sect) : null;
                if (s is not null && !string.IsNullOrEmpty(qgId) && GameDataCatalog.Shared.Skills.TryGetValue(qgId, out var qgDef))
                    return (qgDef.Name, s.JobTier < qgDef.RequiredJobTier ? $"{qgDef.RequiredJobTier} 转解锁" : "轻功身法", WuxiaTheme.Azure, qgDef.Description, "点击或按 [Q] 开关门派轻功");
                return ("门派轻功", "轻功身法", WuxiaTheme.Azure, "开启或关闭门派轻功以大幅提升移动速度。", "点击或按 [Q] 开关门派轻功");
            });
        _pickupSlot = CreateUtilSlot("E", "拾取", "action_pickup",
            _world.PickupNearestLoot,
            () => ("一键拾取", "快捷收集", WuxiaTheme.Brass, "拾取角色周围 8m 内的掉落碎银与道具（受他人归属保护约束）。", "点击或按 [E]/[Space] 拾取掉落物"));
    }

    private void BuildBottomRightNav()
    {
        var navBox = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        navBox.SetAnchorsPreset(LayoutPreset.BottomRight);
        navBox.OffsetRight = -14; navBox.OffsetBottom = -12; navBox.OffsetLeft = -420; navBox.OffsetTop = -142;
        navBox.GrowVertical = GrowDirection.Begin;
        navBox.GrowHorizontal = GrowDirection.Begin;
        navBox.Alignment = BoxContainer.AlignmentMode.End;
        navBox.AddThemeConstantOverride("separation", 6);
        AddChild(navBox);

        var row1 = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        row1.AddThemeConstantOverride("separation", 8);
        row1.AddChild(CreateNavMedallion("bag", "行囊", "B", () => OpenModal(new CharacterAndBagModal(_session)), false, "囊"));
        row1.AddChild(CreateNavMedallion("forge", "百炼", null, () => OpenModal(new ForgeModal(_session)), false, "炼"));
        row1.AddChild(CreateNavMedallion("skills", "武功", "J", () => OpenModal(new SkillsModal(_session)), false, "武"));
        row1.AddChild(CreateNavMedallion("qigong", "气功", "K", () => OpenModal(new QigongModal(_session)), false, "气"));
        row1.AddChild(CreateNavMedallion("paragon", "巅峰", "P", () => OpenModal(new ParagonModal(_session)), false, "巅"));
        row1.AddChild(CreateNavMedallion("quest", "任务", "L", () => OpenModal(new QuestModal(_session, _world.NavigateToNpc)), false, "任"));
        row1.AddChild(CreateNavMedallion("map", "舆图", "M", OpenWorldMapModal, false, "图"));

        var row2 = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        row2.AddThemeConstantOverride("separation", 8);
        row2.AddChild(CreateNavMedallion("party", "队伍", "T", () => OpenModal(new PartyModal(_session)), false, "队"));
        row2.AddChild(CreateNavMedallion("social", "社交", null, () => OpenModal(new SocialModal(_session)), false, "社"));
        row2.AddChild(CreateNavMedallion("endgame", "风云", null, () => OpenModal(new EndgameModal(_session)), false, "风"));
        row2.AddChild(CreateNavMedallion("stall", "摆摊", null, () => OpenModal(new StallModal(_session)), false, "摊"));
        row2.AddChild(CreateNavMedallion("dance", "起舞", "N", () =>
            _session.Send(PacketType.ToggleDance, new BoolTogglePacket { Enabled = !(_session.Self.Value?.IsDancing ?? false) }), false, "舞"));
        row2.AddChild(CreateNavMedallion("leave", "选角", null, _onLeaveWorld, true, "退"));

        navBox.AddChild(row1);
        navBox.AddChild(row2);
    }

    private Control CreateNavMedallion(string key, string label, string? hotkey, Action onClick, bool danger, string glyph)
    {
        var col = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Center };
        col.AddThemeConstantOverride("separation", 2);

        var host = new Control { CustomMinimumSize = new Vector2(42, 40), MouseFilter = MouseFilterEnum.Ignore };
        var btn = new Button
        {
            Text = glyph,
            CustomMinimumSize = new Vector2(38, 38),
            Position = new Vector2(2, 2),
            TooltipText = hotkey is not null ? $"{label} ({hotkey})" : label,
            MouseDefaultCursorShape = CursorShape.PointingHand,
        };
        btn.AddThemeFontOverride("font", WuxiaTheme.CreateChineseFont(true));
        btn.AddThemeFontSizeOverride("font_size", 14);
        var bg = danger ? new Color(0.45f, 0.14f, 0.12f, 0.90f) : new Color(0.08f, 0.13f, 0.15f, 0.86f);
        var bd = danger ? WuxiaTheme.VermilionBright : new Color(WuxiaTheme.Gold, 0.65f);
        btn.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(bg, bd, 1, 19));
        btn.AddThemeStyleboxOverride("hover", WuxiaTheme.MakePaperButtonStyle(bg.Lightened(0.18f), WuxiaTheme.GoldSoft, 2, 19));
        btn.AddThemeStyleboxOverride("pressed", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.Celadon, WuxiaTheme.GoldSoft, 1, 19));
        btn.AddThemeColorOverride("font_color", danger ? Color.FromHtml("#ffd4ce") : WuxiaTheme.GoldSoft);
        btn.AddThemeColorOverride("font_hover_color", Colors.White);
        btn.Pressed += onClick;
        host.AddChild(btn);

        if (!string.IsNullOrEmpty(hotkey))
        {
            var keyChip = new Label
            {
                Text = hotkey,
                Position = new Vector2(27, -2),
                CustomMinimumSize = new Vector2(15, 15),
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                MouseFilter = MouseFilterEnum.Ignore,
            };
            keyChip.AddThemeFontSizeOverride("font_size", 9);
            keyChip.AddThemeColorOverride("font_color", WuxiaTheme.Ink);
            var ks = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, WuxiaTheme.Bamboo, 1, 8);
            ks.ContentMarginLeft = ks.ContentMarginRight = 2; ks.ContentMarginTop = ks.ContentMarginBottom = 0;
            keyChip.AddThemeStyleboxOverride("normal", ks);
            host.AddChild(keyChip);
        }

        var badge = new Label
        {
            Text = "",
            Visible = false,
            Position = new Vector2(-2, -2),
            CustomMinimumSize = new Vector2(16, 16),
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        badge.AddThemeFontSizeOverride("font_size", 9);
        badge.AddThemeColorOverride("font_color", Colors.White);
        var bs = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.Vermilion, Color.FromHtml("#f8e6c4"), 1, 8);
        bs.ContentMarginLeft = bs.ContentMarginRight = 3; bs.ContentMarginTop = bs.ContentMarginBottom = 0;
        badge.AddThemeStyleboxOverride("normal", bs);
        host.AddChild(badge);

        var caption = new Label
        {
            Text = label,
            HorizontalAlignment = HorizontalAlignment.Center,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        caption.AddThemeFontSizeOverride("font_size", 11);
        caption.AddThemeColorOverride("font_color", danger ? Color.FromHtml("#ffd4ce") : WuxiaTheme.TextLight);
        caption.AddThemeColorOverride("font_outline_color", new Color(0, 0, 0, 0.85f));
        caption.AddThemeConstantOverride("outline_size", 1);

        col.AddChild(host);
        col.AddChild(caption);

        _navBadges[key] = new NavMedallionView { Btn = btn, Caption = caption, Badge = badge };
        return col;
    }

    private void UpdateNavBadge(string key, int count)
    {
        if (!_navBadges.TryGetValue(key, out var nv) || nv.LastBadge == count) return;
        nv.LastBadge = count;
        nv.Badge.Visible = count > 0;
        if (count > 0) nv.Badge.Text = count > 9 ? "9+" : count.ToString();
    }

    private SkillSlotView CreateSkillSlot(string keyLabel)
    {
        _emptySkillStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(0.07f, 0.10f, 0.12f, 0.72f), new Color(WuxiaTheme.Gold, 0.30f), 1, 10);
        _emptySkillHoverStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(0.11f, 0.16f, 0.19f, 0.86f), WuxiaTheme.GoldSoft, 1, 10);
        _skillSlotRighteousStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(0.08f, 0.14f, 0.19f, 0.90f), Color.FromHtml("#7dd3fc"), 2, 10);
        _skillSlotEvilStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(0.18f, 0.10f, 0.08f, 0.90f), Color.FromHtml("#fb923c"), 2, 10);
        _skillSlotNoneStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(0.11f, 0.13f, 0.14f, 0.90f), new Color(WuxiaTheme.Gold, 0.72f), 2, 10);
        _skillSlotHoverStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(0.15f, 0.21f, 0.24f, 0.95f), WuxiaTheme.GoldSoft, 2, 10);

        var btn = new Button
        {
            CustomMinimumSize = new Vector2(72, 56),
            ExpandIcon = true,
            IconAlignment = HorizontalAlignment.Center,
            MouseDefaultCursorShape = CursorShape.PointingHand,
        };
        btn.AddThemeStyleboxOverride("normal", _emptySkillStyle);
        btn.AddThemeStyleboxOverride("hover", _emptySkillHoverStyle);
        btn.AddThemeStyleboxOverride("pressed", _skillSlotHoverStyle);

        var keyLbl = new Label { Text = keyLabel, Position = new Vector2(5, 2), MouseFilter = MouseFilterEnum.Ignore };
        keyLbl.AddThemeFontSizeOverride("font_size", 9);
        keyLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
        keyLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        keyLbl.AddThemeConstantOverride("outline_size", 2);
        btn.AddChild(keyLbl);

        var emptyLbl = new Label
        {
            Text = "空",
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        emptyLbl.SetAnchorsPreset(LayoutPreset.FullRect);
        emptyLbl.OffsetTop = -4;
        emptyLbl.AddThemeFontSizeOverride("font_size", 13);
        emptyLbl.AddThemeColorOverride("font_color", new Color(WuxiaTheme.TextMuted, 0.75f));
        btn.AddChild(emptyLbl);

        var subLbl = new Label
        {
            Text = "点击配置",
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Bottom,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        subLbl.SetAnchorsPreset(LayoutPreset.FullRect);
        subLbl.OffsetBottom = -3;
        subLbl.AddThemeFontSizeOverride("font_size", 8);
        subLbl.AddThemeColorOverride("font_color", new Color(WuxiaTheme.TextMuted, 0.68f));
        btn.AddChild(subLbl);

        var cdLbl = new Label
        {
            Visible = false,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        cdLbl.SetAnchorsPreset(LayoutPreset.FullRect);
        cdLbl.AddThemeFontSizeOverride("font_size", 13);
        cdLbl.AddThemeColorOverride("font_color", Color.FromHtml("#fff8e2"));
        cdLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        cdLbl.AddThemeConstantOverride("outline_size", 3);
        btn.AddChild(cdLbl);

        var slot = new SkillSlotView { Btn = btn, CdLbl = cdLbl, EmptyLbl = emptyLbl, SubLbl = subLbl, KeyLabel = keyLabel };
        btn.Pressed += () =>
        {
            if (!string.IsNullOrEmpty(slot.BoundSkillId)) _world.CastSkill(slot.BoundSkillId);
            else OpenModal(new SkillsModal(_session));
        };
        btn.MouseEntered += () =>
        {
            var s = _session.Self.Value;
            if (s is null) return;
            if (!string.IsNullOrEmpty(slot.BoundSkillId) && GameDataCatalog.Shared.Skills.TryGetValue(slot.BoundSkillId, out var def))
                _tooltipCard.ShowSkillTooltip(btn, def, keyLabel, s, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            else
                _tooltipCard.ShowActionTooltip(btn, null, "空武功槽位", keyLabel, "未装配", WuxiaTheme.Brass, "此快捷槽位尚未装配主动武功招式。", "点击槽位或按 [J] 打开武功秘籍装配");
        };
        btn.MouseExited += () => _tooltipCard.HideTooltip();
        _skillRow.AddChild(btn);
        return slot;
    }

    private static void UpdateSkillSlot(SkillSlotView slot, string? skillId, string faction)
    {
        bool changedSkill = skillId != slot.BoundSkillId;
        bool changedFaction = faction != slot.BoundFaction;
        if (!changedSkill && !changedFaction) return;

        slot.BoundSkillId = skillId;
        slot.BoundFaction = faction;
        if (changedSkill)
        {
            slot.LastOnCd = false;
            slot.LastCdText = null;
            slot.CdLbl.Visible = false;
            slot.Btn.Modulate = Colors.White;
        }

        if (string.IsNullOrEmpty(skillId))
        {
            slot.Btn.Icon = null;
            slot.EmptyLbl.Visible = true;
            slot.SubLbl.Visible = true;
            slot.Btn.AddThemeStyleboxOverride("normal", _emptySkillStyle);
            slot.Btn.AddThemeStyleboxOverride("hover", _emptySkillHoverStyle);
        }
        else
        {
            slot.Btn.Icon = IsoAssetRegistry.Shared.GetSkillIcon(skillId);
            slot.EmptyLbl.Visible = false;
            slot.SubLbl.Visible = false;
            var style = faction switch
            {
                "righteous" => _skillSlotRighteousStyle,
                "evil" => _skillSlotEvilStyle,
                _ => _skillSlotNoneStyle,
            };
            slot.Btn.AddThemeStyleboxOverride("normal", style);
            slot.Btn.AddThemeStyleboxOverride("hover", _skillSlotHoverStyle);
        }
    }

    private UtilSlotView CreateUtilSlot(
        string key,
        string label,
        string defaultIconId,
        Action onClick,
        Func<(string Title, string Seal, Color SealColor, string Desc, string Footer)> tipBuilder)
    {
        var b = new Button
        {
            CustomMinimumSize = new Vector2(58, 48),
            ClipContents = true,
            MouseDefaultCursorShape = CursorShape.PointingHand,
        };
        WuxiaTheme.StyleLacquerButton(b);

        var iconRect = new TextureRect
        {
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
            CustomMinimumSize = new Vector2(26, 26),
            Position = new Vector2(16, 4),
            Size = new Vector2(26, 26),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        iconRect.Texture = IsoAssetRegistry.Shared.GetSkillIcon(defaultIconId);
        b.AddChild(iconRect);

        var keyLbl = new Label { Text = key, Position = new Vector2(4, 1), MouseFilter = MouseFilterEnum.Ignore };
        keyLbl.AddThemeFontSizeOverride("font_size", 8);
        keyLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
        keyLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        keyLbl.AddThemeConstantOverride("outline_size", 2);
        b.AddChild(keyLbl);

        var nameLbl = new Label
        {
            Text = label,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Bottom,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        nameLbl.SetAnchorsPreset(LayoutPreset.FullRect);
        nameLbl.OffsetBottom = -2;
        nameLbl.AddThemeFontSizeOverride("font_size", 9);
        nameLbl.AddThemeColorOverride("font_color", WuxiaTheme.TextLight);
        nameLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        nameLbl.AddThemeConstantOverride("outline_size", 2);
        b.AddChild(nameLbl);

        b.Pressed += onClick;
        b.MouseEntered += () =>
        {
            var (t, seal, sc, desc, footer) = tipBuilder();
            _tooltipCard.ShowActionTooltip(b, iconRect.Texture, t, key, seal, sc, desc, footer);
        };
        b.MouseExited += () => _tooltipCard.HideTooltip();
        _utilRow.AddChild(b);
        return new UtilSlotView { Btn = b, IconRect = iconRect, NameLbl = nameLbl, BoundIconId = defaultIconId };
    }

    private static void UpdateUtilSlot(UtilSlotView slot, bool active, string? iconId = null)
    {
        if (!string.IsNullOrEmpty(iconId) && iconId != slot.BoundIconId)
        {
            slot.BoundIconId = iconId;
            var tex = IsoAssetRegistry.Shared.GetSkillIcon(iconId);
            if (tex is not null) slot.IconRect.Texture = tex;
        }
        if (slot.Initialized && slot.LastActive == active) return;
        slot.Initialized = true;
        slot.LastActive = active;
        if (active) WuxiaTheme.StyleGoldButton(slot.Btn);
        else WuxiaTheme.StyleLacquerButton(slot.Btn);
        slot.NameLbl.AddThemeColorOverride("font_color", active ? WuxiaTheme.Ink : WuxiaTheme.TextLight);
    }

    private PotionSlotView CreatePotionSlot(string key, bool isHp, Color textCol, Action onClick)
    {
        var wrap = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        wrap.AddThemeConstantOverride("separation", 1);

        var b = new Button
        {
            CustomMinimumSize = new Vector2(56, 48),
            ClipContents = true,
            MouseDefaultCursorShape = CursorShape.PointingHand,
        };
        WuxiaTheme.StyleLacquerButton(b);

        var iconRect = new TextureRect
        {
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
            Position = new Vector2(15, 4),
            Size = new Vector2(26, 26),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        b.AddChild(iconRect);

        var keyLbl = new Label { Text = key, Position = new Vector2(4, 1), MouseFilter = MouseFilterEnum.Ignore };
        keyLbl.AddThemeFontSizeOverride("font_size", 8);
        keyLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
        keyLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        keyLbl.AddThemeConstantOverride("outline_size", 2);
        b.AddChild(keyLbl);

        var countLbl = new Label
        {
            Text = "×0",
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Bottom,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        countLbl.SetAnchorsPreset(LayoutPreset.FullRect);
        countLbl.OffsetBottom = -2;
        countLbl.AddThemeFontSizeOverride("font_size", 10);
        countLbl.AddThemeColorOverride("font_color", textCol);
        countLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        countLbl.AddThemeConstantOverride("outline_size", 2);
        b.AddChild(countLbl);

        var dropBtn = new Button
        {
            Text = "▾",
            CustomMinimumSize = new Vector2(16, 48),
            TooltipText = isHp ? "切换绑定红药" : "切换绑定蓝药",
            MouseDefaultCursorShape = CursorShape.PointingHand,
        };
        dropBtn.AddThemeFontSizeOverride("font_size", 9);
        WuxiaTheme.StyleLacquerButton(dropBtn);
        dropBtn.Pressed += () => OpenPotionMenu(dropBtn, isHp);

        b.Pressed += onClick;
        b.GuiInput += ev =>
        {
            if (ev is InputEventMouseButton mb && mb.Pressed && mb.ButtonIndex == MouseButton.Right)
            {
                OpenPotionMenu(b, isHp);
                b.AcceptEvent();
            }
        };
        b.MouseEntered += () =>
        {
            var s = _session.Self.Value;
            var pid = isHp
                ? (!string.IsNullOrEmpty(s?.Hotbar.HpPotionItemId) ? s!.Hotbar.HpPotionItemId! : ItemIds.HpPotionSmall)
                : (!string.IsNullOrEmpty(s?.Hotbar.MpPotionItemId) ? s!.Hotbar.MpPotionItemId! : ItemIds.MpPotionSmall);
            var tpl = GameDataCatalog.Shared.Items.GetValueOrDefault(pid);
            var title = tpl?.Name ?? (isHp ? "金创药" : "回气丹");
            var desc = tpl?.Description ?? "恢复气血或内力的江湖丹药。";
            _tooltipCard.ShowActionTooltip(b, iconRect.Texture, title, key, isHp ? "绑定红药" : "绑定蓝药",
                isHp ? WuxiaTheme.Vermilion : WuxiaTheme.Azure, desc, $"点击或按 [{key}] 饮用 · 右键或点 ▾ 切换品级");
        };
        b.MouseExited += () => _tooltipCard.HideTooltip();

        wrap.AddChild(b);
        wrap.AddChild(dropBtn);
        _utilRow.AddChild(wrap);
        return new PotionSlotView { Btn = b, DropBtn = dropBtn, IconRect = iconRect, CountLbl = countLbl, KeyLabel = key };
    }

    private void OpenPotionMenu(Control anchor, bool isHp)
    {
        var s = _session.Self.Value;
        if (s is null) return;
        _potionMenuIsHp = isHp;
        _potionMenu.Clear();
        var ids = isHp ? GameDataCatalog.Shared.HpPotionIds : GameDataCatalog.Shared.MpPotionIds;
        var currentId = isHp ? s.Hotbar.HpPotionItemId : s.Hotbar.MpPotionItemId;
        for (int i = 0; i < ids.Count; i++)
        {
            var id = ids[i];
            var name = GameDataCatalog.Shared.Items.TryGetValue(id, out var tpl) ? tpl.Name : id;
            int cnt = 0;
            for (int j = 0; j < s.Inventory.Count; j++)
                if (s.Inventory[j].ItemId == id && !s.Inventory[j].Locked) cnt += s.Inventory[j].Quantity;
            var mark = id == currentId ? "✓ " : "";
            var needsLevel = tpl is not null && s.Level < tpl.LevelReq;
            var condition = needsLevel ? $" · Lv.{tpl!.LevelReq}" : "";
            _potionMenu.AddItem($"{mark}{name} (×{cnt}){condition}", i);
            _potionMenu.SetItemDisabled(i, needsLevel || cnt == 0);
        }
        var rect = anchor.GetGlobalRect();
        _potionMenu.Position = new Vector2I((int)rect.Position.X, Math.Max(12, (int)rect.Position.Y - ids.Count * 28 - 10));
        _potionMenu.Popup();
    }

    private void OnPotionMenuSelected(long id)
    {
        var s = _session.Self.Value;
        if (s is null) return;
        var ids = _potionMenuIsHp ? GameDataCatalog.Shared.HpPotionIds : GameDataCatalog.Shared.MpPotionIds;
        int idx = (int)id;
        if (idx < 0 || idx >= ids.Count) return;
        var chosen = ids[idx];
        var next = new HotbarConfig
        {
            Slots = [.. s.Hotbar.Slots],
            HpPotionItemId = _potionMenuIsHp ? chosen : s.Hotbar.HpPotionItemId,
            MpPotionItemId = _potionMenuIsHp ? s.Hotbar.MpPotionItemId : chosen,
        };
        _session.Send(PacketType.UpdateHotbar, next);
    }

    private static void UpdatePotionSlot(PotionSlotView slot, string itemId, int count)
    {
        if (itemId != slot.LastItemId)
        {
            slot.LastItemId = itemId;
            slot.IconRect.Texture = IsoAssetRegistry.Shared.GetItemIcon(itemId, "consumable");
        }
        if (count != slot.LastCount)
        {
            slot.LastCount = count;
            slot.CountLbl.Text = $"×{count}";
        }
    }

    private void UsePotionById(string itemId)
    {
        var s = _session.Self.Value;
        if (s is null) return;
        var pItem = s.Inventory.FirstOrDefault(x => x.ItemId == itemId && !x.Locked);
        if (pItem is null) { PushToast("error", "所选药品已用尽，请点药品旁的箭头切换"); return; }
        if (GameDataCatalog.Shared.Items.TryGetValue(itemId, out var potion) && potion.LevelReq > s.Level)
        {
            PushToast("error", $"该药品需 Lv.{potion.LevelReq}，请切换药品");
            return;
        }
        AudioManager.Instance?.PlaySfx("heal.ogg");
        _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = pItem.Uid, Quantity = 1 });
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
            if (sp.Length == 2) _session.Send(PacketType.ChatSend, new ChatSendPacket { Channel = ChatChannel.Whisper, RecipientName = sp[0], Content = sp[1] });
            return;
        }
        if (t.StartsWith('/')) { _session.Send(PacketType.GmCommand, new GmCommandPacket { Command = t }); return; }
        var ch = _chatTab == "combat" ? ChatChannel.World : GameEnumExtensions.ParseWireOrDefault(_chatTab, ChatChannel.World);
        _session.Send(PacketType.ChatSend, new ChatSendPacket { Channel = ch, Content = t });
    }

    private static readonly Color ChatCombatColor = Color.FromHtml("#f2cf82");
    private static readonly Color ChatWhisperColor = Color.FromHtml("#f48fb1");
    private static readonly Color ChatNormalColor = Color.FromHtml("#f4ede0");

    private void UpdateChatTabHighlight()
    {
        foreach (var (k, b) in _chatTabBtns)
        {
            if (k == _chatTab) WuxiaTheme.StylePrimaryButton(b, WuxiaTheme.Vermilion);
            else WuxiaTheme.StyleLacquerButton(b);
        }
    }

    private void RefreshChat()
    {
        int idx = 0;
        if (_chatTab == "combat")
        {
            int start = Math.Max(0, _combatLogs.Count - _chatSlots.Length);
            for (int i = start; i < _combatLogs.Count && idx < _chatSlots.Length; i++, idx++)
            {
                var l = _chatSlots[idx];
                var txt = _combatLogs[i];
                if (l.Text != txt) l.Text = txt;
                l.AddThemeColorOverride("font_color", ChatCombatColor);
                if (!l.Visible) l.Visible = true;
            }
        }
        else
        {
            bool isWorld = _chatTab == "world";
            var filterCh = GameEnumExtensions.ParseWireOrDefault(_chatTab, ChatChannel.World);
            int collected = 0;
            int startScan = _chatHistory.Count - 1;
            int matchCount = 0;
            for (int i = startScan; i >= 0 && matchCount < _chatSlots.Length; i--)
                if (isWorld || _chatHistory[i].Channel == filterCh) matchCount++;

            int skipped = 0;
            int totalMatches = 0;
            for (int i = 0; i < _chatHistory.Count; i++)
                if (isWorld || _chatHistory[i].Channel == filterCh) totalMatches++;
            int skipCount = Math.Max(0, totalMatches - matchCount);

            for (int i = 0; i < _chatHistory.Count && collected < _chatSlots.Length; i++)
            {
                var m = _chatHistory[i];
                if (!isWorld && m.Channel != filterCh) continue;
                if (skipped < skipCount) { skipped++; continue; }
                var l = _chatSlots[collected++];
                var txt = $"[{FormatChatChannel(m.Channel)}] {m.SenderName}: {m.Content}";
                if (l.Text != txt) l.Text = txt;
                l.AddThemeColorOverride("font_color", m.Channel == ChatChannel.Whisper ? ChatWhisperColor : ChatNormalColor);
                if (!l.Visible) l.Visible = true;
            }
            idx = collected;
        }
        for (int i = idx; i < _chatSlots.Length; i++)
            if (_chatSlots[i].Visible) _chatSlots[i].Visible = false;
        Callable.From(ScrollChatToBottom).CallDeferred();
    }

    private static string FormatChatChannel(ChatChannel ch) => ch switch
    {
        ChatChannel.World => "世界",
        ChatChannel.Party => "队伍",
        ChatChannel.Guild => "帮派",
        ChatChannel.Whisper => "私聊",
        ChatChannel.Combat => "战斗",
        _ => "江湖",
    };

    private void ScrollChatToBottom()
    {
        if (IsInstanceValid(_chatScroll))
            _chatScroll.ScrollVertical = int.MaxValue;
    }

    public override void _UnhandledKeyInput(InputEvent @event)
    {
        if (@event is not InputEventKey ek || !ek.Pressed || ek.Echo) return;
        if (ek.CtrlPressed || ek.MetaPressed || ek.AltPressed) return;
        if (GetViewport().GuiGetFocusOwner() is LineEdit or TextEdit) return;
        var s = _session.Self.Value;
        switch (ek.Keycode)
        {
            case Key.Tab: _world.CycleTabTarget(); GetViewport().SetInputAsHandled(); break;
            case Key.Escape:
                if (_activeModal is not null) { _activeModal.QueueFree(); _activeModal = null; }
                else _world.ClearTargetAndActions();
                break;
            case Key.B: ToggleModal(() => new CharacterAndBagModal(_session)); break;
            case Key.J: ToggleModal(() => new SkillsModal(_session)); break;
            case Key.K: ToggleModal(() => new QigongModal(_session)); break;
            case Key.P: ToggleModal(() => new ParagonModal(_session)); break;
            case Key.L: ToggleModal(() => new QuestModal(_session, _world.NavigateToNpc)); break;
            case Key.M: ToggleModal(() => new WorldMapModal(_session, (wx, wz) => _world.MoveToWorld(wx, wz), _world.NavigateToNpc)); break;
            case Key.T: ToggleModal(() => new PartyModal(_session)); break;
            case Key.F12: ToggleModal(() => new GmModal(_session)); break;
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
                UsePotionById(s?.Hotbar.MpPotionItemId ?? ItemIds.MpPotionSmall);
                break;
            case Key.V:
                UsePotionById(s?.Hotbar.HpPotionItemId ?? ItemIds.HpPotionSmall);
                break;
            case Key.E or Key.Space:
                _world.PickupNearestLoot();
                break;
            case Key.F:
                _world.InteractOrBasicAttack();
                break;
        }
    }
}
