using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Client.Ui;

/// <summary>
/// 1:1 复刻 Web AuthScreen：
/// 1) 登录 / 注册双栏宣纸画卷（login_bg.webp + 左暗渐变 + 飘落桃花 + 左侧朱印大标题 + 右侧宣纸卷轴卡）
/// 2) 晴雪演武台 · 六席同台实景选角（character_bg.webp + 6 错落石砖席位 + 虚位铜金圆阵 + 实时 8 向身体/兵器/披风 + 右侧松烟漆器档案浮卡 + 底部居中踏入江湖）
/// 3) 六宗拜师殿 · 透明演武台试穿创角（左侧宣纸门派卡 + 右侧无黑框透明实时试穿 + 0-5转/青云赤霄 + 底部拜入栏）
/// </summary>
public sealed partial class AuthScreen : Control
{
    public event Action<CharacterSummary>? OnEnterWorldRequested;

    private static readonly string[] DirLabels = ["正南", "西南", "正西", "西北", "正北", "东北", "正东", "东南"];

    private readonly GameClientSession _session;
    private TextureRect _bgRect = null!;
    private TextureRect _scrimRect = null!;
    private Control _loginRoot = null!;
    private Control _stageRoot = null!;
    private Control _createRoot = null!;
    private StageCanvas _rosterStage = null!;
    private StageCanvas _tryOnStage = null!;

    // Login controls
    private bool _isRegister;
    private Button _loginTabBtn = null!, _regTabBtn = null!;
    private Label _cardTitleLbl = null!, _cardSealLbl = null!;
    private LineEdit _userEdit = null!, _passEdit = null!;
    private Label _authErrLbl = null!;
    private Button _submitBtn = null!;

    // Roster stage controls
    private Label _stageUserLbl = null!, _stageSlotLbl = null!, _createUserLbl = null!, _createSlotLbl = null!;
    private HBoxContainer _stagePips = null!, _createPips = null!;
    private Control _emptyBanner = null!, _emptyCtaWrap = null!;
    private PanelContainer _charCard = null!;
    private HBoxContainer _enterFooter = null!;
    private Label _selNameLbl = null!, _selTitleLbl = null!, _selLvLbl = null!;
    private Label _selFactionLbl = null!, _selSectLbl = null!, _selTierLbl = null!, _selMapLbl = null!, _selWpLbl = null!;
    private Label _stageDirLbl = null!, _tryOnDirLbl = null!, _tryOnMetaLbl = null!;
    private Button _enterBtn = null!, _deleteBtn = null!, _confirmDelCancelBtn = null!;
    private Button _delConfirmBtn = null!;
    private Label _delHintLbl = null!;

    // Create controls
    private readonly Dictionary<string, Button> _sectBtns = new(StringComparer.Ordinal);
    private readonly Dictionary<string, Button> _animBtns = new(StringComparer.Ordinal);
    private readonly Button[] _tierBtns = new Button[6];
    private Button _facRighteousBtn = null!, _facEvilBtn = null!;
    private Button _maleBtn = null!, _femaleBtn = null!;
    private Label _poemLbl = null!, _sectSummaryLbl = null!, _createErrLbl = null!;
    private LineEdit _newCharNameEdit = null!;
    private Button _doCreateBtn = null!;

    // State
    private string _selectedSect = "blade";
    private string _selectedGender = "male";
    private int _previewTier;
    private string _previewFaction = "righteous";
    private int _previewDir;
    private string _previewAnim = "idle";
    private double _slashShowcaseUntil;
    private string? _selectedCharId;
    private string? _pendingDeleteId;
    private bool _isCreating;

    public AuthScreen(GameClientSession session)
    {
        _session = session;
        Theme = WuxiaTheme.GetGlobalTheme();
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
            Texture = IsoAssetRegistry.Shared.GetTexture("res://assets/ui/login_bg.webp"),
        };
        _bgRect.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(_bgRect);

        _scrimRect = new TextureRect { ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, MouseFilter = MouseFilterEnum.Ignore };
        _scrimRect.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(_scrimRect);

        var petals = new PetalsOverlay();
        petals.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(petals);

