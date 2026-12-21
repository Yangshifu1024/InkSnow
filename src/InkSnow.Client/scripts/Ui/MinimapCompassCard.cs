using Godot;
using InkSnow.Client.Audio;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;

namespace InkSnow.Client.Ui;

/// <summary>
/// 方案 B 右上角圆形竹木玉盘罗盘小地图：
/// 圆形 Polygon2D ClipChildren 裁剪 + 底图随玩家坐标 1:1 平移缩放（彻底修复怪物漂移！）+ 朝向锥 + A* 寻路虚线 + 5 枚外缘竹玉圆钮 + 实时 FPS 徽标。
/// </summary>
public sealed partial class MinimapCompassCard : Control
{
    public event Action? OnOpenWorldMap;
    public event Action<double, double>? OnMinimapMove;
    public event Action? OnCycleFpsCap;

    private const float DialSize = 166f;
    private const float DialHalf = DialSize * 0.5f;
    private const float DialRadius = DialHalf - 2f;

    private readonly GameClientSession _session;
    private Button _plaqueBtn = null!;
    private Label _coordsLbl = null!;
    private Label _fpsBadgeLbl = null!;
    private Button _fpsBtn = null!;
    private Button _zoomBtn = null!;
    private Button _bgmBtn = null!;
    private Button _sfxBtn = null!;
    private TextureRect _mapBgRect = null!;
    private CompassOverlay _overlay = null!;
    private int _viewMode = 1; // 0 close (85m), 1 medium (130m), 2 full
    private string? _lastMapId, _lastCoordText;
    private int _lastFps = -1, _lastFpsTier = -1, _lastFpsCap = -1;
    private float _lastX = float.NaN, _lastZ = float.NaN, _lastYaw = float.NaN;
    private int _lastViewMode = -1, _lastNavCount = -1;
    private object? _lastSnapRef;

    private static readonly Color ColFpsGood = Color.FromHtml("#2d6a4f");
    private static readonly Color ColFpsMid = Color.FromHtml("#b45309");
    private static readonly Color ColFpsBad = Color.FromHtml("#b91c1c");
    private static readonly Color ColNpcDot = Color.FromHtml("#e0a42b");
    private static readonly Color ColNpcStroke = Color.FromHtml("#3b240c");
    private static readonly Color ColPlayerDot = Color.FromHtml("#277fa2");
    private static readonly Color ColPlayerStroke = new(1f, 0.98f, 0.93f, 0.7f);
    private static readonly Color ColBossDot = Color.FromHtml("#c43a24");
    private static readonly Color ColAggroDot = Color.FromHtml("#cf4f38");
    private static readonly Color ColPassiveDot = Color.FromHtml("#3f8a62");
    private static readonly Color ColMonStroke = new(0.08f, 0.14f, 0.09f, 0.85f);
    private static readonly Color ColNavBorder = new(0.11f, 0.21f, 0.18f, 0.6f);
    private static readonly Color ColNavFill = Color.FromHtml("#63e5b8");
    private static readonly Color ColSelfCone = new(0.84f, 0.60f, 0.18f, 0.42f);
    private static readonly Color ColSelfFill = Color.FromHtml("#fffaf0");
    private static readonly Color ColSelfStroke = Color.FromHtml("#b83324");
    private static readonly Color ColCompassN = Color.FromHtml("#9e2a1f");
    private static readonly Color ColCompassOther = Color.FromHtml("#4a3c2b");
    private static readonly Color ColSafeRing = new(0.21f, 0.51f, 0.57f, 0.56f);
    private static readonly Color ColBossGlow = new(0.82f, 0.29f, 0.18f, 0.30f);
    private static readonly Color ColNavGoalGlow = new(0.39f, 0.9f, 0.72f, 0.35f);
    private static readonly Color ColCompassOutN = new(1f, 0.98f, 0.92f, 0.9f);
    private static readonly Color ColCompassOutOther = new(1f, 0.98f, 0.92f, 0.85f);

    public Rect2 LastMapBgRect => new(_mapBgRect.Position, _mapBgRect.Size);

    private sealed partial class CompassOverlay : Control
    {
        public string MapId = "starter_village";
        public float SelfX, SelfZ, SelfYaw;
        public int ViewMode = 1;
        public List<(float X, float Z, Color Color, Color? Stroke, float Size, bool IsBoss)> Dots = [];
        public IReadOnlyList<IsoWorldPoint> NavPath = [];
        public event Action<double, double>? OnClickMove;
        private readonly Vector2[] _coneBuf = new Vector2[3];
        private readonly Vector2[] _arrowBuf = new Vector2[4];
        private readonly Vector2[] _arrowOutlineBuf = new Vector2[5];

