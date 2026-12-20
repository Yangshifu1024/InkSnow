using Godot;
using InkSnow.Client.Audio;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Math;

namespace InkSnow.Client.Ui;

/// <summary>
/// 方案 B 右上角圆形竹木玉盘罗盘小地图（1:1 复刻 Web MinimapCompassCard）：
/// 飞檐地图牌匾 + 宣纸手绘舆图 1:1 投影 + 实时自身朝向/怪物/NPC 点位 + 音乐/音效/缩放/大地图按钮 + 按钮上方实时 FPS 徽标。
/// </summary>
public sealed partial class MinimapCompassCard : Control
{
    public event Action? OnOpenWorldMap;
    public event Action<double, double>? OnMinimapMove;
    public event Action? OnCycleFpsCap;

    private readonly GameClientSession _session;
    private Label _mapNameLbl = null!;
    private Label _coordsLbl = null!;
    private Label _fpsBadgeLbl = null!;
    private Button _fpsBtn = null!;
    private Button _zoomBtn = null!;
    private Button _bgmBtn = null!;
    private Button _sfxBtn = null!;
    private CompassCanvas _canvas = null!;
    private int _viewMode = 1; // 0 close, 1 medium, 2 full
    private float _localX, _localZ;
    private int _currentFps;

    private sealed partial class CompassCanvas : Control
    {
        public string MapId = "starter_village";
        public float SelfX, SelfZ;
        public int ViewMode = 1;
        public List<(float X, float Z, Color Color, float Size)> Dots = [];
        public event Action<double, double>? OnClickMove;

        public override void _GuiInput(InputEvent @event)
        {
            if (@event is InputEventMouseButton mb && mb.Pressed && mb.ButtonIndex == MouseButton.Left)
            {
                var ext = GameDataCatalog.Shared.Maps.TryGetValue(MapId, out var c) ? (float)c.HalfExtent : 320f;
                var local = mb.Position - Size * 0.5f;
                float radius = ViewMode == 0 ? 85f : ViewMode == 1 ? 130f : ext;
                float scale = (Size.X * 0.45f) / Math.Max(1f, radius);
                double wx = ViewMode == 2 ? (local.X / scale) : (SelfX + local.X / scale);
                double wz = ViewMode == 2 ? (local.Y / scale) : (SelfZ + local.Y / scale);
                OnClickMove?.Invoke(wx, wz);
                AcceptEvent();
            }
        }

        public override void _Draw()
        {
            var center = Size * 0.5f;
            float r = Math.Min(Size.X, Size.Y) * 0.5f - 2f;
            DrawCircle(center, r + 2f, WuxiaTheme.Bamboo);
            DrawCircle(center, r, WuxiaTheme.PaperBg);

            var mapTex = IsoAssetRegistry.Shared.GetMinimapTexture(MapId);
            if (mapTex is not null)
            {
                DrawTextureRect(mapTex, new Rect2(center - new Vector2(r * 0.92f, r * 0.92f), new Vector2(r * 1.84f, r * 1.84f)), false, new Color(1, 1, 1, 0.88f));
            }
            DrawArc(center, r, 0, Mathf.Tau, 48, WuxiaTheme.Gold, 2.5f, true);
            DrawArc(center, r + 2.5f, 0, Mathf.Tau, 48, WuxiaTheme.Celadon, 2f, true);

            var ext = GameDataCatalog.Shared.Maps.TryGetValue(MapId, out var cfg) ? (float)cfg.HalfExtent : 320f;
            float worldR = ViewMode == 0 ? 85f : ViewMode == 1 ? 130f : ext;
            float pxPerM = (r * 0.88f) / Math.Max(1f, worldR);

            Vector2 Project(float wx, float wz)
            {
                var iso = IsoProjection.WorldToIsoScreen(wx - (ViewMode == 2 ? 0 : SelfX), wz - (ViewMode == 2 ? 0 : SelfZ));
                return center + new Vector2((float)iso.Sx * pxPerM / 39.6f, (float)iso.Sy * pxPerM / 39.6f);
            }

            foreach (var (dx, dz, col, sz) in Dots)
            {
                var pt = Project(dx, dz);
                if (pt.DistanceTo(center) <= r - 4f)
                    DrawCircle(pt, sz, col);
            }

            var selfPt = ViewMode == 2 ? Project(SelfX, SelfZ) : center;
            DrawCircle(selfPt, 4.5f, WuxiaTheme.Vermilion);
            DrawArc(selfPt, 6.5f, 0, Mathf.Tau, 16, Colors.White, 1.5f, true);
        }
    }

    public MinimapCompassCard(GameClientSession session)
    {
        _session = session;
        CustomMinimumSize = new Vector2(226, 224);
        MouseFilter = MouseFilterEnum.Ignore;
    }

