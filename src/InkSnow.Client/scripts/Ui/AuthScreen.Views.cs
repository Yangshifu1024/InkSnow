using Godot;
using InkSnow.Shared.Data;

namespace InkSnow.Client.Ui;

public sealed partial class AuthScreen
{
    private void BuildLoginView()
    {
        _loginRoot = new CenterContainer();
        _loginRoot.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(_loginRoot);

        var grid = new HBoxContainer { CustomMinimumSize = new Vector2(880, 0), Alignment = BoxContainer.AlignmentMode.Center };
        grid.AddThemeConstantOverride("separation", 40);
        _loginRoot.AddChild(grid);

        // Left hero title block (7/12 visual weight)
        var leftVb = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsStretchRatio = 1.35f, Alignment = BoxContainer.AlignmentMode.Center };
        leftVb.AddThemeConstantOverride("separation", 18);
        var sealRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Begin };
        sealRow.AddThemeConstantOverride("separation", 12);
        var seal = MakeSealBadge("墨雪", WuxiaTheme.Vermilion, 13);
        var subLbl = WuxiaTheme.MakeTitleLabel("第十届墨雪论剑 · 盛世武林", 16, Color.FromHtml("#f6dfad"));
        subLbl.AddThemeColorOverride("font_outline_color", new Color(0.05f, 0.08f, 0.1f, 0.7f));
        subLbl.AddThemeConstantOverride("outline_size", 3);
        sealRow.AddChild(seal);
        sealRow.AddChild(subLbl);
        leftVb.AddChild(sealRow);

        var heroTitle = WuxiaTheme.MakeTitleLabel("墨雪江湖", 72, Color.FromHtml("#fffcf5"));
        heroTitle.AddThemeColorOverride("font_outline_color", new Color(0.05f, 0.08f, 0.1f, 0.78f));
        heroTitle.AddThemeConstantOverride("outline_size", 8);
        heroTitle.AddThemeColorOverride("font_shadow_color", new Color(0.04f, 0.06f, 0.08f, 0.72f));
        heroTitle.AddThemeConstantOverride("shadow_offset_y", 6);
        leftVb.AddChild(heroTitle);
        grid.AddChild(leftVb);

        // Right Xuan-paper login card
        var card = new PanelContainer { CustomMinimumSize = new Vector2(420, 0) };
        var cardStyle = WuxiaTheme.MakePaperPanelStyle(16, strongBorder: true);
        cardStyle.ContentMarginLeft = 28; cardStyle.ContentMarginRight = 28;
        cardStyle.ContentMarginTop = 24; cardStyle.ContentMarginBottom = 26;
        card.AddThemeStyleboxOverride("panel", cardStyle);
        grid.AddChild(card);

        var vb = new VBoxContainer();
        vb.AddThemeConstantOverride("separation", 14);
        card.AddChild(vb);

        var head = new HBoxContainer();
        _cardTitleLbl = WuxiaTheme.MakeTitleLabel("仗剑重逢", 22, Color.FromHtml("#1f272b"));
        _cardTitleLbl.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _cardSealLbl = MakeSealLabel("归来");
        head.AddChild(_cardTitleLbl);
        head.AddChild(_cardSealLbl);
        vb.AddChild(head);
        vb.AddChild(new HSeparator());

        _authErrLbl = new Label { Visible = false, AutowrapMode = TextServer.AutowrapMode.Word };
        _authErrLbl.AddThemeColorOverride("font_color", WuxiaTheme.Vermilion);
        vb.AddChild(_authErrLbl);

        var tabWrap = new PanelContainer();
        tabWrap.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(Color.FromHtml("#ebe1cd"), new Color(0.6f, 0.45f, 0.21f, 0.28f), 1, 10));
        var tabs = new HBoxContainer();
        tabs.AddThemeConstantOverride("separation", 6);
        _loginTabBtn = new Button { Text = "账号登录", SizeFlagsHorizontal = SizeFlags.ExpandFill, CustomMinimumSize = new Vector2(0, 34) };
        _regTabBtn = new Button { Text = "注册账号", SizeFlagsHorizontal = SizeFlags.ExpandFill, CustomMinimumSize = new Vector2(0, 34) };
        _loginTabBtn.Pressed += () => SetAuthMode(false);
        _regTabBtn.Pressed += () => SetAuthMode(true);
        tabs.AddChild(_loginTabBtn);
        tabs.AddChild(_regTabBtn);
        tabWrap.AddChild(tabs);
        vb.AddChild(tabWrap);

        var uLabel = new Label { Text = "江湖名号（3–16 位中英文或数字）" };
        uLabel.AddThemeFontSizeOverride("font_size", 12);
        uLabel.AddThemeColorOverride("font_color", Color.FromHtml("#3f382e"));
        _userEdit = new LineEdit { PlaceholderText = "请输入账号名", CustomMinimumSize = new Vector2(0, 38) };

        var pLabel = new Label { Text = "密令口诀（至少 6 位）" };
        pLabel.AddThemeFontSizeOverride("font_size", 12);
        pLabel.AddThemeColorOverride("font_color", Color.FromHtml("#3f382e"));
        var passRow = new HBoxContainer();
        passRow.AddThemeConstantOverride("separation", 6);
        _passEdit = new LineEdit { PlaceholderText = "请输入密码", Secret = true, SizeFlagsHorizontal = SizeFlags.ExpandFill, CustomMinimumSize = new Vector2(0, 38) };
        var eyeBtn = new Button { Text = "显示", CustomMinimumSize = new Vector2(54, 38) };
        eyeBtn.Pressed += () => { _passEdit.Secret = !_passEdit.Secret; eyeBtn.Text = _passEdit.Secret ? "显示" : "隐藏"; };
        passRow.AddChild(_passEdit);
        passRow.AddChild(eyeBtn);

        _userEdit.TextSubmitted += _ => SubmitAuthAsync();
        _passEdit.TextSubmitted += _ => SubmitAuthAsync();

        vb.AddChild(uLabel); vb.AddChild(_userEdit);
        vb.AddChild(pLabel); vb.AddChild(passRow);

        _submitBtn = new Button { Text = "再入江湖", CustomMinimumSize = new Vector2(0, 44) };
        WuxiaTheme.StylePrimaryButton(_submitBtn, WuxiaTheme.Vermilion);
        _submitBtn.Pressed += SubmitAuthAsync;
        vb.AddChild(_submitBtn);

        SetAuthMode(false);
    }

    private void BuildStageView()
    {
        _stageRoot = new Control { Visible = false };
        _stageRoot.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(_stageRoot);

        _rosterStage = new StageCanvas { OwnerScreen = this, TryOnMode = false };
        _rosterStage.SetAnchorsPreset(LayoutPreset.FullRect);
        _stageRoot.AddChild(_rosterStage);

        var margin = new MarginContainer { MouseFilter = MouseFilterEnum.Ignore };
        margin.SetAnchorsPreset(LayoutPreset.FullRect);
        margin.AddThemeConstantOverride("margin_left", 24);
        margin.AddThemeConstantOverride("margin_right", 24);
        margin.AddThemeConstantOverride("margin_top", 16);
        margin.AddThemeConstantOverride("margin_bottom", 18);
        _stageRoot.AddChild(margin);

        var rootVb = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        rootVb.AddThemeConstantOverride("separation", 10);
        margin.AddChild(rootVb);

        // Top translucent dark-glass header
        var (header, userLbl, pips, slotLbl) = BuildStageHeader("墨雪堂 · 侠客演武台");
        _stageUserLbl = userLbl; _stagePips = pips; _stageSlotLbl = slotLbl;
        rootVb.AddChild(header);

        // Empty-roster floating hint pill
        _emptyBanner = new CenterContainer { Visible = false, MouseFilter = MouseFilterEnum.Ignore };
        var hintPill = new PanelContainer();
        hintPill.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(20));
        hintPill.AddChild(WuxiaTheme.MakeTitleLabel("名录尚空 · 点击演武台任意虚位拜入六大门派", 13, Color.FromHtml("#f6dfad")));
        _emptyBanner.AddChild(hintPill);
        rootVb.AddChild(_emptyBanner);

        // Middle area: right floating character dossier card (only when characters > 0)
        var mid = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.End };
        rootVb.AddChild(mid);

        _charCard = new PanelContainer { CustomMinimumSize = new Vector2(308, 0), SizeFlagsVertical = SizeFlags.ShrinkCenter, Visible = false };
        _charCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(16));
        mid.AddChild(_charCard);

        var cvb = new VBoxContainer();
        cvb.AddThemeConstantOverride("separation", 10);
        _charCard.AddChild(cvb);

        var topRow = new HBoxContainer();
        var nameCol = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        var nameLine = new HBoxContainer();
        nameLine.AddThemeConstantOverride("separation", 6);
        _selNameLbl = WuxiaTheme.MakeTitleLabel("", 17, Color.FromHtml("#fff8ea"));
        _selFactionLbl = MakeSealBadge("", WuxiaTheme.Gold, 10);
        nameLine.AddChild(_selNameLbl); nameLine.AddChild(_selFactionLbl);
        _selTitleLbl = new Label { Text = "" };
        _selTitleLbl.AddThemeFontSizeOverride("font_size", 11);
        _selTitleLbl.AddThemeColorOverride("font_color", Color.FromHtml("#e8d7b5"));
        nameCol.AddChild(nameLine); nameCol.AddChild(_selTitleLbl);
        _selLvLbl = MakeSealBadge("Lv.1", WuxiaTheme.Gold, 11);
        topRow.AddChild(nameCol); topRow.AddChild(_selLvLbl);
        cvb.AddChild(topRow);

        var infoGrid = new GridContainer { Columns = 2 };
        infoGrid.AddThemeConstantOverride("h_separation", 8);
        infoGrid.AddThemeConstantOverride("v_separation", 8);
        _selSectLbl = AddInfoTile(infoGrid, "门派性别");
        _selTierLbl = AddInfoTile(infoGrid, "武学境界");
        _selMapLbl = AddInfoTile(infoGrid, "当前大域");
        _selWpLbl = AddInfoTile(infoGrid, "主手神兵");
        cvb.AddChild(infoGrid);

        // Rotate + animation controls
        var dirRow = new HBoxContainer();
        var rotL = new Button { Text = "↺", CustomMinimumSize = new Vector2(30, 26) };
        _stageDirLbl = new Label { Text = "正南", CustomMinimumSize = new Vector2(46, 0), HorizontalAlignment = HorizontalAlignment.Center };
        _stageDirLbl.AddThemeColorOverride("font_color", Color.FromHtml("#eee5d4"));
        var rotR = new Button { Text = "↻", CustomMinimumSize = new Vector2(30, 26) };
        rotL.Pressed += () => { _previewDir = (_previewDir + 7) % 8; UpdateDirLabel(); };
        rotR.Pressed += () => { _previewDir = (_previewDir + 1) % 8; UpdateDirLabel(); };
        var dragHint = new Label { Text = "拖拽转身 · 双击进服", SizeFlagsHorizontal = SizeFlags.ExpandFill, HorizontalAlignment = HorizontalAlignment.Right };
        dragHint.AddThemeFontSizeOverride("font_size", 10);
        dragHint.AddThemeColorOverride("font_color", Color.FromHtml("#afa38e"));
        dirRow.AddChild(rotL); dirRow.AddChild(_stageDirLbl); dirRow.AddChild(rotR); dirRow.AddChild(dragHint);
        cvb.AddChild(dirRow);

        var animRow = new HBoxContainer();
        animRow.AddThemeConstantOverride("separation", 4);
        foreach (var (k, lbl) in new[] { ("idle", "站姿"), ("run", "奔跑"), ("slash", "挥招"), ("sit", "打坐") })
        {
            var ab = new Button { Text = lbl, SizeFlagsHorizontal = SizeFlags.ExpandFill };
            ab.AddThemeFontSizeOverride("font_size", 11);
            ab.Pressed += () => { _previewAnim = k; if (k == "slash") _slashShowcaseUntil = Time.GetTicksMsec() / 1000.0 + 0.72; RefreshAnimHighlight(); };
            _animBtns[k] = ab;
            animRow.AddChild(ab);
        }
        RefreshAnimHighlight();
        cvb.AddChild(animRow);

        // Inline delete confirmation
        var delRow = new HBoxContainer();
        _delHintLbl = new Label { Text = "键位 ←/→ · 1–6 · Enter", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _delHintLbl.AddThemeFontSizeOverride("font_size", 10);
        _delHintLbl.AddThemeColorOverride("font_color", Color.FromHtml("#9e9483"));
        _deleteBtn = new Button { Text = "删除侠客" };
        _deleteBtn.AddThemeFontSizeOverride("font_size", 11);
        _deleteBtn.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(new Color(0.26f, 0.10f, 0.09f, 0.65f), new Color(0.95f, 0.54f, 0.48f, 0.5f), 1, 6));
        _deleteBtn.AddThemeStyleboxOverride("hover", WuxiaTheme.MakePaperButtonStyle(new Color(0.45f, 0.14f, 0.12f, 0.85f), Color.FromHtml("#ffb4a9"), 1, 6));
        _deleteBtn.AddThemeColorOverride("font_color", Color.FromHtml("#f59b8f"));
        _deleteBtn.AddThemeColorOverride("font_hover_color", Colors.White);
        _deleteBtn.Pressed += OnDeleteClicked;
        _delConfirmBtn = new Button { Text = "确认删除", Visible = false };
        WuxiaTheme.StyleDangerButton(_delConfirmBtn);
        _delConfirmBtn.Pressed += ConfirmDeleteAsync;
        _confirmDelCancelBtn = new Button { Text = "取消", Visible = false };
        _confirmDelCancelBtn.Pressed += () => { _pendingDeleteId = null; RefreshStageCard(); };
        delRow.AddChild(_delHintLbl); delRow.AddChild(_deleteBtn); delRow.AddChild(_delConfirmBtn); delRow.AddChild(_confirmDelCancelBtn);
        cvb.AddChild(delRow);

        // Bottom CTA for empty roster
        _emptyCtaWrap = new CenterContainer { Visible = false, MouseFilter = MouseFilterEnum.Ignore };
        var createFirstBtn = new Button { Text = "＋ 拜入江湖 · 创建第一位侠客", CustomMinimumSize = new Vector2(280, 46) };
        WuxiaTheme.StylePrimaryButton(createFirstBtn, WuxiaTheme.Vermilion);
        createFirstBtn.Pressed += EnterCreateMode;
        _emptyCtaWrap.AddChild(createFirstBtn);
        rootVb.AddChild(_emptyCtaWrap);

        // Bottom centered main Enter World CTA
        _enterFooter = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, Visible = false, MouseFilter = MouseFilterEnum.Ignore };
        _enterBtn = new Button { Text = "◆ 踏入江湖 ◆", CustomMinimumSize = new Vector2(300, 48) };
        WuxiaTheme.StylePrimaryButton(_enterBtn, WuxiaTheme.Vermilion);
        _enterBtn.Pressed += EnterSelectedCharacter;
        _enterFooter.AddChild(_enterBtn);
        rootVb.AddChild(_enterFooter);
    }

    private (PanelContainer Panel, Label UserLbl, HBoxContainer Pips, Label SlotLbl) BuildStageHeader(string titleText)
    {
        var bar = new PanelContainer { MouseFilter = MouseFilterEnum.Stop };
        bar.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(14));
        var h = new HBoxContainer();
        h.AddThemeConstantOverride("separation", 12);
        h.AddChild(MakeSealBadge("墨雪", WuxiaTheme.Vermilion, 12));

        var tvb = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        tvb.AddChild(WuxiaTheme.MakeTitleLabel(titleText, 18, Color.FromHtml("#f6dfad")));
        var userLbl = new Label { Text = "通行令：--" };
        userLbl.AddThemeFontSizeOverride("font_size", 11);
        userLbl.AddThemeColorOverride("font_color", Color.FromHtml("#c7bca7"));
        tvb.AddChild(userLbl);
        h.AddChild(tvb);

        var pips = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        pips.AddThemeConstantOverride("separation", 4);
        var slotLbl = new Label { Text = "0/6" };
        slotLbl.AddThemeColorOverride("font_color", Color.FromHtml("#f6dfad"));
        var slotCaption = new Label { Text = "名录席位" };
        slotCaption.AddThemeFontSizeOverride("font_size", 11);
        slotCaption.AddThemeColorOverride("font_color", Color.FromHtml("#c7bca7"));
        h.AddChild(slotCaption);
        h.AddChild(pips);
        h.AddChild(slotLbl);

        var logoutBtn = new Button { Text = "切换账号" };
        WuxiaTheme.StyleLacquerButton(logoutBtn);
        logoutBtn.Pressed += ShowLoginView;
        h.AddChild(logoutBtn);
        bar.AddChild(h);
        return (bar, userLbl, pips, slotLbl);
    }

    private static Label AddInfoTile(GridContainer grid, string caption)
    {
        var tile = new PanelContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        tile.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(new Color(0.07f, 0.1f, 0.11f, 0.65f), new Color(0.85f, 0.7f, 0.42f, 0.22f), 1, 10));
        var vb = new VBoxContainer();
        var cap = new Label { Text = caption };
        cap.AddThemeFontSizeOverride("font_size", 10);
        cap.AddThemeColorOverride("font_color", Color.FromHtml("#9e9483"));
        var val = new Label { Text = "--" };
        val.AddThemeFontSizeOverride("font_size", 12);
        val.AddThemeColorOverride("font_color", WuxiaTheme.TextLight);
        vb.AddChild(cap); vb.AddChild(val);
        tile.AddChild(vb);
        grid.AddChild(tile);
        return val;
    }

    private static Label MakeSealBadge(string text, Color bg, int size)
    {
        var lbl = new Label { Text = text };
        lbl.AddThemeFontSizeOverride("font_size", size);
        lbl.AddThemeColorOverride("font_color", Color.FromHtml("#fff8ea"));
        var sb = WuxiaTheme.MakePaperButtonStyle(bg, bg.Lightened(0.28f), 1, 5);
        sb.ContentMarginLeft = 6; sb.ContentMarginRight = 6; sb.ContentMarginTop = 2; sb.ContentMarginBottom = 2;
        lbl.AddThemeStyleboxOverride("normal", sb);
        return lbl;
    }

    private static Label MakeSealLabel(string text) => MakeSealBadge(text, WuxiaTheme.Vermilion, 11);

    private void RefreshHeaderPips(Label userLbl, HBoxContainer pips, Label slotLbl)
    {
        userLbl.Text = $"通行令：{_session.Account?.Username ?? "--"}";
        slotLbl.Text = $"{_session.Characters.Count}/{GameConstants.MaxCharactersPerAccount}";
        foreach (var c in pips.GetChildren()) c.QueueFree();
        for (int i = 0; i < GameConstants.MaxCharactersPerAccount; i++)
        {
            pips.AddChild(new ColorRect
            {
                CustomMinimumSize = new Vector2(10, 10),
                Color = i < _session.Characters.Count ? WuxiaTheme.Gold : new Color(0.85f, 0.7f, 0.42f, 0.25f),
            });
        }
    }

    private void RefreshStageCard()
    {
        bool hasChars = _session.Characters.Count > 0;
        _emptyBanner.Visible = !hasChars;
        _emptyCtaWrap.Visible = !hasChars;
        _charCard.Visible = hasChars;
        _enterFooter.Visible = hasChars;
        if (!hasChars) return;

        var ch = _session.Characters.FirstOrDefault(c => c.Id == _selectedCharId) ?? _session.Characters[0];
        _selectedCharId = ch.Id;
        var sectLbl = GameDataCatalog.Shared.SectLabels.GetValueOrDefault(ch.Sect, ch.Sect);
        var facLbl = GameDataCatalog.Shared.FactionLabels.GetValueOrDefault(ch.Faction, ch.Faction);
        var genderLbl = ch.Gender == "female" ? "女侠" : "少侠";
        var mapName = GameDataCatalog.Shared.Maps.TryGetValue(ch.MapId, out var mc) ? mc.Name : ch.MapId;
        var wpId = ch.WeaponItemId ?? GameDataCatalog.Shared.Sects.GetValueOrDefault(ch.Sect)?.StarterWeaponId ?? "";
        var wpName = GameDataCatalog.Shared.GetItemDisplayName(wpId, ch.Faction);

        _selNameLbl.Text = ch.Name;
        _selFactionLbl.Text = facLbl;
        _selTitleLbl.Text = string.IsNullOrEmpty(ch.ActiveTitle) ? "初涉江湖" : ch.ActiveTitle;
        _selLvLbl.Text = ch.ParagonLevel > 0 ? $"Lv.{ch.Level} · 巅{ch.ParagonLevel}" : $"Lv.{ch.Level}";
        _selSectLbl.Text = $"{genderLbl} · {sectLbl}";
        _selTierLbl.Text = ch.JobTier == 0 ? "0转初入" : $"{ch.JobTier}转";
        _selMapLbl.Text = mapName;
        _selWpLbl.Text = ch.WeaponEnhance > 0 ? $"{wpName} +{ch.WeaponEnhance}" : wpName;
        _enterBtn.Text = $"◆ 以「{ch.Name}」踏入江湖 ◆";

        bool confirming = _pendingDeleteId == ch.Id;
        _deleteBtn.Visible = !confirming;
        _delHintLbl.Text = confirming ? "确认移除名录？" : "键位 ←/→ · 1–6 · Enter";
        _delConfirmBtn.Visible = confirming;
        _confirmDelCancelBtn.Visible = confirming;
        RefreshAnimHighlight();
        UpdateDirLabel();
    }

    private void RefreshAnimHighlight()
    {
        foreach (var (k, ab) in _animBtns)
        {
            if (k == _previewAnim) WuxiaTheme.StyleGoldButton(ab);
            else WuxiaTheme.StyleLacquerButton(ab);
        }
    }
}