        public override void _GuiInput(InputEvent @event)
        {
            if (@event is InputEventMouseButton mb && mb.Pressed && mb.ButtonIndex == MouseButton.Left)
            {
                var ext = GameDataCatalog.Shared.Maps.TryGetValue(MapId, out var c) ? c.HalfExtent : 320.0;
                double radius = ViewMode == 0 ? 85.0 : 130.0;
                var local = mb.Position - Size * 0.5f;
                var w = MapProjection.UnprojectMap(MapId, local.X, local.Y, ext, DialSize, ViewMode, SelfX, SelfZ, radius);
                OnClickMove?.Invoke(w.X, w.Z);
                AcceptEvent();
            }
        }

        public override void _Draw()
        {
            var center = Size * 0.5f;
            var ext = GameDataCatalog.Shared.Maps.TryGetValue(MapId, out var cfg) ? cfg.HalfExtent : 320.0;
            double radius = ViewMode == 0 ? 85.0 : 130.0;
            Vector2 Project(double wx, double wz) =>
                center + MapProjection.ProjectMap(MapId, wx, wz, ext, DialSize, ViewMode, SelfX, SelfZ, radius);

            // Outer carved brass/jade rings (on top of clipped map)
            DrawArc(center, DialRadius + 1f, 0, Mathf.Tau, 64, WuxiaTheme.Gold, 3.2f, true);
            DrawArc(center, DialRadius + 3.5f, 0, Mathf.Tau, 64, WuxiaTheme.Bamboo, 2.2f, true);
            DrawArc(center, DialRadius + 5.5f, 0, Mathf.Tau, 64, WuxiaTheme.Celadon, 1.8f, true);

            // Safe zone dashed ring
            if (cfg is not null && cfg.SafeZone.Radius > 0)
            {
                var sp = Project(cfg.SafeZone.X, cfg.SafeZone.Z);
                float pxPerM = ViewMode == 2
                    ? MapProjection.GetIsoMapPixelsPerMeter(ext, DialSize)
                    : DialHalf / (float)radius;
                float sr = (float)cfg.SafeZone.Radius * pxPerM;
                for (int i = 0; i < 36; i += 2)
                {
                    float a0 = i * Mathf.Tau / 36f;
                    float a1 = (i + 1) * Mathf.Tau / 36f;
                    var p0 = sp + new Vector2(MathF.Cos(a0), MathF.Sin(a0)) * sr;
                    var p1 = sp + new Vector2(MathF.Cos(a1), MathF.Sin(a1)) * sr;
                    if (p0.DistanceTo(center) <= DialRadius - 2f && p1.DistanceTo(center) <= DialRadius - 2f)
                        DrawLine(p0, p1, ColSafeRing, 1.1f, true);
                }
            }

            // A* nav path
            if (NavPath.Count > 0)
            {
                var prev = Project(SelfX, SelfZ);
                foreach (var wp in NavPath)
                {
                    var cur = Project(wp.X, wp.Z);
                    if (cur.DistanceTo(center) <= DialRadius - 3f || prev.DistanceTo(center) <= DialRadius - 3f)
                    {
                        DrawLine(prev, cur, ColNavBorder, 3.0f, true);
                        DrawLine(prev, cur, ColNavFill, 1.6f, true);
                    }
                    prev = cur;
                }
                if (prev.DistanceTo(center) <= DialRadius - 4f)
                {
                    DrawCircle(prev, 3.6f, ColNavGoalGlow);
                    DrawCircle(prev, 1.8f, WuxiaTheme.GoldSoft);
                }
            }

            // Entity dots (draw slightly larger outer circle instead of 12-segment DrawArc)
            foreach (var (dx, dz, col, stroke, sz, isBoss) in Dots)
            {
                var pt = Project(dx, dz);
                if (pt.DistanceTo(center) > DialRadius - 4f) continue;
                if (isBoss) DrawCircle(pt, 5.2f, ColBossGlow);
                if (stroke.HasValue) DrawCircle(pt, sz + 0.7f, stroke.Value);
                DrawCircle(pt, sz, col);
            }

            // Self heading cone + vermilion chevron
            var selfPt = ViewMode == 2 ? Project(SelfX, SelfZ) : center;
            float ang = MapProjection.YawToIsoHeadingRad(SelfYaw);
            var dir = new Vector2(MathF.Cos(ang), MathF.Sin(ang));
            var perp = new Vector2(-dir.Y, dir.X);
            _coneBuf[0] = selfPt;
            _coneBuf[1] = selfPt + dir * 20f - perp * 10f;
            _coneBuf[2] = selfPt + dir * 20f + perp * 10f;
            DrawColoredPolygon(_coneBuf, ColSelfCone);

            var tip = selfPt + dir * 6f;
            var left = selfPt - dir * 4f + perp * 4.3f;
            var notch = selfPt - dir * 1.8f;
            var right = selfPt - dir * 4f - perp * 4.3f;
            _arrowBuf[0] = tip; _arrowBuf[1] = left; _arrowBuf[2] = notch; _arrowBuf[3] = right;
            _arrowOutlineBuf[0] = tip; _arrowOutlineBuf[1] = left; _arrowOutlineBuf[2] = notch; _arrowOutlineBuf[3] = right; _arrowOutlineBuf[4] = tip;
            DrawColoredPolygon(_arrowBuf, ColSelfFill);
            DrawPolyline(_arrowOutlineBuf, ColSelfStroke, 1.3f, true);

            // 45° isometric compass letters
            var font = WuxiaTheme.CreateChineseFont(true);
            DrawStringOutline(font, center + new Vector2(44, -44), "北", HorizontalAlignment.Center, -1, 10, 2, ColCompassOutN);
            DrawString(font, center + new Vector2(44, -44), "北", HorizontalAlignment.Center, -1, 10, ColCompassN);
            DrawStringOutline(font, center + new Vector2(44, 52), "东", HorizontalAlignment.Center, -1, 10, 2, ColCompassOutOther);
            DrawString(font, center + new Vector2(44, 52), "东", HorizontalAlignment.Center, -1, 10, ColCompassOther);
            DrawStringOutline(font, center + new Vector2(-52, 52), "南", HorizontalAlignment.Center, -1, 10, 2, ColCompassOutOther);
            DrawString(font, center + new Vector2(-52, 52), "南", HorizontalAlignment.Center, -1, 10, ColCompassOther);
            DrawStringOutline(font, center + new Vector2(-52, -44), "西", HorizontalAlignment.Center, -1, 10, 2, ColCompassOutOther);
            DrawString(font, center + new Vector2(-52, -44), "西", HorizontalAlignment.Center, -1, 10, ColCompassOther);
        }
    }

