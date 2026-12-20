using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Client.Ui;

/// <summary>
/// 1:1 复刻 Web AuthScreen：
/// 1) 登录 / 注册宣纸画卷（login_bg.webp 背景、密码显隐、错误提示、回车提交）
/// 2) 选角演武台（character_bg.webp 背景、6 角色槽位卡片、实时 8 向拆层角色预览、旋转/动作切换、删除确认）
/// 3) 创角流程（6 门派卡片、少侠/女侠切换、0-5 转 & 双盟试穿预览）
/// </summary>
public sealed partial class AuthScreen : Control
{
    public event Action<CharacterSummary>? OnEnterWorldRequested;

    private readonly GameClientSession _session;
    private TextureRect _bgRect = null!;
    private Control _loginRoot = null!;
    private Control _charRoot = null!;

    // Login controls
    private bool _isRegister;
    private Button _loginTabBtn = null!;
    private Button _regTabBtn = null!;
    private LineEdit _userEdit = null!;
    private LineEdit _passEdit = null!;
    private Label _authErrLbl = null!;
    private Button _submitBtn = null!;

    // Character select / create controls
    private VBoxContainer _slotList = null!;
    private TextureRect _previewBody = null!;
    private TextureRect _previewWeapon = null!;
    private Label _previewNameLbl = null!;
    private Label _previewMetaLbl = null!;
    private Button _enterBtn = null!;
    private Button _deleteBtn = null!;
    private VBoxContainer _createPanel = null!;
    private VBoxContainer _selectInfoPanel = null!;
    private LineEdit _newCharNameEdit = null!;
    private Label _charErrLbl = null!;
    private string _selectedSect = "blade";
    private string _selectedGender = "male";
    private int _previewTier;
    private string _previewFaction = "righteous";
    private int _previewDir;
    private string _previewAnim = "idle";
    private double _animTime;
    private bool _isCreating;
    private string? _selectedCharId;
    private string? _pendingDeleteId;

    public AuthScreen(GameClientSession session)
    {
        _session = session;
        SetAnchorsPreset(LayoutPreset.FullRect);
        MouseFilter = MouseFilterEnum.Stop;
    }

    public override void _Ready()
    {
        IsoAssetRegistry.Shared.EnsureInitialized();

        _bgRect = new TextureRect
        {
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCovered,
            Texture = WuxiaTheme.LoadTextureDirect("res://assets/ui/login_bg.webp"),
        };
        _bgRect.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(_bgRect);

        // Soft warm vignette overlay for readability
        var tint = new ColorRect { Color = new Color(0.08f, 0.11f, 0.12f, 0.18f), MouseFilter = MouseFilterEnum.Ignore };
        tint.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(tint);

        BuildLoginPanel();
        BuildCharSelectPanel();
        ShowLoginView();
    }

    public void ShowNotice(string message)
    {
        _authErrLbl.Text = message;
        _authErrLbl.Visible = !string.IsNullOrEmpty(message);
    }

    private void BuildLoginPanel()
    {
        _loginRoot = new CenterContainer();
        _loginRoot.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(_loginRoot);

        var card = new PanelContainer { CustomMinimumSize = new Vector2(420, 0) };
        card.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(14, strongBorder: true));
        _loginRoot.AddChild(card);

        var vb = new VBoxContainer();
        vb.AddThemeConstantOverride("separation", 14);
        card.AddChild(vb);

        var titleBox = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        var title = WuxiaTheme.MakeTitleLabel("墨雪江湖", 36, WuxiaTheme.Ink);
        title.HorizontalAlignment = HorizontalAlignment.Center;
        var sub = new Label { Text = "阳光青野 · 桃花酒肆 · 少年豪气", HorizontalAlignment = HorizontalAlignment.Center };
        sub.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
        titleBox.AddChild(title);
        titleBox.AddChild(sub);
        vb.AddChild(titleBox);

