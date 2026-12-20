using Godot;
using InkSnow.Client.Audio;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Math;

namespace InkSnow.Client.Ui;

/// <summary>
/// 方案 B 右上角圆形竹木玉盘罗盘小地图（2:1 校准投影 + 圆形 Shader 蒙版裁剪 + 朝向光锥 + A* 寻路虚线 + 按钮上方实时 FPS 徽标）。
/// </summary>
public sealed partial class MinimapCompassCard : Control
{
    public event Action? OnOpenWorldMap;
    public event Action<double, double>? OnMinimapMove;
    public event Action? OnCycleFpsCap;

    private readonly GameClientSession _session;
    private Button _plaqueBtn = null!;
    private Label _coordsLbl = null!;
    private Label _fpsBadgeLbl = null!;
    private Button _fpsBtn = null!;
    private Button _zoomBtn = null!;
    private Button _bgmBtn = null!;
    private Button _sfxBtn = null!;
    private CompassCanvas _canvas = null!;
    private TextureRect _mapBgRect = null!;
    private int _viewMode = 1; // 0 close, 1 medium, 2 full

    private static Shader? _circleMaskShader;
    private static Shader GetCircleMaskShader()
    {
        return _circleMaskShader ??= new Shader
        {
            Code = """
                shader_type canvas_item;
                void fragment() {
                    vec2 d = UV - vec2(0.5);
                    if (dot(d, d) > 0.242) discard;
                    vec4 c = texture(TEXTURE, UV);
                    float edge = smoothstep(0.46, 0.495, length(d));
                    COLOR = mix(c, vec4(0.34, 0.26, 0.16, 0.35), edge * 0.45);
                }
                """,
        };
    }

    private sealed partial class CompassCanvas : Control
    {
        public string MapId = "starter_village";
        public float SelfX, SelfZ, SelfYaw;
        public int ViewMode = 1;
        public List<(float X, float Z, Color Color, float Size)> Dots = [];
        public IReadOnlyList<IsoWorldPoint> NavPath = [];
        public event Action<double, double>? OnClickMove;

        public override void _GuiInput(InputEvent @event)
        {
            if (@event is InputEventMouseButton mb && mb.Pressed && mb.ButtonIndex == MouseButton.Left)
            {
                var ext = GameDataCatalog.Shared.Maps.TryGetValue(MapId, out var c) ? c.HalfExtent : 320.0;
                var local = mb.Position - Size * 0.5f;
                var w = ViewMode == 2
                    ? MapProjection.IsoMapPointToWorld2To1(local.X, local.Y, ext, Size.X)
                    : MapProjection.IsoRadarPointToWorld2To1(local.X, local.Y, SelfX, SelfZ, ViewMode == 0 ? 85.0 : 130.0, Size.X, ext);
                OnClickMove?.Invoke(w.X, w.Z);
                AcceptEvent();
            }
        }