    public MinimapCompassCard(GameClientSession session)
    {
        _session = session;
        CustomMinimumSize = new Vector2(214, 224);
        MouseFilter = MouseFilterEnum.Ignore;
    }

    public override void _Ready()
    {
        var vb = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        vb.SetAnchorsPreset(LayoutPreset.FullRect);
        vb.AddThemeConstantOverride("separation", 2);
        AddChild(vb);

        // Top wooden plaque button
        _plaqueBtn = new Button { Text = "青墨镇", SizeFlagsHorizontal = SizeFlags.ShrinkCenter };
        WuxiaTheme.StyleGoldButton(_plaqueBtn);
        _plaqueBtn.Pressed += () => OnOpenWorldMap?.Invoke();
        vb.AddChild(_plaqueBtn);

        // Dial frame with 5 outer medallion buttons
        var dialWrap = new Control { CustomMinimumSize = new Vector2(204, 180), SizeFlagsHorizontal = SizeFlags.ShrinkCenter };
        vb.AddChild(dialWrap);

        var dialPos = new Vector2((204f - DialSize) * 0.5f, (180f - DialSize) * 0.5f);

        // Circular Polygon2D clip container so background map pans/zooms smoothly inside the circle
        var clipMask = new Polygon2D
        {
            Position = dialPos + new Vector2(DialHalf, DialHalf),
            Polygon = BuildCirclePoly(DialRadius, 64),
            Color = Color.FromHtml("#efe4cb"),
            ClipChildren = ClipChildrenMode.AndDraw,
        };
        dialWrap.AddChild(clipMask);

        var paperBg = new TextureRect
        {
            Position = new Vector2(-DialHalf, -DialHalf),
            Size = new Vector2(DialSize, DialSize),
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCovered,
            Texture = IsoAssetRegistry.Shared.GetTexture("res://assets/iso/ui/xuan_paper_map_bg.png"),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        clipMask.AddChild(paperBg);

        _mapBgRect = new TextureRect
        {
            Position = new Vector2(-DialHalf, -DialHalf),
            Size = new Vector2(DialSize, DialSize),
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.Scale,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        clipMask.AddChild(_mapBgRect);

        _overlay = new CompassOverlay
        {
            Position = dialPos,
            Size = new Vector2(DialSize, DialSize),
            MouseFilter = MouseFilterEnum.Stop,
        };
        _overlay.OnClickMove += (wx, wz) => OnMinimapMove?.Invoke(wx, wz);
        dialWrap.AddChild(_overlay);

        // Outer medallions around the dial
        var mapBtn = MakeRoundMedallion("图", "打开古卷大地图 (M)", () => OnOpenWorldMap?.Invoke());
        mapBtn.Position = new Vector2(174, 14);
        dialWrap.AddChild(mapBtn);

        _zoomBtn = MakeRoundMedallion("中", "切换小地图视野（近/中/全）", () =>
        {
            _viewMode = (_viewMode + 1) % 3;
            _zoomBtn.Text = _viewMode == 0 ? "近" : _viewMode == 1 ? "中" : "全";
        });
        _zoomBtn.Position = new Vector2(176, 62);
        dialWrap.AddChild(_zoomBtn);

        _sfxBtn = MakeRoundMedallion("音", "开关音效", () =>
        {
            AudioManager.Instance?.ToggleSfx();
            _sfxBtn.Modulate = AudioManager.Instance?.SfxEnabled == true ? Colors.White : new Color(1, 1, 1, 0.45f);
        });
        _sfxBtn.Position = new Vector2(170, 114);
        dialWrap.AddChild(_sfxBtn);

        _bgmBtn = MakeRoundMedallion("乐", "开关背景雅乐", () =>
        {
            AudioManager.Instance?.ToggleBgm();
            _bgmBtn.Modulate = AudioManager.Instance?.BgmEnabled == true ? Colors.White : new Color(1, 1, 1, 0.45f);
        });
        _bgmBtn.Position = new Vector2(142, 148);
        dialWrap.AddChild(_bgmBtn);

        // Bottom-left FPS badge directly above FPS cap toggle
        var fpsCol = new VBoxContainer { Position = new Vector2(-4, 124), Alignment = BoxContainer.AlignmentMode.Center };
        fpsCol.AddThemeConstantOverride("separation", 2);
        var badgePanel = new PanelContainer();
        badgePanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperBg, 0.94f), new Color(WuxiaTheme.Bamboo, 0.45f), 1, 8));
        _fpsBadgeLbl = new Label { Text = "-- FPS", HorizontalAlignment = HorizontalAlignment.Center };
        _fpsBadgeLbl.AddThemeFontSizeOverride("font_size", 9);
        badgePanel.AddChild(_fpsBadgeLbl);
        fpsCol.AddChild(badgePanel);