        var tabs = new HBoxContainer();
        tabs.AddThemeConstantOverride("separation", 8);
        _loginTabBtn = new Button { Text = "侠客登录", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _regTabBtn = new Button { Text = "注册新号", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _loginTabBtn.Pressed += () => SetAuthMode(false);
        _regTabBtn.Pressed += () => SetAuthMode(true);
        tabs.AddChild(_loginTabBtn);
        tabs.AddChild(_regTabBtn);
        vb.AddChild(tabs);

        var uLabel = new Label { Text = "江湖账号" };
        _userEdit = new LineEdit { PlaceholderText = "3–16 位字母、数字、下划线或中文" };
        var pLabel = new Label { Text = "通行口令" };
        var passRow = new HBoxContainer();
        _passEdit = new LineEdit { PlaceholderText = "6–64 位密码", Secret = true, SizeFlagsHorizontal = SizeFlags.ExpandFill };
        var eyeBtn = new Button { Text = "显" };
        eyeBtn.Pressed += () => { _passEdit.Secret = !_passEdit.Secret; eyeBtn.Text = _passEdit.Secret ? "显" : "隐"; };
        passRow.AddChild(_passEdit);
        passRow.AddChild(eyeBtn);

        _userEdit.TextSubmitted += _ => SubmitAuthAsync();
        _passEdit.TextSubmitted += _ => SubmitAuthAsync();

        vb.AddChild(uLabel);
        vb.AddChild(_userEdit);
        vb.AddChild(pLabel);
        vb.AddChild(passRow);

        _authErrLbl = new Label { Visible = false, AutowrapMode = TextServer.AutowrapMode.Word };
        _authErrLbl.AddThemeColorOverride("font_color", WuxiaTheme.Vermilion);
        vb.AddChild(_authErrLbl);

        _submitBtn = new Button { Text = "踏入江湖", CustomMinimumSize = new Vector2(0, 42) };
        WuxiaTheme.StylePrimaryButton(_submitBtn, WuxiaTheme.Celadon);
        _submitBtn.Pressed += SubmitAuthAsync;
        vb.AddChild(_submitBtn);

        var footer = new Label { Text = "Godot 4.8 .NET 原生客户端 · LiteNetLib + MemoryPack", HorizontalAlignment = HorizontalAlignment.Center };
        footer.AddThemeFontSizeOverride("font_size", 11);
        footer.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
        vb.AddChild(footer);

        SetAuthMode(false);
    }

    private void SetAuthMode(bool isReg)
    {
        _isRegister = isReg;
        _authErrLbl.Visible = false;
        _submitBtn.Text = isReg ? "注册并进入演武台" : "踏入江湖";
        if (!isReg)
        {
            WuxiaTheme.StylePrimaryButton(_loginTabBtn, WuxiaTheme.Celadon);
            _regTabBtn.RemoveThemeStyleboxOverride("normal");
            _regTabBtn.RemoveThemeColorOverride("font_color");
        }
        else
        {
            WuxiaTheme.StylePrimaryButton(_regTabBtn, WuxiaTheme.Celadon);
            _loginTabBtn.RemoveThemeStyleboxOverride("normal");
            _loginTabBtn.RemoveThemeColorOverride("font_color");
        }
    }

    private async void SubmitAuthAsync()
    {
        var u = _userEdit.Text.Trim();
        var p = _passEdit.Text;
        if (string.IsNullOrEmpty(u) || string.IsNullOrEmpty(p))
        {
            ShowNotice("请输入账号与密码");
            return;
        }
        _submitBtn.Disabled = true;
        _authErrLbl.Visible = false;
        var res = await _session.RegisterOrLoginAsync(_isRegister, u, p);
        if (!res.Ok)
        {
            _submitBtn.Disabled = false;
            ShowNotice(res.Error ?? "登录失败");
            return;
        }
        await _session.FetchCharactersAsync();
        _submitBtn.Disabled = false;
        ShowCharSelectView();
    }

    private void BuildCharSelectPanel()
    {
        _charRoot = new MarginContainer { Visible = false };
        _charRoot.SetAnchorsPreset(LayoutPreset.FullRect);
        _charRoot.AddThemeConstantOverride("margin_left", 36);
        _charRoot.AddThemeConstantOverride("margin_right", 36);
        _charRoot.AddThemeConstantOverride("margin_top", 28);
        _charRoot.AddThemeConstantOverride("margin_bottom", 28);
        AddChild(_charRoot);

        var hbox = new HBoxContainer();
        hbox.AddThemeConstantOverride("separation", 24);
        _charRoot.AddChild(hbox);

        // Left: Character slots list (up to 6)
        var leftCard = new PanelContainer { CustomMinimumSize = new Vector2(300, 0) };
        leftCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(12));
        hbox.AddChild(leftCard);

        var leftVb = new VBoxContainer();
        leftVb.AddThemeConstantOverride("separation", 10);
        leftCard.AddChild(leftVb);

        leftVb.AddChild(WuxiaTheme.MakeTitleLabel("演武台 · 侠客名册", 18, WuxiaTheme.GoldSoft));
        _slotList = new VBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _slotList.AddThemeConstantOverride("separation", 8);
        leftVb.AddChild(_slotList);

        var newBtn = new Button { Text = "+ 创立新侠客" };
        WuxiaTheme.StyleGoldButton(newBtn);
        newBtn.Pressed += () => { _isCreating = true; RefreshCharSelectUi(); };
        leftVb.AddChild(newBtn);

        var logoutBtn = new Button { Text = "切换账号" };
        logoutBtn.Pressed += ShowLoginView;
        leftVb.AddChild(logoutBtn);

        // Center: Live 8-dir layered sprite stage preview
        var centerVb = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, Alignment = BoxContainer.AlignmentMode.Center };
        hbox.AddChild(centerVb);

