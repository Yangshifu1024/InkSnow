using Godot;
using InkSnow.Shared.Data;

namespace InkSnow.Client.Ui;

public sealed partial class AuthScreen
{
    private void BuildCreateView()
    {
        _createRoot = new MarginContainer { Visible = false };
        _createRoot.SetAnchorsPreset(LayoutPreset.FullRect);
        _createRoot.AddThemeConstantOverride("margin_left", 24);
        _createRoot.AddThemeConstantOverride("margin_right", 24);
        _createRoot.AddThemeConstantOverride("margin_top", 16);
        _createRoot.AddThemeConstantOverride("margin_bottom", 18);
        AddChild(_createRoot);

        var outerVb = new VBoxContainer();
        outerVb.AddThemeConstantOverride("separation", 12);
        _createRoot.AddChild(outerVb);

        var (header, userLbl, pips, slotLbl) = BuildStageHeader("墨雪堂 · 六宗拜师殿");
        _createUserLbl = userLbl; _createPips = pips; _createSlotLbl = slotLbl;
        outerVb.AddChild(header);

        var split = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        split.AddThemeConstantOverride("separation", 18);
        outerVb.AddChild(split);

        // Left Xuan-paper sect selector card
        var leftCard = new PanelContainer { CustomMinimumSize = new Vector2(408, 0) };
        leftCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(16, strongBorder: true));
        split.AddChild(leftCard);

        var lvb = new VBoxContainer();
        lvb.AddThemeConstantOverride("separation", 8);
        leftCard.AddChild(lvb);

        var lh = new HBoxContainer();
        var lt = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        lt.AddChild(WuxiaTheme.MakeTitleLabel("六大门派 · 择宗", 17, Color.FromHtml("#1f272b")));
        var lsub = new Label { Text = "点选门派，演武台即刻试穿" };
        lsub.AddThemeFontSizeOverride("font_size", 11);
        lsub.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
        lt.AddChild(lsub);
        _maleBtn = new Button { Text = "少侠" };
        _femaleBtn = new Button { Text = "女侠" };
        _maleBtn.Pressed += () => { _selectedGender = "male"; RefreshCreateUi(); };
        _femaleBtn.Pressed += () => { _selectedGender = "female"; RefreshCreateUi(); };
        lh.AddChild(lt); lh.AddChild(_maleBtn); lh.AddChild(_femaleBtn);
        lvb.AddChild(lh);
        lvb.AddChild(new HSeparator());

        var sectList = new VBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        sectList.AddThemeConstantOverride("separation", 6);
        foreach (var sectId in GameDataCatalog.Shared.AllSectIds)
        {
            var cfg = GameDataCatalog.Shared.Sects.GetValueOrDefault(sectId);
            var btn = new Button
            {
                CustomMinimumSize = new Vector2(0, 58),
                SizeFlagsHorizontal = SizeFlags.ExpandFill,
            };
            var inner = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
            inner.SetAnchorsPreset(LayoutPreset.FullRect);
            inner.OffsetLeft = 10; inner.OffsetRight = -10; inner.OffsetTop = 5; inner.OffsetBottom = -5;
            var topLine = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
            var sTitle = WuxiaTheme.MakeTitleLabel(cfg?.Name ?? sectId, 13, Color.FromHtml("#1f272b"));
            sTitle.MouseFilter = MouseFilterEnum.Ignore;
            sTitle.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            var wpLbl = new Label { Text = cfg?.WeaponLabel ?? "", MouseFilter = MouseFilterEnum.Ignore };
            wpLbl.AddThemeFontSizeOverride("font_size", 10);
            wpLbl.AddThemeColorOverride("font_color", Color.FromHtml("#7d4f1c"));
            topLine.AddChild(sTitle); topLine.AddChild(wpLbl);
            var sDesc = new Label { Text = cfg?.Summary ?? "", AutowrapMode = TextServer.AutowrapMode.Word, MouseFilter = MouseFilterEnum.Ignore };
            sDesc.AddThemeFontSizeOverride("font_size", 10);
            sDesc.AddThemeColorOverride("font_color", Color.FromHtml("#5a5042"));
            inner.AddChild(topLine); inner.AddChild(sDesc);
            btn.AddChild(inner);
            btn.Pressed += () => { _selectedSect = sectId; RefreshCreateUi(); };
            _sectBtns[sectId] = btn;
            sectList.AddChild(btn);
        }
        lvb.AddChild(sectList);