        public override void _Draw()
        {
            var center = Size * 0.5f;
            float r = Math.Min(Size.X, Size.Y) * 0.5f - 2f;
            DrawArc(center, r, 0, Mathf.Tau, 48, WuxiaTheme.Gold, 2.8f, true);
            DrawArc(center, r + 2.5f, 0, Mathf.Tau, 48, WuxiaTheme.Celadon, 2.0f, true);

            var ext = GameDataCatalog.Shared.Maps.TryGetValue(MapId, out var cfg) ? cfg.HalfExtent : 320.0;
            Vector2 Project(double wx, double wz)
            {
                var pt = ViewMode == 2
                    ? MapProjection.WorldToIsoMapPoint2To1(wx, wz, ext, Size.X)
                    : MapProjection.WorldToIsoRadarPoint2To1(wx, wz, SelfX, SelfZ, ViewMode == 0 ? 85.0 : 130.0, Size.X);
                return center + pt;
            }

            // A* Nav path preview
            if (NavPath.Count > 0)
            {
                var prev = Project(SelfX, SelfZ);
                foreach (var wp in NavPath)
                {
                    var cur = Project(wp.X, wp.Z);
                    if (cur.DistanceTo(center) <= r - 4f || prev.DistanceTo(center) <= r - 4f)
                        DrawLine(prev, cur, Color.FromHtml("#6ee7b7"), 1.6f, true);
                    prev = cur;
                }
            }

            foreach (var (dx, dz, col, sz) in Dots)
            {
                var pt = Project(dx, dz);
                if (pt.DistanceTo(center) <= r - 5f)
                    DrawCircle(pt, sz, col);
            }

            // Self heading cone + vermilion dot
            var selfPt = ViewMode == 2 ? Project(SelfX, SelfZ) : center;
            float ang = MapProjection.YawToIsoHeadingRad(SelfYaw);
            var coneL = selfPt + new Vector2(MathF.Cos(ang - 0.5f), MathF.Sin(ang - 0.5f)) * 18f;
            var coneR = selfPt + new Vector2(MathF.Cos(ang + 0.5f), MathF.Sin(ang + 0.5f)) * 18f;
            DrawColoredPolygon([selfPt, coneL, coneR], new Color(0.84f, 0.60f, 0.18f, 0.42f));
            DrawCircle(selfPt, 4.2f, WuxiaTheme.Vermilion);
            DrawArc(selfPt, 5.8f, 0, Mathf.Tau, 16, Colors.White, 1.4f, true);
        }
    }

    public MinimapCompassCard(GameClientSession session)
    {
        _session = session;
        CustomMinimumSize = new Vector2(240, 228);
        MouseFilter = MouseFilterEnum.Ignore;
    }