        _previewNameLbl = WuxiaTheme.MakeTitleLabel("少侠", 28, WuxiaTheme.GoldSoft);
        _previewNameLbl.HorizontalAlignment = HorizontalAlignment.Center;
        _previewMetaLbl = new Label { HorizontalAlignment = HorizontalAlignment.Center };
        _previewMetaLbl.AddThemeColorOverride("font_color", WuxiaTheme.TextLight);
        centerVb.AddChild(_previewNameLbl);
        centerVb.AddChild(_previewMetaLbl);

        var stageFrame = new Control { CustomMinimumSize = new Vector2(360, 380), SizeFlagsHorizontal = SizeFlags.ShrinkCenter };
        _previewBody = new TextureRect { CustomMinimumSize = new Vector2(360, 360), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered };
        _previewWeapon = new TextureRect { CustomMinimumSize = new Vector2(360, 360), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered };
        stageFrame.AddChild(_previewBody);
        stageFrame.AddChild(_previewWeapon);
        centerVb.AddChild(stageFrame);

        var stageCtrl = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        stageCtrl.AddThemeConstantOverride("separation", 8);
        var rotL = new Button { Text = "◀ 旋转" };
        var rotR = new Button { Text = "旋转 ▶" };
        var idleBtn = new Button { Text = "站姿" };
        var runBtn = new Button { Text = "奔跑" };
        var slashBtn = new Button { Text = "挥招" };
        rotL.Pressed += () => _previewDir = (_previewDir + 7) % 8;
        rotR.Pressed += () => _previewDir = (_previewDir + 1) % 8;
        idleBtn.Pressed += () => _previewAnim = "idle";
        runBtn.Pressed += () => _previewAnim = "run";
        slashBtn.Pressed += () => _previewAnim = "slash";
        stageCtrl.AddChild(rotL);
        stageCtrl.AddChild(idleBtn);
        stageCtrl.AddChild(runBtn);
        stageCtrl.AddChild(slashBtn);
        stageCtrl.AddChild(rotR);
        centerVb.AddChild(stageCtrl);