        var poemBox = new PanelContainer();
        poemBox.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(Color.FromHtml("#f3ead6"), new Color(0.6f, 0.45f, 0.21f, 0.25f), 1, 10));
        var pvb = new VBoxContainer();
        _poemLbl = WuxiaTheme.MakeTitleLabel("", 13, Color.FromHtml("#2b241c"));
        _sectSummaryLbl = new Label { AutowrapMode = TextServer.AutowrapMode.Word };
        _sectSummaryLbl.AddThemeFontSizeOverride("font_size", 11);
        _sectSummaryLbl.AddThemeColorOverride("font_color", Color.FromHtml("#4a4236"));
        pvb.AddChild(_poemLbl); pvb.AddChild(_sectSummaryLbl);
        poemBox.AddChild(pvb);
        lvb.AddChild(poemBox);

        var lfoot = new HBoxContainer();
        var backBtn = new Button { Text = "← 返回演武台" };
        backBtn.Pressed += () => { _isCreating = false; ShowStageView(); };
        var facHint = new Label { Text = "Lv.10 分青云 / 赤霄", SizeFlagsHorizontal = SizeFlags.ExpandFill, HorizontalAlignment = HorizontalAlignment.Right };
        facHint.AddThemeFontSizeOverride("font_size", 11);
        facHint.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
        lfoot.AddChild(backBtn); lfoot.AddChild(facHint);
        lvb.AddChild(lfoot);

        // Right transparent try-on stage (NO opaque panel box!)
        var rvb = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        rvb.AddThemeConstantOverride("separation", 8);
        split.AddChild(rvb);

        var barRow = new HBoxContainer();
        var tierBar = new PanelContainer();
        tierBar.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(12));
        var tbh = new HBoxContainer();
        tbh.AddThemeConstantOverride("separation", 4);
        string[] tierNames = ["0转初入", "一转", "二转", "三转", "四转", "五转"];
        for (int t = 0; t <= 5; t++)
        {
            int tier = t;
            var tb = new Button { Text = tierNames[t] };
            tb.AddThemeFontSizeOverride("font_size", 11);
            WuxiaTheme.StyleLacquerButton(tb);
            tb.Pressed += () => { _previewTier = tier; RefreshCreateUi(); };
            _tierBtns[t] = tb;
            tbh.AddChild(tb);
        }
        tbh.AddChild(new VSeparator());
        _facRighteousBtn = new Button { Text = "青云" };
        _facEvilBtn = new Button { Text = "赤霄" };
        _facRighteousBtn.AddThemeFontSizeOverride("font_size", 11);
        _facEvilBtn.AddThemeFontSizeOverride("font_size", 11);
        _facRighteousBtn.Pressed += () => { _previewFaction = "righteous"; if (_previewTier == 0) _previewTier = 1; RefreshCreateUi(); };
        _facEvilBtn.Pressed += () => { _previewFaction = "evil"; if (_previewTier == 0) _previewTier = 1; RefreshCreateUi(); };
        tbh.AddChild(_facRighteousBtn); tbh.AddChild(_facEvilBtn);
        tierBar.AddChild(tbh);
        barRow.AddChild(tierBar);

        var metaPill = new PanelContainer { SizeFlagsHorizontal = SizeFlags.ShrinkEnd };
        metaPill.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(12));
        _tryOnMetaLbl = new Label { Text = "少侠 · 断雪门  |  左右拖拽 8 向转身" };
        _tryOnMetaLbl.AddThemeFontSizeOverride("font_size", 11);
        _tryOnMetaLbl.AddThemeColorOverride("font_color", Color.FromHtml("#f6dfad"));
        metaPill.AddChild(_tryOnMetaLbl);
        barRow.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        barRow.AddChild(metaPill);
        rvb.AddChild(barRow);

        _tryOnStage = new StageCanvas { OwnerScreen = this, TryOnMode = true, SizeFlagsVertical = SizeFlags.ExpandFill };
        rvb.AddChild(_tryOnStage);

        var ctrlWrap = new CenterContainer();
        var ctrlPill = new PanelContainer();
        ctrlPill.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(12));
        var ctrlRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        ctrlRow.AddThemeConstantOverride("separation", 6);
        var tRotL = new Button { Text = "↺" };
        WuxiaTheme.StyleLacquerButton(tRotL);
        _tryOnDirLbl = new Label { Text = "正南", CustomMinimumSize = new Vector2(46, 0), HorizontalAlignment = HorizontalAlignment.Center };
        _tryOnDirLbl.AddThemeColorOverride("font_color", Color.FromHtml("#fff8ea"));
        var tRotR = new Button { Text = "↻" };
        WuxiaTheme.StyleLacquerButton(tRotR);
        tRotL.Pressed += () => { _previewDir = (_previewDir + 7) % 8; UpdateDirLabel(); };
        tRotR.Pressed += () => { _previewDir = (_previewDir + 1) % 8; UpdateDirLabel(); };
        ctrlRow.AddChild(tRotL); ctrlRow.AddChild(_tryOnDirLbl); ctrlRow.AddChild(tRotR);
        ctrlPill.AddChild(ctrlRow);
        ctrlWrap.AddChild(ctrlPill);
        rvb.AddChild(ctrlWrap);

        _createErrLbl = new Label { Visible = false };
        _createErrLbl.AddThemeColorOverride("font_color", Color.FromHtml("#ffb4a9"));
        rvb.AddChild(_createErrLbl);

        var formBar = new PanelContainer();
        formBar.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(14));
        var fh = new HBoxContainer();
        fh.AddThemeConstantOverride("separation", 10);
        _newCharNameEdit = new LineEdit { PlaceholderText = "输入侠客名号（2–10 位）", SizeFlagsHorizontal = SizeFlags.ExpandFill, CustomMinimumSize = new Vector2(0, 40) };
        _newCharNameEdit.TextSubmitted += _ => SubmitCreateCharacterAsync();
        var randBtn = new Button { Text = "随机名号", CustomMinimumSize = new Vector2(92, 40) };
        WuxiaTheme.StyleLacquerButton(randBtn);
        randBtn.Pressed += () =>
        {
            string[] surnames = ["沈", "苏", "叶", "顾", "林", "陆", "楚", "白", "江", "谢", "温", "秦"];
            string[] names = ["听雪", "青崖", "流云", "孤舟", "问剑", "惊鸿", "清风", "墨白", "疏影", "寒梅", "长风", "知秋"];
            _newCharNameEdit.Text = surnames[Random.Shared.Next(surnames.Length)] + names[Random.Shared.Next(names.Length)];
        };
        _doCreateBtn = new Button { Text = "确认拜入「断雪门」", CustomMinimumSize = new Vector2(200, 40) };
        WuxiaTheme.StylePrimaryButton(_doCreateBtn, WuxiaTheme.Vermilion);
        _doCreateBtn.Pressed += SubmitCreateCharacterAsync;
        fh.AddChild(_newCharNameEdit); fh.AddChild(randBtn); fh.AddChild(_doCreateBtn);
        formBar.AddChild(fh);
        rvb.AddChild(formBar);
    }

    private void RefreshCreateUi()
    {
        var sectCfg = GameDataCatalog.Shared.Sects.GetValueOrDefault(_selectedSect);
        var gLbl = _selectedGender == "female" ? "女侠" : "少侠";
        var sName = GameDataCatalog.Shared.SectLabels.GetValueOrDefault(_selectedSect, _selectedSect);
        foreach (var (id, btn) in _sectBtns)
        {
            bool active = id == _selectedSect;
            btn.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(
                active ? Color.FromHtml("#fffaf0") : Color.FromHtml("#f7efde"),
                active ? WuxiaTheme.Vermilion : new Color(0.6f, 0.45f, 0.21f, 0.35f),
                active ? 2 : 1, 10));
            btn.AddThemeStyleboxOverride("hover", WuxiaTheme.MakePaperButtonStyle(
                Color.FromHtml("#fffaf0"), WuxiaTheme.Gold, active ? 2 : 1, 10));
        }
        if (_selectedGender == "male") { WuxiaTheme.StylePrimaryButton(_maleBtn, WuxiaTheme.Vermilion); _femaleBtn.RemoveThemeStyleboxOverride("normal"); }
        else { WuxiaTheme.StylePrimaryButton(_femaleBtn, WuxiaTheme.Vermilion); _maleBtn.RemoveThemeStyleboxOverride("normal"); }

        for (int t = 0; t < _tierBtns.Length; t++)
        {
            if (t == _previewTier) WuxiaTheme.StyleGoldButton(_tierBtns[t]);
            else WuxiaTheme.StyleLacquerButton(_tierBtns[t]);
        }
        if (_previewFaction == "righteous")
        {
            WuxiaTheme.StylePrimaryButton(_facRighteousBtn, WuxiaTheme.Azure);
            WuxiaTheme.StyleLacquerButton(_facEvilBtn);
        }
        else
        {
            WuxiaTheme.StylePrimaryButton(_facEvilBtn, WuxiaTheme.Vermilion);
            WuxiaTheme.StyleLacquerButton(_facRighteousBtn);
        }

        _poemLbl.Text = sectCfg is not null ? string.Join("  ", sectCfg.Poem) : "";
        _sectSummaryLbl.Text = sectCfg?.Summary ?? "";
        _tryOnMetaLbl.Text = $"{gLbl} · {sName}  |  左右拖拽 8 向转身";
        _doCreateBtn.Text = $"确认拜入「{sName}」";
        UpdateDirLabel();
    }
}