    public override void _Ready()
    {
        var vb = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        vb.SetAnchorsPreset(LayoutPreset.FullRect);
        vb.AddThemeConstantOverride("separation", 2);
        AddChild(vb);

        _plaqueBtn = new Button { Text = "青墨镇", SizeFlagsHorizontal = SizeFlags.ShrinkCenter };
        WuxiaTheme.StyleGoldButton(_plaqueBtn);
        _plaqueBtn.Pressed += () => OnOpenWorldMap?.Invoke();
        vb.AddChild(_plaqueBtn);

        var row = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        row.AddThemeConstantOverride("separation", 6);
        vb.AddChild(row);

        // Left column: Live FPS badge directly above FPS cap toggle button
        var leftBtns = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        leftBtns.AddThemeConstantOverride("separation", 4);
        var badgePanel = new PanelContainer();
        badgePanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperBg, 0.94f), WuxiaTheme.Bamboo, 1, 8));
        _fpsBadgeLbl = new Label { Text = "-- FPS", HorizontalAlignment = HorizontalAlignment.Center };
        _fpsBadgeLbl.AddThemeFontSizeOverride("font_size", 10);
        badgePanel.AddChild(_fpsBadgeLbl);
        leftBtns.AddChild(badgePanel);

        _fpsBtn = new Button { Text = "120", CustomMinimumSize = new Vector2(46, 26) };
        _fpsBtn.Pressed += () => OnCycleFpsCap?.Invoke();
        leftBtns.AddChild(_fpsBtn);

        _zoomBtn = new Button { Text = "中", CustomMinimumSize = new Vector2(46, 26) };
        _zoomBtn.Pressed += () => { _viewMode = (_viewMode + 1) % 3; _zoomBtn.Text = _viewMode == 0 ? "近" : _viewMode == 1 ? "中" : "全"; };
        leftBtns.AddChild(_zoomBtn);
        row.AddChild(leftBtns);

        // Circular clipped map dial
        var dialBox = new Control { CustomMinimumSize = new Vector2(166, 166) };
        var mat = new ShaderMaterial { Shader = GetCircleMaskShader() };
        _mapBgRect = new TextureRect
        {
            CustomMinimumSize = new Vector2(166, 166),
            Size = new Vector2(166, 166),
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCovered,
            Material = mat,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        dialBox.AddChild(_mapBgRect);

        _canvas = new CompassCanvas { CustomMinimumSize = new Vector2(166, 166), Size = new Vector2(166, 166), MouseFilter = MouseFilterEnum.Stop };
        _canvas.OnClickMove += (wx, wz) => OnMinimapMove?.Invoke(wx, wz);
        dialBox.AddChild(_canvas);
        row.AddChild(dialBox);

        // Right column: BGM / SFX / Map
        var rightBtns = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        rightBtns.AddThemeConstantOverride("separation", 4);
        _bgmBtn = new Button { Text = "乐", CustomMinimumSize = new Vector2(30, 26) };
        _bgmBtn.Pressed += () => { AudioManager.Instance?.ToggleBgm(); _bgmBtn.Modulate = AudioManager.Instance?.BgmEnabled == true ? Colors.White : new Color(1, 1, 1, 0.45f); };
        _sfxBtn = new Button { Text = "音", CustomMinimumSize = new Vector2(30, 26) };
        _sfxBtn.Pressed += () => { AudioManager.Instance?.ToggleSfx(); _sfxBtn.Modulate = AudioManager.Instance?.SfxEnabled == true ? Colors.White : new Color(1, 1, 1, 0.45f); };
        var mapBtn = new Button { Text = "图", CustomMinimumSize = new Vector2(30, 26) };
        mapBtn.Pressed += () => OnOpenWorldMap?.Invoke();
        rightBtns.AddChild(_bgmBtn);
        rightBtns.AddChild(_sfxBtn);
        rightBtns.AddChild(mapBtn);
        row.AddChild(rightBtns);

        var coordPanel = new PanelContainer { SizeFlagsHorizontal = SizeFlags.ShrinkCenter };
        coordPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperBg, 0.9f), new Color(WuxiaTheme.Bamboo, 0.45f), 1, 10));
        _coordsLbl = new Label { Text = "(0, 0)" };
        _coordsLbl.AddThemeFontSizeOverride("font_size", 11);
        coordPanel.AddChild(_coordsLbl);
        vb.AddChild(coordPanel);
    }

    public void UpdateMetrics(string mapId, float x, float z, float yaw, int fps, int fpsCapMode, IReadOnlyList<IsoWorldPoint> navPath)
    {
        if (GameDataCatalog.Shared.Maps.TryGetValue(mapId, out var cfg))
            _plaqueBtn.Text = cfg.Name;
        _coordsLbl.Text = $"({x:F0}, {z:F0})";
        _fpsBadgeLbl.Text = $"{fps} FPS";
        _fpsBtn.Text = fpsCapMode == 0 ? "原刷" : fpsCapMode.ToString();

        var texPath = MapProjection.Calibrated2To1Maps.TryGetValue(mapId, out var cal)
            ? cal.Path
            : $"res://assets/iso/ui/{mapId}_map.png";
        _mapBgRect.Texture = IsoAssetRegistry.Shared.GetTexture(texPath) ?? IsoAssetRegistry.Shared.GetTexture("res://assets/iso/ui/xuan_paper_map_bg.png");

        _canvas.MapId = mapId;
        _canvas.SelfX = x;
        _canvas.SelfZ = z;
        _canvas.SelfYaw = yaw;
        _canvas.ViewMode = _viewMode;
        _canvas.NavPath = navPath;
        _canvas.Dots.Clear();
        foreach (var npc in GameDataCatalog.Shared.GetNpcsForMap(mapId))
            _canvas.Dots.Add(((float)npc.X, (float)npc.Z, Color.FromHtml("#facc15"), 2.8f));
        var snap = _session.LatestSnapshot.Value;
        if (snap is not null)
        {
            foreach (var m in snap.Monsters)
                if (m.State != "dead")
                    _canvas.Dots.Add((m.X, m.Z, m.IsBoss ? Color.FromHtml("#fbbf24") : Color.FromHtml("#e05a47"), m.IsBoss ? 4f : 2.2f));
            foreach (var p in snap.Players)
                if (p.CharId != _session.Self.Value?.Id)
                    _canvas.Dots.Add((p.X, p.Z, Color.FromHtml("#38bdf8"), 2.8f));
        }
        _canvas.QueueRedraw();
    }
}