        // Right: Selected char summary OR create character panel
        var rightCard = new PanelContainer { CustomMinimumSize = new Vector2(340, 0) };
        rightCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(12, strongBorder: true));
        hbox.AddChild(rightCard);

        var rightVb = new VBoxContainer();
        rightVb.AddThemeConstantOverride("separation", 10);
        rightCard.AddChild(rightVb);

        _selectInfoPanel = new VBoxContainer();
        _selectInfoPanel.AddThemeConstantOverride("separation", 12);
        rightVb.AddChild(_selectInfoPanel);

        _selectInfoPanel.AddChild(WuxiaTheme.MakeTitleLabel("整装待发", 20, WuxiaTheme.Ink));
        var enterTip = new Label { Text = "选择左侧侠客踏入青墨镇。支持最多 6 名角色同账号切换。", AutowrapMode = TextServer.AutowrapMode.Word };
        enterTip.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
        _selectInfoPanel.AddChild(enterTip);

        _enterBtn = new Button { Text = "进入江湖", CustomMinimumSize = new Vector2(0, 44) };
        WuxiaTheme.StylePrimaryButton(_enterBtn, WuxiaTheme.Celadon);
        _enterBtn.Pressed += () =>
        {
            var ch = _session.Characters.FirstOrDefault(c => c.Id == _selectedCharId);
            if (ch is not null) OnEnterWorldRequested?.Invoke(ch);
        };
        _selectInfoPanel.AddChild(_enterBtn);

        _deleteBtn = new Button { Text = "删除角色" };
        WuxiaTheme.StyleDangerButton(_deleteBtn);
        _deleteBtn.Pressed += OnDeleteClicked;
        _selectInfoPanel.AddChild(_deleteBtn);

        // Create character form
        _createPanel = new VBoxContainer { Visible = false };
        _createPanel.AddThemeConstantOverride("separation", 8);
        rightVb.AddChild(_createPanel);
        _createPanel.AddChild(WuxiaTheme.MakeTitleLabel("创立新侠客", 20, WuxiaTheme.Ink));

        _newCharNameEdit = new LineEdit { PlaceholderText = "侠客名号（2–10 字）" };
        _createPanel.AddChild(_newCharNameEdit);

        _createPanel.AddChild(new Label { Text = "选择门派（全六大门派）" });
        var sectGrid = new GridContainer { Columns = 3 };
        sectGrid.AddThemeConstantOverride("h_separation", 6);
        sectGrid.AddThemeConstantOverride("v_separation", 6);
        foreach (var sectId in GameDataCatalog.Shared.AllSectIds)
        {
            var lbl = GameDataCatalog.Shared.SectLabels.GetValueOrDefault(sectId, sectId);
            var b = new Button { Text = lbl, SizeFlagsHorizontal = SizeFlags.ExpandFill };
            b.Pressed += () => { _selectedSect = sectId; RefreshCreateSummary(); };
            sectGrid.AddChild(b);
        }
        _createPanel.AddChild(sectGrid);

        var genderRow = new HBoxContainer();
        genderRow.AddThemeConstantOverride("separation", 8);
        var maleBtn = new Button { Text = "少侠", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        var femaleBtn = new Button { Text = "女侠", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        maleBtn.Pressed += () => { _selectedGender = "male"; RefreshCreateSummary(); };
        femaleBtn.Pressed += () => { _selectedGender = "female"; RefreshCreateSummary(); };
        genderRow.AddChild(maleBtn);
        genderRow.AddChild(femaleBtn);
        _createPanel.AddChild(genderRow);

        _createPanel.AddChild(new Label { Text = "试穿转职 / 阵营预览" });
        var tierRow = new HBoxContainer();
        for (int t = 0; t <= 5; t++)
        {
            int tier = t;
            var tb = new Button { Text = $"{t}转", SizeFlagsHorizontal = SizeFlags.ExpandFill };
            tb.Pressed += () => { _previewTier = tier; RefreshCreateSummary(); };
            tierRow.AddChild(tb);
        }
        _createPanel.AddChild(tierRow);

        var facRow = new HBoxContainer();
        var rBtn = new Button { Text = "青云正盟", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        var eBtn = new Button { Text = "赤霄豪盟", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        rBtn.Pressed += () => _previewFaction = "righteous";
        eBtn.Pressed += () => _previewFaction = "evil";
        facRow.AddChild(rBtn);
        facRow.AddChild(eBtn);
        _createPanel.AddChild(facRow);

        _charErrLbl = new Label { Visible = false, AutowrapMode = TextServer.AutowrapMode.Word };
        _charErrLbl.AddThemeColorOverride("font_color", WuxiaTheme.Vermilion);
        _createPanel.AddChild(_charErrLbl);

        var doCreateBtn = new Button { Text = "确认创建并入世", CustomMinimumSize = new Vector2(0, 40) };
        WuxiaTheme.StylePrimaryButton(doCreateBtn, WuxiaTheme.Celadon);
        doCreateBtn.Pressed += SubmitCreateCharacterAsync;
        _createPanel.AddChild(doCreateBtn);

        var cancelCreateBtn = new Button { Text = "返回名册" };
        cancelCreateBtn.Pressed += () => { _isCreating = false; RefreshCharSelectUi(); };
        _createPanel.AddChild(cancelCreateBtn);
    }

    private void ShowLoginView()
    {
        _bgRect.Texture = WuxiaTheme.LoadTextureDirect("res://assets/ui/login_bg.webp");
        _loginRoot.Visible = true;
        _charRoot.Visible = false;
    }

    private void ShowCharSelectView()
    {
        _bgRect.Texture = WuxiaTheme.LoadTextureDirect("res://assets/ui/character_bg.webp");
        _loginRoot.Visible = false;
        _charRoot.Visible = true;
        _selectedCharId = _session.Characters.FirstOrDefault()?.Id;
        _isCreating = _session.Characters.Count == 0;
        RefreshCharSelectUi();
    }

    private void RefreshCharSelectUi()
    {
        foreach (var c in _slotList.GetChildren()) c.QueueFree();
        foreach (var ch in _session.Characters)
        {
            var sectLbl = GameDataCatalog.Shared.SectLabels.GetValueOrDefault(ch.Sect, ch.Sect);
            var mapLbl = GameDataCatalog.Shared.Maps.TryGetValue(ch.MapId, out var mc) ? mc.Name : ch.MapId;
            var btn = new Button
            {
                Text = $"{ch.Name}\nLv.{ch.Level} · {sectLbl} · {mapLbl}",
                Alignment = HorizontalAlignment.Left,
                CustomMinimumSize = new Vector2(0, 54),
            };
            if (ch.Id == _selectedCharId && !_isCreating) WuxiaTheme.StylePrimaryButton(btn, WuxiaTheme.Celadon);
            btn.Pressed += () => { _selectedCharId = ch.Id; _isCreating = false; _pendingDeleteId = null; RefreshCharSelectUi(); };
            _slotList.AddChild(btn);
        }

        _createPanel.Visible = _isCreating;
        _selectInfoPanel.Visible = !_isCreating;
        _enterBtn.Disabled = _selectedCharId is null;
        _deleteBtn.Disabled = _selectedCharId is null;
        _deleteBtn.Text = _pendingDeleteId == _selectedCharId && _selectedCharId is not null ? "再次点击确认删除" : "删除角色";
        RefreshCreateSummary();
    }

    private void RefreshCreateSummary()
    {
        if (_isCreating)
        {
            var sectCfg = GameDataCatalog.Shared.Sects.GetValueOrDefault(_selectedSect);
            var genderLbl = _selectedGender == "female" ? "女侠" : "少侠";
            _previewNameLbl.Text = $"{sectCfg?.Name ?? _selectedSect} · {genderLbl}";
            _previewMetaLbl.Text = sectCfg is not null ? $"{string.Join(" / ", sectCfg.Poem)}" : "";
        }
        else
        {
            var ch = _session.Characters.FirstOrDefault(c => c.Id == _selectedCharId);
            if (ch is null) { _previewNameLbl.Text = "请选择角色"; _previewMetaLbl.Text = ""; return; }
            var sectLbl = GameDataCatalog.Shared.SectLabels.GetValueOrDefault(ch.Sect, ch.Sect);
            var facLbl = GameDataCatalog.Shared.FactionLabels.GetValueOrDefault(ch.Faction, ch.Faction);
            _previewNameLbl.Text = ch.Name;
            _previewMetaLbl.Text = $"Lv.{ch.Level} · {sectLbl} · {ch.JobTier}转 · {facLbl}";
        }
    }

    private async void SubmitCreateCharacterAsync()
    {
        var name = _newCharNameEdit.Text.Trim();
        _charErrLbl.Visible = false;
        var res = await _session.CreateCharacterAsync(name, _selectedSect, _selectedGender);
        if (!res.Ok)
        {
            _charErrLbl.Text = res.Error ?? "创建失败";
            _charErrLbl.Visible = true;
            return;
        }
        await _session.FetchCharactersAsync();
        _selectedCharId = res.Character?.Id;
        _isCreating = false;
        _newCharNameEdit.Text = "";
        RefreshCharSelectUi();
    }

    private async void OnDeleteClicked()
    {
        if (_selectedCharId is null) return;
        if (_pendingDeleteId != _selectedCharId)
        {
            _pendingDeleteId = _selectedCharId;
            _deleteBtn.Text = "再次点击确认删除";
            return;
        }
        await _session.DeleteCharacterAsync(_selectedCharId);
        await _session.FetchCharactersAsync();
        _pendingDeleteId = null;
        _selectedCharId = _session.Characters.FirstOrDefault()?.Id;
        _isCreating = _session.Characters.Count == 0;
        RefreshCharSelectUi();
    }

    public override void _Process(double delta)
    {
        if (!_charRoot.Visible) return;
        string sect = _selectedSect, gender = _selectedGender, faction = _previewFaction;
        string? weaponId = null;
        int tier = _previewTier;
        if (!_isCreating)
        {
            var ch = _session.Characters.FirstOrDefault(c => c.Id == _selectedCharId);
            if (ch is null) return;
            sect = ch.Sect; gender = ch.Gender; faction = ch.Faction; tier = ch.JobTier; weaponId = ch.WeaponItemId;
        }

        var bodySheet = IsoAssetRegistry.Shared.GetCharacterSheet(sect, gender, tier, faction);
        if (bodySheet is null) return;
        float fps = bodySheet.States.TryGetValue(_previewAnim, out var spec) ? spec.Fps : 5f;
        _animTime += delta * fps;
        _previewBody.Texture = bodySheet.GetStateFrame(_previewDir, _previewAnim, _animTime);

        if (bodySheet.SplitWeapon)
        {
            var wpSheet = IsoAssetRegistry.Shared.GetWeaponSheet(weaponId, sect, faction);
            _previewWeapon.Texture = wpSheet?.GetStateFrame(_previewDir, _previewAnim, _animTime);
            _previewWeapon.Visible = _previewWeapon.Texture is not null;
        }
        else
        {
            _previewWeapon.Visible = false;
        }
    }
}