        BuildLoginView();
        BuildStageView();
        BuildCreateView();
        ShowLoginView();
    }

    public void ShowNotice(string message)
    {
        _authErrLbl.Text = message;
        _authErrLbl.Visible = !string.IsNullOrEmpty(message);
    }

    // Helpers for live automated playtest
    public void SetLoginFieldsForTest(string user, string pass, bool register)
    {
        SetAuthMode(register);
        _userEdit.Text = user;
        _passEdit.Text = pass;
    }
    public void OpenCreateForTest() => EnterCreateMode();
    public void ReturnToRosterForTest() { _isCreating = false; ShowStageView(); }
    public void SelectSectForTest(string sectId, int previewTier = 1, string faction = "righteous")
    {
        _selectedSect = sectId; _previewTier = previewTier; _previewFaction = faction;
        RefreshCreateUi();
    }
    public void SetNewCharNameForTest(string name) => _newCharNameEdit.Text = name;
    public void RefreshAfterAuthForTest() => ShowStageView();

    private void SetAuthMode(bool isReg)
    {
        _isRegister = isReg;
        _authErrLbl.Visible = false;
        _cardTitleLbl.Text = isReg ? "题名江湖" : "仗剑重逢";
        _cardSealLbl.Text = isReg ? "题名" : "归来";
        _submitBtn.Text = isReg ? "仗剑启程" : "再入江湖";
        if (!isReg)
        {
            WuxiaTheme.StylePrimaryButton(_loginTabBtn, WuxiaTheme.Vermilion);
            _regTabBtn.RemoveThemeStyleboxOverride("normal");
            _regTabBtn.RemoveThemeColorOverride("font_color");
        }
        else
        {
            WuxiaTheme.StylePrimaryButton(_regTabBtn, WuxiaTheme.Vermilion);
            _loginTabBtn.RemoveThemeStyleboxOverride("normal");
            _loginTabBtn.RemoveThemeColorOverride("font_color");
        }
    }

    private void ApplyScrim(bool isLogin)
    {
        var grad = new Gradient();
        if (isLogin)
        {
            grad.SetOffset(0, 0f); grad.SetColor(0, new Color(0.06f, 0.09f, 0.10f, 0.72f));
            grad.SetOffset(1, 1f); grad.SetColor(1, new Color(0.07f, 0.10f, 0.11f, 0.24f));
        }
        else
        {
            grad.SetOffset(0, 0f); grad.SetColor(0, new Color(0.06f, 0.09f, 0.10f, 0.28f));
            grad.SetOffset(1, 1f); grad.SetColor(1, new Color(0.06f, 0.09f, 0.10f, 0.12f));
        }
        _scrimRect.Texture = new GradientTexture2D { Gradient = grad, FillFrom = Vector2.Zero, FillTo = isLogin ? new Vector2(1, 0.15f) : new Vector2(0, 1) };
    }

    private void ShowLoginView()
    {
        _bgRect.Texture = IsoAssetRegistry.Shared.GetTexture("res://assets/ui/login_bg.webp");
        ApplyScrim(true);
        _loginRoot.Visible = true;
        _stageRoot.Visible = false;
        _createRoot.Visible = false;
    }

    private void ShowStageView()
    {
        _bgRect.Texture = IsoAssetRegistry.Shared.GetTexture("res://assets/ui/character_bg.webp");
        ApplyScrim(false);
        _loginRoot.Visible = false;
        _stageRoot.Visible = true;
        _createRoot.Visible = false;
        _isCreating = false;
        if (_selectedCharId is null || !_session.Characters.Any(c => c.Id == _selectedCharId))
            _selectedCharId = _session.Characters.FirstOrDefault()?.Id;
        RefreshHeaderPips(_stageUserLbl, _stagePips, _stageSlotLbl);
        RefreshStageCard();
    }

    private void EnterCreateMode()
    {
        _bgRect.Texture = IsoAssetRegistry.Shared.GetTexture("res://assets/ui/character_bg.webp");
        ApplyScrim(false);
        _loginRoot.Visible = false;
        _stageRoot.Visible = false;
        _createRoot.Visible = true;
        _isCreating = true;
        _createErrLbl.Visible = false;
        RefreshHeaderPips(_createUserLbl, _createPips, _createSlotLbl);
        RefreshCreateUi();
    }

    private void SelectCharacterOnStage(string charId, bool showcase)
    {
        int idx = _session.Characters.FindIndex(c => c.Id == charId);
        _selectedCharId = charId;
        _pendingDeleteId = null;
        _previewAnim = "idle";
        _previewDir = idx >= 0 && idx < StageSeats.Length ? StageSeats[idx].DefaultDir : 0;
        if (showcase) _slashShowcaseUntil = Time.GetTicksMsec() / 1000.0 + 0.72;
        UpdateDirLabel();
        RefreshStageCard();
    }

    private void UpdateDirLabel()
    {
        var d = DirLabels[((_previewDir % 8) + 8) % 8];
        if (_stageDirLbl is not null) _stageDirLbl.Text = d;
        if (_tryOnDirLbl is not null) _tryOnDirLbl.Text = d;
    }

    private void EnterSelectedCharacter()
    {
        var ch = _session.Characters.FirstOrDefault(c => c.Id == _selectedCharId);
        if (ch is not null) OnEnterWorldRequested?.Invoke(ch);
    }

    private async void SubmitAuthAsync()
    {
        var u = _userEdit.Text.Trim();
        var p = _passEdit.Text;
        if (string.IsNullOrEmpty(u)) { ShowNotice("请输入江湖名号"); return; }
        if (string.IsNullOrEmpty(p)) { ShowNotice("请输入密令口诀"); return; }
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
        ShowStageView();
    }

    private async void SubmitCreateCharacterAsync()
    {
        var name = _newCharNameEdit.Text.Trim();
        _createErrLbl.Visible = false;
        var res = await _session.CreateCharacterAsync(name, _selectedSect, _selectedGender);
        if (!res.Ok)
        {
            _createErrLbl.Text = res.Error ?? "创建失败";
            _createErrLbl.Visible = true;
            return;
        }
        await _session.FetchCharactersAsync();
        _selectedCharId = res.Character?.Id;
        _newCharNameEdit.Text = "";
        _slashShowcaseUntil = Time.GetTicksMsec() / 1000.0 + 0.72;
        ShowStageView();
    }

    private void OnDeleteClicked()
    {
        if (_selectedCharId is null) return;
        _pendingDeleteId = _selectedCharId;
        RefreshStageCard();
    }

    private async void ConfirmDeleteAsync()
    {
        if (_selectedCharId is null) return;
        await _session.DeleteCharacterAsync(_selectedCharId);
        await _session.FetchCharactersAsync();
        _pendingDeleteId = null;
        _selectedCharId = _session.Characters.FirstOrDefault()?.Id;
        ShowStageView();
    }

    public override void _UnhandledKeyInput(InputEvent @event)
    {
        if (!_stageRoot.Visible && !_createRoot.Visible) return;
        if (@event is not InputEventKey ek || !ek.Pressed || ek.Echo) return;
        if (GetViewport().GuiGetFocusOwner() is LineEdit or TextEdit) return;
        if (_isCreating)
        {
            if (ek.Keycode == Key.Escape) { _isCreating = false; ShowStageView(); }
            return;
        }
        if (ek.Keycode == Key.Escape && _pendingDeleteId is not null) { _pendingDeleteId = null; RefreshStageCard(); return; }
        if (ek.Keycode == Key.Enter && _session.Characters.Count > 0 && _pendingDeleteId is null) { EnterSelectedCharacter(); return; }
        if (ek.Keycode is Key.Left or Key.Right && _session.Characters.Count > 1)
        {
            int cur = Math.Max(0, _session.Characters.FindIndex(c => c.Id == _selectedCharId));
            int next = (cur + (ek.Keycode == Key.Left ? -1 : 1) + _session.Characters.Count) % _session.Characters.Count;
            SelectCharacterOnStage(_session.Characters[next].Id, true);
        }
        else if (ek.Keycode >= Key.Key1 && ek.Keycode <= Key.Key6)
        {
            int idx = (int)(ek.Keycode - Key.Key1);
            if (idx < _session.Characters.Count) SelectCharacterOnStage(_session.Characters[idx].Id, true);
            else EnterCreateMode();
        }
    }
}