    public override void _Ready()
    {
        var vb = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        vb.SetAnchorsPreset(LayoutPreset.FullRect);
        vb.AddThemeConstantOverride("separation", 2);
        AddChild(vb);

        // Top map name plaque
        var plaqueBtn = new Button { Text = "青墨镇", SizeFlagsHorizontal = SizeFlags.ShrinkCenter };
        WuxiaTheme.StyleGoldButton(plaqueBtn);
        plaqueBtn.Pressed += () => OnOpenWorldMap?.Invoke();
        _mapNameLbl = new Label(); // keep ref synced
        plaqueBtn.ChildEnteredTree += _ => { };
        _mapNameLbl.Visible = false;
        vb.AddChild(plaqueBtn);
        // Save plaque button via lambda update
        _plaqueBtn = plaqueBtn;

        var row = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        row.AddThemeConstantOverride("separation", 6);
        vb.AddChild(row);

        // Left vertical controls column (Live FPS badge directly above FPS cap button!)
        var leftBtns = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        leftBtns.AddThemeConstantOverride("separation", 4);
        _fpsBadgeLbl = new Label
        {
            Text = "FPS --",
            HorizontalAlignment = HorizontalAlignment.Center,
        };
        _fpsBadgeLbl.AddThemeFontSizeOverride("font_size", 11);
        _fpsBadgeLbl.AddThemeColorOverride("font_color", WuxiaTheme.Ink);
        var badgePanel = new PanelContainer();
        badgePanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperBg, 0.92f), WuxiaTheme.Bamboo, 1, 8));
        badgePanel.AddChild(_fpsBadgeLbl);
        leftBtns.AddChild(badgePanel);

        _fpsBtn = new Button { Text = "120", CustomMinimumSize = new Vector2(42, 26) };
        _fpsBtn.Pressed += () => OnCycleFpsCap?.Invoke();
        leftBtns.AddChild(_fpsBtn);

        _zoomBtn = new Button { Text = "中", CustomMinimumSize = new Vector2(42, 26) };
        _zoomBtn.Pressed += () => { _viewMode = (_viewMode + 1) % 3; _zoomBtn.Text = _viewMode == 0 ? "近" : _viewMode == 1 ? "中" : "全"; };
        leftBtns.AddChild(_zoomBtn);

        row.AddChild(leftBtns);

        // Center compass dial
        _canvas = new CompassCanvas { CustomMinimumSize = new Vector2(166, 166), MouseFilter = MouseFilterEnum.Stop };
        _canvas.OnClickMove += (wx, wz) => OnMinimapMove?.Invoke(wx, wz);
        row.AddChild(_canvas);

        // Right vertical audio & map controls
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

        // Bottom coordinates pill
        var coordPanel = new PanelContainer { SizeFlagsHorizontal = SizeFlags.ShrinkCenter };
        coordPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperBg, 0.88f), new Color(WuxiaTheme.Bamboo, 0.45f), 1, 10));
        _coordsLbl = new Label { Text = "(0, 0)" };
        _coordsLbl.AddThemeFontSizeOverride("font_size", 11);
        coordPanel.AddChild(_coordsLbl);
        vb.AddChild(coordPanel);
    }

    private Button _plaqueBtn = null!;

    public void UpdateMetrics(string mapId, float x, float z, int fps, int fpsCapMode)
    {
        _localX = x; _localZ = z; _currentFps = fps;
        if (GameDataCatalog.Shared.Maps.TryGetValue(mapId, out var cfg))
            _plaqueBtn.Text = cfg.Name;
        _coordsLbl.Text = $"({x:F0}, {z:F0})";
        _fpsBadgeLbl.Text = $"{fps} FPS";
        _fpsBtn.Text = fpsCapMode == 0 ? "原刷" : fpsCapMode.ToString();

        _canvas.MapId = mapId;
        _canvas.SelfX = x;
        _canvas.SelfZ = z;
        _canvas.ViewMode = _viewMode;
        _canvas.Dots.Clear();
        foreach (var npc in GameDataCatalog.Shared.GetNpcsForMap(mapId))
            _canvas.Dots.Add(((float)npc.X, (float)npc.Z, Color.FromHtml("#facc15"), 2.8f));
        var snap = _session.LatestSnapshot.Value;
        if (snap is not null)
        {
            foreach (var m in snap.Monsters)
                if (m.State != "dead")
                    _canvas.Dots.Add((m.X, m.Z, m.IsBoss ? Color.FromHtml("#fbbf24") : Color.FromHtml("#e05a47"), m.IsBoss ? 4f : 2.2f));
        }
        _canvas.QueueRedraw();
    }
}
