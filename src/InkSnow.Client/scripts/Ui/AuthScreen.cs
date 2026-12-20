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

    private readonly record struct StageSeatSpec(int Index, string Numeral, float XPct, float YPct, float Scale, int DefaultDir);

    private static readonly StageSeatSpec[] StageSeats =
    [
        new(0, "壹", 0.47f, 0.78f, 1.04f, 0),
        new(1, "贰", 0.33f, 0.80f, 0.98f, 7),
        new(2, "叁", 0.61f, 0.77f, 0.98f, 1),
        new(3, "肆", 0.39f, 0.69f, 0.87f, 7),
        new(4, "伍", 0.53f, 0.66f, 0.86f, 0),
        new(5, "陆", 0.66f, 0.68f, 0.87f, 1),
    ];

    private static readonly string[] DirLabels = ["正南", "西南", "正西", "西北", "正北", "东北", "正东", "东南"];

    private sealed partial class PetalsOverlay : Control
    {
        private readonly (float X, float Y, float SpeedY, float DriftX, float Phase, float R, Color Col)[] _petals;
        private float _time;

        public PetalsOverlay()
        {
            MouseFilter = MouseFilterEnum.Ignore;
            var rng = new Random(2026);
            _petals = new (float, float, float, float, float, float, Color)[22];
            for (int i = 0; i < _petals.Length; i++)
            {
                _petals[i] = (
                    (float)rng.NextDouble(),
                    (float)rng.NextDouble(),
                    0.03f + (float)rng.NextDouble() * 0.035f,
                    0.015f + (float)rng.NextDouble() * 0.02f,
                    (float)(rng.NextDouble() * Math.PI * 2),
                    3.2f + (float)rng.NextDouble() * 2.8f,
                    i % 2 == 0 ? new Color(0.97f, 0.66f, 0.75f, 0.78f) : new Color(0.99f, 0.88f, 0.91f, 0.72f)
                );
            }
        }

        public override void _Process(double delta)
        {
            _time += (float)delta;
            QueueRedraw();
        }

        public override void _Draw()
        {
            var sz = Size;
            if (sz.X < 10 || sz.Y < 10) return;
            foreach (var p in _petals)
            {
                float x = ((p.X + _time * p.DriftX + MathF.Sin(_time * 1.1f + p.Phase) * 0.02f) % 1.08f - 0.04f) * sz.X;
                float y = ((p.Y + _time * p.SpeedY) % 1.08f - 0.04f) * sz.Y;
                DrawSetTransform(new Vector2(x, y), _time * 0.8f + p.Phase, new Vector2(1.4f, 0.8f));
                DrawCircle(Vector2.Zero, p.R, p.Col);
            }
            DrawSetTransform(Vector2.Zero, 0, Vector2.One);
        }
    }

    private sealed partial class StageCanvas : Control
    {
        public AuthScreen OwnerScreen = null!;
        public bool TryOnMode;
        private bool _dragging;
        private float _dragStartX;
        private int _dragStartDir;
        private bool _dragMoved;
        private int _hoveredSeat = -1;
        private string _lastClickId = "";
        private double _lastClickTime;
        private double _time;

        public override void _Process(double delta)
        {
            if (!Visible) return;
            _time += delta;
            QueueRedraw();
        }

        private (Vector2 Foot, float DrawSize) GetSeatMetric(StageSeatSpec seat, bool hasRightPanel)
        {
            float safeW = Math.Max(320f, Size.X);
            float safeH = Math.Max(240f, Size.Y);
            float xShift = hasRightPanel ? 0f : 0.03f;
            float unitSize = Math.Clamp(Math.Min(safeW * 0.165f, safeH * 0.29f), 152f, 220f);
            return (new Vector2(safeW * (seat.XPct + xShift), safeH * seat.YPct), unitSize * seat.Scale);
        }

        private int PickSeat(Vector2 pos)
        {
            if (TryOnMode) return -1;
            var chars = OwnerScreen._session.Characters;
            bool hasRight = chars.Count > 0;
            foreach (var seat in StageSeats.OrderByDescending(s => s.YPct).ThenBy(s => s.Index))
            {
                var (foot, drawSize) = GetSeatMetric(seat, hasRight);
                bool occupied = seat.Index < chars.Count;
                if (occupied)
                {
                    float hw = drawSize * 0.28f;
                    if (pos.X >= foot.X - hw && pos.X <= foot.X + hw && pos.Y >= foot.Y - drawSize * 0.66f && pos.Y <= foot.Y + drawSize * 0.1f)
                        return seat.Index;
                }
                else
                {
                    float rx = drawSize * 0.28f, ry = rx * 0.56f;
                    float dx = pos.X - foot.X, dy = pos.Y - foot.Y;
                    if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1f ||
                        (Math.Abs(dx) <= Math.Max(rx * 1.1f, 56f) && pos.Y >= foot.Y - drawSize * 0.34f && pos.Y <= foot.Y + ry))
                        return seat.Index;
                }
            }
            return -1;
        }

        public override void _GuiInput(InputEvent @event)
        {
            if (@event is InputEventMouseButton mb)
            {
                if (mb.ButtonIndex == MouseButton.Left && mb.Pressed)
                {
                    if (TryOnMode)
                    {
                        _dragging = true; _dragStartX = mb.Position.X; _dragStartDir = OwnerScreen._previewDir; _dragMoved = false;
                        AcceptEvent();
                        return;
                    }
                    int hit = PickSeat(mb.Position);
                    if (hit >= 0)
                    {
                        _dragging = true; _dragStartX = mb.Position.X; _dragStartDir = OwnerScreen._previewDir; _dragMoved = false;
                        _hoveredSeat = hit;
                        AcceptEvent();
                    }
                }
                else if (mb.ButtonIndex == MouseButton.Left && !mb.Pressed && _dragging)
                {
                    _dragging = false;
                    if (!_dragMoved && !TryOnMode)
                    {
                        int hit = PickSeat(mb.Position);
                        var chars = OwnerScreen._session.Characters;
                        if (hit >= 0 && hit < chars.Count)
                        {
                            var ch = chars[hit];
                            if (ch.Id != OwnerScreen._selectedCharId)
                            {
                                OwnerScreen.SelectCharacterOnStage(ch.Id, true);
                                _lastClickId = ch.Id; _lastClickTime = _time;
                            }
                            else if (_lastClickId == ch.Id && _time - _lastClickTime <= 0.36)
                            {
                                OwnerScreen.EnterSelectedCharacter();
                            }
                            else
                            {
                                _lastClickId = ch.Id; _lastClickTime = _time;
                            }
                        }
                        else if (hit >= chars.Count && chars.Count < GameConstants.MaxCharactersPerAccount)
                        {
                            OwnerScreen.EnterCreateMode();
                        }
                    }
                    AcceptEvent();
                }
            }
            else if (@event is InputEventMouseMotion mm)
            {
                if (_dragging)
                {
                    float dx = mm.Position.X - _dragStartX;
                    if (Math.Abs(dx) >= 10f)
                    {
                        _dragMoved = true;
                        int step = (int)Math.Round(dx / 28f);
                        OwnerScreen._previewDir = (((_dragStartDir + step) % 8) + 8) % 8;
                        OwnerScreen.UpdateDirLabel();
                    }
                }
                else if (!TryOnMode)
                {
                    _hoveredSeat = PickSeat(mm.Position);
                    MouseDefaultCursorShape = _hoveredSeat >= 0 ? CursorShape.PointingHand : CursorShape.Arrow;
                }
            }
        }

        public override void _Draw()
        {
            if (TryOnMode)
            {
                DrawSingleTryOn();
                return;
            }
            DrawSixSeatCourtyard();
        }

        private void DrawSingleTryOn()
        {
            var foot = new Vector2(Size.X * 0.5f, Size.Y * 0.80f);
            float drawSize = Math.Clamp(Math.Min(Size.X * 0.42f, Size.Y * 0.62f), 200f, 310f);
            int tier = OwnerScreen._previewTier;
            string faction = tier == 0 ? "none" : OwnerScreen._previewFaction;
            int tierLv = new[] { 1, 10, 20, 40, 60, 100 }[Math.Clamp(tier, 0, 5)];
            string candWp = $"{OwnerScreen._selectedSect}_wp_lv{tierLv}";
            string? weaponId = tier >= 1 && GameDataCatalog.Shared.Items.ContainsKey(candWp)
                ? candWp
                : GameDataCatalog.Shared.Sects.GetValueOrDefault(OwnerScreen._selectedSect)?.StarterWeaponId;
            string? cloakId = tier == 0 ? null : tier >= 5 ? "cloak_lv80" : tier >= 3 ? "cloak_lv40" : "cloak_lv10";

            DrawEllipse(foot + new Vector2(0, 4), drawSize * 0.24f, drawSize * 0.085f, new Color(0.08f, 0.1f, 0.1f, 0.34f));
            DrawArcEllipse(foot, drawSize * 0.27f, drawSize * 0.095f, new Color(WuxiaTheme.GoldSoft, 0.65f), 2.2f);
            DrawLayeredCharacter(foot, drawSize, OwnerScreen._selectedSect, OwnerScreen._selectedGender, tier, faction, weaponId, cloakId, "default", false, OwnerScreen._previewDir, OwnerScreen._previewAnim, _time);
        }

        private void DrawSixSeatCourtyard()
        {
            var chars = OwnerScreen._session.Characters;
            bool hasRight = chars.Count > 0;
            var font = WuxiaTheme.CreateChineseFont(true);
            bool slashActive = _time < OwnerScreen._slashShowcaseUntil;

            foreach (var seat in StageSeats.OrderBy(s => s.YPct).ThenBy(s => s.Index))
            {
                var (foot, drawSize) = GetSeatMetric(seat, hasRight);
                bool hovered = _hoveredSeat == seat.Index;
                if (seat.Index >= chars.Count)
                {
                    DrawEmptySeatMedallion(foot, drawSize, seat.Index, hovered, seat.Numeral, font);
                    continue;
                }

                var ch = chars[seat.Index];
                bool selected = ch.Id == OwnerScreen._selectedCharId;
                float sizeMul = selected ? 1.07f : 1.0f;
                float ds = drawSize * sizeMul;

                DrawEllipse(foot + new Vector2(0, 4), ds * 0.20f, ds * 0.07f, new Color(0.08f, 0.1f, 0.1f, 0.32f));
                if (selected)
                {
                    DrawEllipse(foot + new Vector2(0, 2), ds * 0.26f, ds * 0.09f, new Color(WuxiaTheme.GoldSoft, 0.20f));
                    DrawArcEllipse(foot + new Vector2(0, 2), ds * 0.26f, ds * 0.09f, new Color(WuxiaTheme.GoldSoft, 0.85f), 2.2f);
                }
                else if (hovered)
                {
                    DrawArcEllipse(foot + new Vector2(0, 2), ds * 0.23f, ds * 0.08f, new Color(WuxiaTheme.GoldSoft, 0.50f), 1.5f);
                }

                string anim = selected ? (slashActive ? "slash" : OwnerScreen._previewAnim) : "idle";
                int dir = selected ? OwnerScreen._previewDir : seat.DefaultDir;
                string? clk = !string.IsNullOrEmpty(ch.CloakId) ? ch.CloakId : (ch.JobTier >= 1 ? "cloak_lv10" : null);
                DrawLayeredCharacter(foot, ds, ch.Sect, ch.Gender, ch.JobTier, ch.Faction, ch.WeaponItemId, clk, ch.CloakDye, ch.HideCloak, dir, anim, selected ? _time : _time + seat.Index * 0.73);

                // Floating lacquer pill nameplate above head
                float plateY = Math.Max(82f, foot.Y - ds * 0.68f);
                string tag = $"Lv.{ch.Level}  {ch.Name}";
                var textSz = font.GetStringSize(tag, HorizontalAlignment.Left, -1, 13);
                var pillRect = new Rect2(foot.X - textSz.X * 0.5f - 14f, plateY - 26f, textSz.X + 28f, 26f);
                DrawStyleBox(pillRect, selected ? new Color(0.11f, 0.16f, 0.19f, 0.94f) : new Color(0.08f, 0.11f, 0.13f, 0.82f), selected ? WuxiaTheme.GoldSoft : new Color(WuxiaTheme.Gold, hovered ? 0.7f : 0.35f), selected ? 2f : 1f);
                DrawString(font, new Vector2(pillRect.Position.X + 14f, pillRect.Position.Y + 18f), tag, HorizontalAlignment.Left, -1, 13, selected ? Color.FromHtml("#fff8ea") : WuxiaTheme.TextLight);
            }
        }

        private void DrawEmptySeatMedallion(Vector2 foot, float drawSize, int seatIdx, bool hovered, string numeral, Font font)
        {
            float rx = drawSize * 0.24f, ry = rx * 0.44f;
            float pulse = 0.55f + MathF.Sin((float)_time * 2.2f + seatIdx * 0.9f) * 0.18f;
            DrawEllipse(foot, rx, ry, hovered ? new Color(0.95f, 0.81f, 0.51f, 0.24f) : new Color(0.09f, 0.12f, 0.13f, 0.22f));
            var ringCol = hovered ? Color.FromHtml("#f6dfad") : new Color(0.91f, 0.77f, 0.48f, 0.42f * pulse + 0.20f);
            for (int i = 0; i < 24; i += 2)
            {
                float a0 = i * Mathf.Tau / 24f;
                float a1 = (i + 1.1f) * Mathf.Tau / 24f;
                DrawLine(foot + new Vector2(MathF.Cos(a0) * rx, MathF.Sin(a0) * ry), foot + new Vector2(MathF.Cos(a1) * rx, MathF.Sin(a1) * ry), ringCol, hovered ? 2.2f : 1.5f, true);
            }
            DrawArcEllipse(foot, rx * 0.68f, ry * 0.68f, new Color(0.85f, 0.70f, 0.42f, hovered ? 0.65f : 0.30f), 1.1f);
            DrawLine(foot + new Vector2(-rx * 0.22f, 0), foot + new Vector2(rx * 0.22f, 0), ringCol, hovered ? 2.2f : 1.6f, true);
            DrawLine(foot + new Vector2(0, -ry * 0.32f), foot + new Vector2(0, ry * 0.32f), ringCol, hovered ? 2.2f : 1.6f, true);

            string lbl = $"＋ 虚位 · {numeral}";
            var tsz = font.GetStringSize(lbl, HorizontalAlignment.Left, -1, 12);
            var pill = new Rect2(foot.X - tsz.X * 0.5f - 12f, foot.Y - drawSize * 0.16f - 24f, tsz.X + 24f, 24f);
            DrawStyleBox(pill, hovered ? new Color(0.11f, 0.16f, 0.19f, 0.92f) : new Color(0.08f, 0.11f, 0.13f, 0.78f), hovered ? WuxiaTheme.GoldSoft : new Color(WuxiaTheme.Gold, 0.45f), hovered ? 1.8f : 1f);
            DrawString(font, new Vector2(pill.Position.X + 12f, pill.Position.Y + 17f), lbl, HorizontalAlignment.Left, -1, 12, hovered ? Color.FromHtml("#fff8ea") : WuxiaTheme.GoldSoft);
        }

        private void DrawLayeredCharacter(Vector2 foot, float drawSize, string sect, string gender, int tier, string faction, string? weaponId, string? cloakId, string cloakDye, bool hideCloak, int dir, string anim, double tSec)
        {
            var bodySheet = IsoAssetRegistry.Shared.GetCharacterSheet(sect, gender, tier, faction);
            if (bodySheet is null) return;
            float fps = bodySheet.States.TryGetValue(anim, out var spec) ? spec.Fps : 5f;
            double animTime = tSec * fps;
            bool cloakInFront = dir is 3 or 4 or 5;

            void DrawSheet(LoadedSpriteSheet sheet, Color modulate)
            {
                var tex = sheet.GetStateFrame(dir, anim, animTime);
                if (tex is null) return;
                float s = drawSize / Math.Max(1f, sheet.FrameHeight);
                float w = sheet.FrameWidth * s;
                float h = sheet.FrameHeight * s;
                var rect = new Rect2(foot.X - sheet.AnchorX * w, foot.Y - sheet.AnchorY * h, w, h);
                DrawTextureRect(tex, rect, false, modulate);
            }

            LoadedSpriteSheet? clkSheet = !string.IsNullOrEmpty(cloakId) && !hideCloak
                ? IsoAssetRegistry.Shared.GetCloakSheet(cloakId, faction)
                : null;
            Color clkMod = Colors.White;
            if (clkSheet is not null && cloakDye != "default" && GameDataCatalog.Shared.CloakDyes.TryGetValue(cloakDye, out var cd))
                clkMod = Colors.White.Lerp(Color.FromHtml(cd.Hex), 0.55f);

            if (!cloakInFront && clkSheet is not null) DrawSheet(clkSheet, clkMod);
            DrawSheet(bodySheet, Colors.White);
            if (bodySheet.SplitWeapon)
            {
                var wpSheet = IsoAssetRegistry.Shared.GetWeaponSheet(weaponId, sect, faction);
                if (wpSheet is not null) DrawSheet(wpSheet, Colors.White);
            }
            if (cloakInFront && clkSheet is not null) DrawSheet(clkSheet, clkMod);
        }

        private void DrawEllipse(Vector2 ctr, float rx, float ry, Color col)
        {
            var pts = new Vector2[24];
            for (int i = 0; i < 24; i++) { float a = i * Mathf.Tau / 24f; pts[i] = ctr + new Vector2(MathF.Cos(a) * rx, MathF.Sin(a) * ry); }
            DrawColoredPolygon(pts, col);
        }

        private void DrawArcEllipse(Vector2 ctr, float rx, float ry, Color col, float w)
        {
            var pts = new Vector2[25];
            for (int i = 0; i <= 24; i++) { float a = i * Mathf.Tau / 24f; pts[i] = ctr + new Vector2(MathF.Cos(a) * rx, MathF.Sin(a) * ry); }
            DrawPolyline(pts, col, w, true);
        }

        private void DrawStyleBox(Rect2 rect, Color bg, Color border, float borderW)
        {
            DrawRect(rect, bg, true);
            DrawRect(rect, border, false, borderW);
        }
    }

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
            Texture = WuxiaTheme.LoadTextureDirect("res://assets/ui/login_bg.webp"),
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

    private void BuildLoginView()
    {
        _loginRoot = new CenterContainer();
        _loginRoot.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(_loginRoot);

        var grid = new HBoxContainer { CustomMinimumSize = new Vector2(1060, 0), Alignment = BoxContainer.AlignmentMode.Center };
        grid.AddThemeConstantOverride("separation", 56);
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
            WuxiaTheme.StyleLacquerButton(ab);
            ab.Pressed += () => { _previewAnim = k; if (k == "slash") _slashShowcaseUntil = Time.GetTicksMsec() / 1000.0 + 0.72; };
            animRow.AddChild(ab);
        }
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
            tbh.AddChild(tb);
        }
        tbh.AddChild(new VSeparator());
        var rBtn = new Button { Text = "青云" };
        var eBtn = new Button { Text = "赤霄" };
        rBtn.AddThemeFontSizeOverride("font_size", 11);
        eBtn.AddThemeFontSizeOverride("font_size", 11);
        WuxiaTheme.StylePrimaryButton(rBtn, WuxiaTheme.Azure);
        WuxiaTheme.StylePrimaryButton(eBtn, WuxiaTheme.Vermilion);
        rBtn.Pressed += () => { _previewFaction = "righteous"; if (_previewTier == 0) _previewTier = 1; RefreshCreateUi(); };
        eBtn.Pressed += () => { _previewFaction = "evil"; if (_previewTier == 0) _previewTier = 1; RefreshCreateUi(); };
        tbh.AddChild(rBtn); tbh.AddChild(eBtn);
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
        _doCreateBtn = new Button { Text = "确认拜入「断雪门」", CustomMinimumSize = new Vector2(200, 40) };
        WuxiaTheme.StylePrimaryButton(_doCreateBtn, WuxiaTheme.Vermilion);
        _doCreateBtn.Pressed += SubmitCreateCharacterAsync;
        fh.AddChild(_newCharNameEdit); fh.AddChild(_doCreateBtn);
        formBar.AddChild(fh);
        rvb.AddChild(formBar);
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
        _bgRect.Texture = WuxiaTheme.LoadTextureDirect("res://assets/ui/login_bg.webp");
        ApplyScrim(true);
        _loginRoot.Visible = true;
        _stageRoot.Visible = false;
        _createRoot.Visible = false;
    }

    private void ShowStageView()
    {
        _bgRect.Texture = WuxiaTheme.LoadTextureDirect("res://assets/ui/character_bg.webp");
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
        _bgRect.Texture = WuxiaTheme.LoadTextureDirect("res://assets/ui/character_bg.webp");
        ApplyScrim(false);
        _loginRoot.Visible = false;
        _stageRoot.Visible = false;
        _createRoot.Visible = true;
        _isCreating = true;
        _createErrLbl.Visible = false;
        RefreshHeaderPips(_createUserLbl, _createPips, _createSlotLbl);
        RefreshCreateUi();
    }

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
        UpdateDirLabel();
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

        _poemLbl.Text = sectCfg is not null ? string.Join("  ", sectCfg.Poem) : "";
        _sectSummaryLbl.Text = sectCfg?.Summary ?? "";
        _tryOnMetaLbl.Text = $"{gLbl} · {sName}  |  左右拖拽 8 向转身";
        _doCreateBtn.Text = $"确认拜入「{sName}」";
        UpdateDirLabel();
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