        _fpsBtn = new Button { Text = "60", CustomMinimumSize = new Vector2(40, 24), TooltipText = "切换帧率上限（60 / 120 / 原刷）" };
        _fpsBtn.AddThemeFontSizeOverride("font_size", 9);
        _fpsBtn.AddThemeColorOverride("font_color", WuxiaTheme.Ink);
        _fpsBtn.Pressed += () => OnCycleFpsCap?.Invoke();
        fpsCol.AddChild(_fpsBtn);
        dialWrap.AddChild(fpsCol);

        // Bottom coords + player count pill
        var coordPanel = new PanelContainer { SizeFlagsHorizontal = SizeFlags.ShrinkCenter };
        coordPanel.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperBg, 0.94f), new Color(WuxiaTheme.Bamboo, 0.42f), 1, 10));
        _coordsLbl = new Label { Text = "(0, 0) · 同屏 1 人" };
        _coordsLbl.AddThemeFontSizeOverride("font_size", 10);
        _coordsLbl.AddThemeColorOverride("font_color", Color.FromHtml("#3f311f"));
        coordPanel.AddChild(_coordsLbl);
        vb.AddChild(coordPanel);
    }

    public void UpdateMetrics(string mapId, float x, float z, float yaw, int fps, int fpsCapMode, IReadOnlyList<IsoWorldPoint> navPath)
    {
        var cfg = GameDataCatalog.Shared.Maps.GetValueOrDefault(mapId);
        bool mapChanged = mapId != _lastMapId;
        if (mapChanged)
        {
            _lastMapId = mapId;
            if (cfg is not null) _plaqueBtn.Text = cfg.Name;
            var texPath = MapProjection.GetMapTexturePath(mapId);
            _mapBgRect.Texture = IsoAssetRegistry.Shared.GetTexture(texPath) ?? IsoAssetRegistry.Shared.GetTexture("res://assets/iso/ui/xuan_paper_map_bg.png");
        }

        var snap = _session.LatestSnapshot.Value;
        int visCount = Math.Max(1, snap?.Players.Count ?? 1);
        var coordText = $"({x:F0}, {z:F0}) · 同屏 {visCount} 人";
        if (coordText != _lastCoordText)
        {
            _lastCoordText = coordText;
            _coordsLbl.Text = coordText;
        }
        if (fps != _lastFps)
        {
            _lastFps = fps;
            _fpsBadgeLbl.Text = $"{fps} FPS";
            int tier = fps >= 50 ? 2 : fps >= 30 ? 1 : 0;
            if (tier != _lastFpsTier)
            {
                _lastFpsTier = tier;
                _fpsBadgeLbl.AddThemeColorOverride("font_color", tier == 2 ? ColFpsGood : tier == 1 ? ColFpsMid : ColFpsBad);
            }
        }
        if (fpsCapMode != _lastFpsCap)
        {
            _lastFpsCap = fpsCapMode;
            _fpsBtn.Text = fpsCapMode == 0 ? "原刷" : fpsCapMode.ToString();
        }

        bool overlayDirty = mapChanged
            || _viewMode != _lastViewMode
            || navPath.Count != _lastNavCount
            || !ReferenceEquals(snap, _lastSnapRef)
            || MathF.Abs(x - _lastX) > 0.1f
            || MathF.Abs(z - _lastZ) > 0.1f
            || MathF.Abs(yaw - _lastYaw) > 0.05f;
        if (!overlayDirty) return;

        _lastViewMode = _viewMode;
        _lastNavCount = navPath.Count;
        _lastSnapRef = snap;
        _lastX = x;
        _lastZ = z;
        _lastYaw = yaw;

        // CRUCIAL FIX: pan & scale the painted map texture synchronously with the radar projection so monsters NEVER drift!
        double ext = cfg?.HalfExtent ?? 320.0;
        double radius = _viewMode == 0 ? 85.0 : 130.0;
        var paintedRect = MapProjection.ComputePaintedBounds(mapId, ext, DialSize, _viewMode, x, z, radius);
        _mapBgRect.Position = paintedRect.Position;
        _mapBgRect.Size = paintedRect.Size;

        _overlay.MapId = mapId;
        _overlay.SelfX = x;
        _overlay.SelfZ = z;
        _overlay.SelfYaw = yaw;
        _overlay.ViewMode = _viewMode;
        _overlay.NavPath = navPath;
        _overlay.Dots.Clear();

        foreach (var npc in GameDataCatalog.Shared.GetNpcsForMap(mapId))
            _overlay.Dots.Add(((float)npc.X, (float)npc.Z, ColNpcDot, ColNpcStroke, 2.8f, false));
        if (snap is not null)
        {
            var selfId = _session.Self.Value?.Id;
            for (int i = 0; i < snap.Players.Count; i++)
            {
                var p = snap.Players[i];
                if (p.CharId != selfId)
                    _overlay.Dots.Add((p.X, p.Z, ColPlayerDot, ColPlayerStroke, 2.4f, false));
            }
            for (int i = 0; i < snap.Monsters.Count; i++)
            {
                var m = snap.Monsters[i];
                if (m.State != MonsterState.Dead)
                    _overlay.Dots.Add((m.X, m.Z, m.IsBoss ? ColBossDot : m.IsAggressive ? ColAggroDot : ColPassiveDot, m.IsBoss ? ColNpcStroke : ColMonStroke, m.IsBoss ? 3.4f : 2.3f, m.IsBoss));
            }
        }
        _overlay.QueueRedraw();
    }

    private static Button MakeRoundMedallion(string text, string tip, Action onClick)
    {
        var b = new Button { Text = text, CustomMinimumSize = new Vector2(28, 28), TooltipText = tip };
        b.AddThemeFontSizeOverride("font_size", 11);
        b.AddThemeColorOverride("font_color", WuxiaTheme.Ink);
        b.AddThemeColorOverride("font_hover_color", WuxiaTheme.Ink);
        b.AddThemeStyleboxOverride("normal", WuxiaTheme.MakePaperButtonStyle(new Color(WuxiaTheme.PaperBg, 0.98f), WuxiaTheme.Bamboo, 1, 14));
        b.AddThemeStyleboxOverride("hover", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.GoldSoft, WuxiaTheme.Brass, 1, 14));
        b.Pressed += onClick;
        return b;
    }

    private static Vector2[] BuildCirclePoly(float r, int segs)
    {
        var pts = new Vector2[segs];
        for (int i = 0; i < segs; i++)
        {
            float a = i * Mathf.Tau / segs;
            pts[i] = new Vector2(MathF.Cos(a) * r, MathF.Sin(a) * r);
        }
        return pts;
    }
}
