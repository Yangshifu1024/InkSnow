using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.Json;
using Godot;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;
using InkSnow.Shared.Math;

namespace InkSnow.Client.Tools;

/// <summary>
/// Interactive WYSIWYG map editor &amp; snapshot scene for the semantic-layout map pipeline.
/// </summary>
public sealed partial class MapEditorScene : Node2D
{
    private enum EditorMode { Props, Terrain, Entities }
    private enum AssetGroup { Building, Landmark, Prop }
    private sealed record AssetListItem(AssetGroup Group, string Key, float WorldUnitsWidth);
    private sealed record UndoSnapshot(byte[] LayoutRgba, string ManualJson, string EntityJson);

    private sealed partial class OverlayDrawNode : Node2D
    {
        public IsoPropSpec? SelectedProp;
        public bool ShowReachability;
        public bool ShowEntities;
        public bool ForceShowEntities;
        public string MapId = "";
        public int GridDim = 320;
        public double CellSize = 2.0;
        public double HalfExtent = 320.0;
        public List<(int Gx, int Gz)> Unreachable = [];
        public string? SelectedEntityLabel;

        public override void _Draw()
        {
            if (SelectedProp is not null)
            {
                var pos = IsoMapRenderer.ToIso(SelectedProp.X, SelectedProp.Z);
                float rx = (float)System.Math.Max(22.0, SelectedProp.W * 20.0);
                float ry = (float)System.Math.Max(11.0, SelectedProp.D * 10.0);
                DrawSetTransform(pos, 0f, new Vector2(1f, ry / rx));
                DrawArc(Vector2.Zero, rx, 0f, Mathf.Tau, 32, new Color(1f, 0.85f, 0.25f, 0.95f), 3.5f, true);
                DrawSetTransform(Vector2.Zero, 0f, Vector2.One);
            }

            if (ShowEntities || ForceShowEntities)
            {
                var cat = GameDataCatalog.Shared;
                var font = ThemeDB.FallbackFont;
                foreach (var sz in cat.GetSpawnZonesForMap(MapId))
                {
                    Vector2[] pts =
                    [
                        IsoMapRenderer.ToIso(sz.XMin, sz.ZMin),
                        IsoMapRenderer.ToIso(sz.XMax, sz.ZMin),
                        IsoMapRenderer.ToIso(sz.XMax, sz.ZMax),
                        IsoMapRenderer.ToIso(sz.XMin, sz.ZMax),
                        IsoMapRenderer.ToIso(sz.XMin, sz.ZMin),
                    ];
                    DrawPolyline(pts, new Color(0.98f, 0.80f, 0.08f, 0.92f), 3.5f, true);
                    if (ForceShowEntities)
                    {
                        for (int i = 0; i < 4; i++)
                            DrawCircle(pts[i], 10f, new Color(0.98f, 0.80f, 0.08f, 0.95f));
                        var c = IsoMapRenderer.ToIso((sz.XMin + sz.XMax) * 0.5, (sz.ZMin + sz.ZMax) * 0.5);
                        DrawRect(new Rect2(c - new Vector2(9, 9), new Vector2(18, 18)), new Color(0.98f, 0.80f, 0.08f, 0.95f));
                    }
                }

                if (ForceShowEntities && cat.Maps.TryGetValue(MapId, out var mapCfg) && mapCfg.SafeZone.Radius > 0)
                {
                    var sPts = new Vector2[49];
                    for (int i = 0; i < 49; i++)
                    {
                        double a = i * System.Math.PI * 2.0 / 48.0;
                        sPts[i] = IsoMapRenderer.ToIso(
                            mapCfg.SafeZone.X + System.Math.Cos(a) * mapCfg.SafeZone.Radius,
                            mapCfg.SafeZone.Z + System.Math.Sin(a) * mapCfg.SafeZone.Radius);
                    }
                    DrawPolyline(sPts, new Color(0.35f, 0.95f, 0.72f, 0.92f), 3.5f, true);
                    var sc = IsoMapRenderer.ToIso(mapCfg.SafeZone.X, mapCfg.SafeZone.Z);
                    var sr = IsoMapRenderer.ToIso(mapCfg.SafeZone.X + mapCfg.SafeZone.Radius, mapCfg.SafeZone.Z);
                    DrawCircle(sc, 12f, new Color(0.35f, 0.95f, 0.72f, 0.95f));
                    DrawCircle(sr, 12f, new Color(0.20f, 0.80f, 1.0f, 0.95f));
                }

                foreach (var npc in cat.GetNpcsForMap(MapId))
                {
                    var p = IsoMapRenderer.ToIso(npc.X, npc.Z);
                    DrawCircle(p, 11f, new Color(0.95f, 0.25f, 0.25f, 0.95f));
                    DrawArc(p, 12f, 0f, Mathf.Tau, 16, Colors.White, 2f, true);
                    DrawString(font, p + new Vector2(14f, 5f), npc.Name, HorizontalAlignment.Left, -1, 18, Colors.White);
                }
            }

            if (ShowReachability)
            {
                foreach (var (ux, uz) in Unreachable)
                {
                    double wx = -HalfExtent + (ux + 0.5) * CellSize;
                    double wz = -HalfExtent + (uz + 0.5) * CellSize;
                    var p = IsoMapRenderer.ToIso(wx, wz);
                    DrawLine(p + new Vector2(-18, -18), p + new Vector2(18, 18), new Color(1f, 0.1f, 0.2f, 1f), 5f, true);
                    DrawLine(p + new Vector2(18, -18), p + new Vector2(-18, 18), new Color(1f, 0.1f, 0.2f, 1f), 5f, true);
                }
            }
        }
    }

    private IsoMapRenderer _renderer = null!;
    private Camera2D _camera = null!;
    private Polygon2D _collisionPoly = null!;
    private ShaderMaterial _collisionMat = null!;
    private Polygon2D _basemapPoly = null!;
    private Polygon2D _brushPreviewPoly = null!;
    private ShaderMaterial _brushPreviewMat = null!;
    private Image? _brushPreviewImg;
    private ImageTexture? _brushPreviewTex;
    private OverlayDrawNode _overlayNode = null!;

    // UI controls
    private CanvasLayer _uiLayer = null!;
    private Button _btnModeProps = null!;
    private Button _btnModeTerrain = null!;
    private Button _btnModeEntities = null!;
    private VBoxContainer _propsPanel = null!;
    private VBoxContainer _terrainPanel = null!;
    private VBoxContainer _entitiesPanel = null!;
    private LineEdit _searchEdit = null!;
    private ItemList _assetList = null!;
    private Label _brushRadiusLabel = null!;
    private HSlider _brushRadiusSlider = null!;
    private Label _entityInfoLabel = null!;
    private Label _statusLabel = null!;
    private CheckBox _chkCollision = null!;
    private CheckBox _chkReach = null!;
    private CheckBox _chkEntities = null!;
    private CheckBox _chkBasemap = null!;
    private HSlider _basemapAlphaSlider = null!;

    // State
    private EditorMode _mode = EditorMode.Props;
    private string _repoRoot = "";
    private string _mapId = "starter_village";
    private string _mapSrcDir = "";
    private IReadOnlyList<PaintPaletteEntry> _palette = PaintTerrain.DefaultPalette;
    private byte[] _layoutRgba = [];
    private int _layoutW;
    private int _layoutH;
    private BiomeSpec _biome = new();
    private ManualSpec _manual = new();
    private BakeResult? _lastBake;
    private double _lastBakeMs;
    private bool _hasPaintedSources;
    private bool _hasBasemap;
    private bool _dirty;
    private bool _layoutDirty;
    private bool _manualDirty;
    private bool _entitiesDirty;
    private double _rebakeTimer;
    private double _pollTimer;
    private DateTime _lastLayoutMtime;
    private DateTime _lastBiomeMtime;
    private string _statusOverride = "";
    private bool _statusIsError;

    // Undo / Redo (max 50 snapshots)
    private const int MaxUndoSteps = 50;
    private readonly List<UndoSnapshot> _undoStack = [];
    private readonly List<UndoSnapshot> _redoStack = [];
    private UndoSnapshot? _pendingStrokeBefore;

    // Brush state
    private byte _selectedTerrainId;
    private int _brushRadius = 3;
    private bool _paintingStroke;

    // Asset catalog
    private readonly List<AssetListItem> _allAssets = [];
    private readonly List<AssetListItem> _filteredAssets = [];
    private AssetListItem? _placingAsset;
    private IsoPropSpec? _selectedProp;
    private bool _draggingProp;
    private bool _panning;
    private Vector2 _lastMousePos;
    private float _zoom = 0.35f;

    // Modes
    private string? _snapshotPath;
    private int _framesWaited;
    private bool _selftest;

    private static Shader? _maskOverlayShader;

    private static Shader GetMaskOverlayShader()
    {
        if (_maskOverlayShader is not null) return _maskOverlayShader;
        _maskOverlayShader = new Shader
        {
            Code = """
                shader_type canvas_item;
                uniform sampler2D mask_tex : filter_nearest, repeat_disable;
                uniform float ext = 320.0;
                uniform float opacity = 1.0;
                varying vec2 v_map_uv;
                void vertex() {
                    float wx = (VERTEX.x / 28.0 + VERTEX.y / 14.0) * 0.5;
                    float wz = (VERTEX.y / 14.0 - VERTEX.x / 28.0) * 0.5;
                    v_map_uv = (vec2(wx, wz) + vec2(ext)) / (2.0 * ext);
                }
                void fragment() {
                    vec4 c = texture(mask_tex, clamp(v_map_uv, vec2(0.0), vec2(1.0)));
                    COLOR = vec4(c.rgb, c.a * opacity);
                }
                """,
        };
        return _maskOverlayShader;
    }

    public override void _Ready()
    {
        var userArgs = OS.GetCmdlineUserArgs();
        _mapId = GetArg(userArgs, "--map") ?? "starter_village";
        string? atArg = GetArg(userArgs, "--at");
        string? zoomArg = GetArg(userArgs, "--zoom");
        string? overlayArg = GetArg(userArgs, "--overlay");
        _snapshotPath = GetArg(userArgs, "--snapshot");
        _selftest = userArgs.Contains("--selftest");

        if (!string.IsNullOrEmpty(zoomArg) && float.TryParse(zoomArg, NumberStyles.Float, CultureInfo.InvariantCulture, out var z))
            _zoom = System.Math.Clamp(z, 0.03f, 3.0f);

        _repoRoot = Path.GetFullPath(Path.Combine(ProjectSettings.GlobalizePath("res://"), "../.."));
        _mapSrcDir = Path.Combine(_repoRoot, "assets/maps_src", _mapId);
        _palette = PaintTerrain.LoadPalette(Path.Combine(_repoRoot, "assets/maps_src/palette.json"));

        _renderer = new IsoMapRenderer { Name = "IsoMapRenderer" };
        AddChild(_renderer);

        _collisionMat = new ShaderMaterial { Shader = GetMaskOverlayShader() };
        _collisionPoly = new Polygon2D
        {
            Name = "CollisionOverlay",
            ZIndex = 64,
            Material = _collisionMat,
            Visible = false,
        };
        AddChild(_collisionPoly);

        _basemapPoly = new Polygon2D
        {
            Name = "BasemapOverlay",
            ZIndex = 65,
            Visible = false,
            Color = new Color(1f, 1f, 1f, 0.45f),
            TextureFilter = TextureFilterEnum.Linear,
        };
        AddChild(_basemapPoly);

        _brushPreviewMat = new ShaderMaterial { Shader = GetMaskOverlayShader() };
        _brushPreviewMat.SetShaderParameter("opacity", 0.55f);
        _brushPreviewPoly = new Polygon2D
        {
            Name = "BrushPreviewOverlay",
            ZIndex = 66,
            Material = _brushPreviewMat,
            Visible = false,
        };
        AddChild(_brushPreviewPoly);

        _overlayNode = new OverlayDrawNode { Name = "EditorOverlay", ZIndex = 80, MapId = _mapId };
        AddChild(_overlayNode);

        Vector2 startPos = Vector2.Zero;
        if (!string.IsNullOrEmpty(atArg))
        {
            var parts = atArg.Split(',');
            if (parts.Length == 2 &&
                double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var wx) &&
                double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var wz))
            {
                startPos = IsoMapRenderer.ToIso(wx, wz);
            }
        }

        _camera = new Camera2D
        {
            Name = "EditorCamera",
            Position = startPos,
            Zoom = new Vector2(_zoom, _zoom),
            Enabled = true,
        };
        AddChild(_camera);

        IsoAssetRegistry.Shared.EnsureInitialized();
        BuildAssetCatalog();
        BuildUi();

        _hasPaintedSources = TryLoadSourcesFromDisk();
        _hasBasemap = TryLoadBasemapOverlay();
        _chkBasemap.Disabled = !_hasBasemap;

        if (!string.IsNullOrEmpty(overlayArg))
        {
            var ov = overlayArg.ToLowerInvariant();
            if (ov.Contains("collision")) _chkCollision.ButtonPressed = true;
            if (ov.Contains("reach")) _chkReach.ButtonPressed = true;
            if (ov.Contains("npc") || ov.Contains("zone") || ov.Contains("entit")) _chkEntities.ButtonPressed = true;
            if (ov.Contains("basemap") && _hasBasemap) _chkBasemap.ButtonPressed = true;
        }

        if (_hasPaintedSources)
        {
            InitBrushPreviewTexture();
            RebakeInMemory(applyRender: true);
        }
        else
        {
            _renderer.LoadMap(_mapId);
            _statusOverride = $"只读预览模式（未找到 assets/maps_src/{_mapId}/）";
        }
        SetMode(EditorMode.Props);
        UpdateOverlayVisibility();
        UpdateStatusLabel();

        if (_selftest)
        {
            int code = RunSelftest();
            GetTree().Quit(code);
        }
    }

    private void BuildAssetCatalog()
    {
        var reg = IsoAssetRegistry.Shared;
        _allAssets.Clear();
        foreach (var kv in reg.Buildings.OrderBy(k => k.Key, StringComparer.Ordinal))
            _allAssets.Add(new AssetListItem(AssetGroup.Building, kv.Key, kv.Value.WorldUnitsWidth));
        foreach (var kv in reg.Landmarks.OrderBy(k => k.Key, StringComparer.Ordinal))
            _allAssets.Add(new AssetListItem(AssetGroup.Landmark, kv.Key, kv.Value.WorldUnitsWidth));
        foreach (var kv in reg.Props.OrderBy(k => k.Key, StringComparer.Ordinal))
            _allAssets.Add(new AssetListItem(AssetGroup.Prop, kv.Key, kv.Value.WorldUnitsWidth));
    }

    private void BuildUi()
    {
        _uiLayer = new CanvasLayer { Name = "EditorUi", Layer = 10 };
        AddChild(_uiLayer);

        var panel = new PanelContainer
        {
            Position = new Vector2(10, 10),
            Size = new Vector2(276, 700),
        };
        var sb = new StyleBoxFlat
        {
            BgColor = new Color(0.08f, 0.10f, 0.12f, 0.90f),
            BorderColor = new Color(0.62f, 0.50f, 0.30f, 0.85f),
            BorderWidthBottom = 1,
            BorderWidthTop = 1,
            BorderWidthLeft = 1,
            BorderWidthRight = 1,
            CornerRadiusBottomLeft = 6,
            CornerRadiusBottomRight = 6,
            CornerRadiusTopLeft = 6,
            CornerRadiusTopRight = 6,
            ContentMarginLeft = 10,
            ContentMarginRight = 10,
            ContentMarginTop = 10,
            ContentMarginBottom = 10,
        };
        panel.AddThemeStyleboxOverride("panel", sb);
        _uiLayer.AddChild(panel);

        var vbox = new VBoxContainer { SizeFlagsVertical = Control.SizeFlags.ExpandFill };
        vbox.AddThemeConstantOverride("separation", 6);
        panel.AddChild(vbox);

        var title = new Label { Text = $"墨雪地图编辑器 · {_mapId}" };
        title.AddThemeFontSizeOverride("font_size", 15);
        title.AddThemeColorOverride("font_color", new Color(0.96f, 0.86f, 0.62f));
        vbox.AddChild(title);

        // Mode switcher buttons
        var modeRow = new HBoxContainer();
        modeRow.AddThemeConstantOverride("separation", 4);
        _btnModeProps = new Button { Text = "摆件", ToggleMode = true, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
        _btnModeTerrain = new Button { Text = "地形", ToggleMode = true, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
        _btnModeEntities = new Button { Text = "实体", ToggleMode = true, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
        _btnModeProps.Pressed += () => SetMode(EditorMode.Props);
        _btnModeTerrain.Pressed += () => SetMode(EditorMode.Terrain);
        _btnModeEntities.Pressed += () => SetMode(EditorMode.Entities);
        modeRow.AddChild(_btnModeProps);
        modeRow.AddChild(_btnModeTerrain);
        modeRow.AddChild(_btnModeEntities);
        vbox.AddChild(modeRow);

        // Props sub-panel
        _propsPanel = new VBoxContainer { SizeFlagsVertical = Control.SizeFlags.ExpandFill };
        _propsPanel.AddThemeConstantOverride("separation", 5);
        _searchEdit = new LineEdit { PlaceholderText = "搜索建筑 / 地标 / 道具..." };
        _searchEdit.TextChanged += _ => RefreshAssetList();
        _propsPanel.AddChild(_searchEdit);

        _assetList = new ItemList { CustomMinimumSize = new Vector2(0, 260), SizeFlagsVertical = Control.SizeFlags.ExpandFill };
        _assetList.ItemSelected += idx =>
        {
            int i = (int)idx;
            _placingAsset = i >= 0 && i < _filteredAssets.Count ? _filteredAssets[i] : null;
            if (_placingAsset is not null) _selectedProp = null;
            _overlayNode.SelectedProp = _selectedProp;
            _overlayNode.QueueRedraw();
            _assetList.ReleaseFocus();
            UpdateStatusLabel();
        };
        _propsPanel.AddChild(_assetList);
        vbox.AddChild(_propsPanel);

        // Terrain brush sub-panel
        _terrainPanel = BuildTerrainPanel();
        vbox.AddChild(_terrainPanel);

        // Entities sub-panel
        _entitiesPanel = new VBoxContainer { SizeFlagsVertical = Control.SizeFlags.ExpandFill, Visible = false };
        _entityInfoLabel = new Label
        {
            Text = "拖动红点移动 NPC\n拖动黄框中心/角柄调整刷怪区\n拖动青圆中心/边柄调整安全区",
            AutowrapMode = TextServer.AutowrapMode.WordSmart,
        };
        _entityInfoLabel.AddThemeFontSizeOverride("font_size", 12);
        _entitiesPanel.AddChild(_entityInfoLabel);
        vbox.AddChild(_entitiesPanel);

        // Overlays
        _chkBasemap = new CheckBox { Text = "底图叠加 (B)" };
        _chkBasemap.Toggled += _ => UpdateOverlayVisibility();
        vbox.AddChild(_chkBasemap);

        var alphaRow = new HBoxContainer();
        alphaRow.AddChild(new Label { Text = "底图透明" });
        _basemapAlphaSlider = new HSlider { MinValue = 0.0, MaxValue = 1.0, Step = 0.02, Value = 0.45, SizeFlagsHorizontal = Control.SizeFlags.ExpandFill };
        _basemapAlphaSlider.ValueChanged += v =>
        {
            _basemapPoly.Color = new Color(1f, 1f, 1f, (float)v);
        };
        alphaRow.AddChild(_basemapAlphaSlider);
        vbox.AddChild(alphaRow);

        var overlayLabelColor = Color.FromHtml("#e8e2d0");
        _chkCollision = new CheckBox { Text = "碰撞叠加 (红=阻挡, 蓝=水)" };
        _chkCollision.AddThemeColorOverride("font_color", overlayLabelColor);
        _chkCollision.AddThemeColorOverride("font_hover_color", Colors.White);
        _chkCollision.Toggled += _ => UpdateOverlayVisibility();
        vbox.AddChild(_chkCollision);

        _chkReach = new CheckBox { Text = "可达性错误标记" };
        _chkReach.AddThemeColorOverride("font_color", overlayLabelColor);
        _chkReach.AddThemeColorOverride("font_hover_color", Colors.White);
        _chkReach.Toggled += _ => UpdateOverlayVisibility();
        vbox.AddChild(_chkReach);

        _chkEntities = new CheckBox { Text = "NPC / 刷怪区叠加" };
        _chkEntities.AddThemeColorOverride("font_color", overlayLabelColor);
        _chkEntities.AddThemeColorOverride("font_hover_color", Colors.White);
        _chkEntities.Toggled += _ => UpdateOverlayVisibility();
        vbox.AddChild(_chkEntities);

        _statusLabel = new Label
        {
            AutowrapMode = TextServer.AutowrapMode.WordSmart,
            CustomMinimumSize = new Vector2(0, 76),
        };
        _statusLabel.AddThemeFontSizeOverride("font_size", 12);
        vbox.AddChild(_statusLabel);

        var hint = new Label
        {
            Text = "双指滑动/中键/空格+拖动 平移 | 捏合/滚轮 缩放\nTab 切模式 | B 底图 | Ctrl+Z 撤销 | Ctrl+S 保存",
            AutowrapMode = TextServer.AutowrapMode.WordSmart,
        };
        hint.AddThemeFontSizeOverride("font_size", 11);
        hint.AddThemeColorOverride("font_color", new Color(0.75f, 0.78f, 0.80f));
        vbox.AddChild(hint);

        DisableFocusRecursively(vbox);
        RefreshAssetList();
    }

    private static void DisableFocusRecursively(Node node)
    {
        if (node is BaseButton or HSlider)
            ((Control)node).FocusMode = Control.FocusModeEnum.None;
        foreach (var child in node.GetChildren())
            DisableFocusRecursively(child);
    }

    private void SetMode(EditorMode mode)
    {
        _mode = mode;
        _btnModeProps.ButtonPressed = mode == EditorMode.Props;
        _btnModeTerrain.ButtonPressed = mode == EditorMode.Terrain;
        _btnModeEntities.ButtonPressed = mode == EditorMode.Entities;
        _propsPanel.Visible = mode == EditorMode.Props;
        _terrainPanel.Visible = mode == EditorMode.Terrain;
        _entitiesPanel.Visible = mode == EditorMode.Entities;
        _brushPreviewPoly.Visible = mode == EditorMode.Terrain && _hasPaintedSources;
        _overlayNode.ForceShowEntities = mode == EditorMode.Entities;
        _overlayNode.QueueRedraw();
        UpdateStatusLabel();
    }

    private void RefreshAssetList()
    {
        var q = (_searchEdit.Text ?? "").Trim().ToLowerInvariant();
        _assetList.Clear();
        _filteredAssets.Clear();
        foreach (var item in _allAssets)
        {
            if (q.Length > 0 && !item.Key.Contains(q, StringComparison.OrdinalIgnoreCase))
                continue;
            string prefix = item.Group switch
            {
                AssetGroup.Building => "[建筑] ",
                AssetGroup.Landmark => "[地标] ",
                _ => "[道具] ",
            };
            _filteredAssets.Add(item);
            _assetList.AddItem($"{prefix}{item.Key}");
        }
    }

    private bool TryLoadBasemapOverlay()
    {
        var pngPath = Path.Combine(_mapSrcDir, "basemap.png");
        var jsonPath = Path.Combine(_mapSrcDir, "basemap.json");
        if (!File.Exists(pngPath) || !File.Exists(jsonPath)) return false;
        try
        {
            var meta = JsonSerializer.Deserialize<BasemapMeta>(File.ReadAllText(jsonPath, Encoding.UTF8), GameDataCatalog.JsonOpts);
            if (meta is null || meta.Width <= 0 || meta.Height <= 0) return false;
            var img = Image.LoadFromFile(pngPath);
            if (img is null) return false;
            var tex = ImageTexture.CreateFromImage(img);
            float ext = (float)(GameDataCatalog.Shared.Maps.TryGetValue(_mapId, out var cfg) ? cfg.HalfExtent : 320.0);
            _basemapPoly.Texture = tex;
            _basemapPoly.Polygon =
            [
                IsoMapRenderer.ToIso(-ext, -ext),
                IsoMapRenderer.ToIso(ext, -ext),
                IsoMapRenderer.ToIso(ext, ext),
                IsoMapRenderer.ToIso(-ext, ext),
            ];
            _basemapPoly.UV =
            [
                new Vector2(meta.Top[0], meta.Top[1]),
                new Vector2(meta.Right[0], meta.Right[1]),
                new Vector2(meta.Bottom[0], meta.Bottom[1]),
                new Vector2(meta.Left[0], meta.Left[1]),
            ];
            _basemapPoly.Color = new Color(1f, 1f, 1f, (float)_basemapAlphaSlider.Value);
            return true;
        }
        catch (Exception ex)
        {
            GD.PrintErr($"[MapEditorScene] Failed to load basemap overlay: {ex.Message}");
            return false;
        }
    }

    private bool TryLoadSourcesFromDisk()
    {
        var layoutPath = Path.Combine(_mapSrcDir, "layout.png");
        var biomePath = Path.Combine(_mapSrcDir, "biome.json");
        var manualPath = Path.Combine(_mapSrcDir, "manual.json");
        if (!File.Exists(layoutPath) || !File.Exists(biomePath) || !File.Exists(manualPath))
            return false;

        var img = Image.LoadFromFile(layoutPath);
        if (img is null) return false;
        img.Convert(Image.Format.Rgba8);
        _layoutW = img.GetWidth();
        _layoutH = img.GetHeight();
        _layoutRgba = img.GetData();
        _biome = MapBakeWriter.LoadBiome(biomePath);
        _manual = MapBakeWriter.LoadManual(manualPath);
        _lastLayoutMtime = File.GetLastWriteTimeUtc(layoutPath);
        _lastBiomeMtime = File.GetLastWriteTimeUtc(biomePath);
        return true;
    }

    private bool ReloadWatchedSources()
    {
        var layoutPath = Path.Combine(_mapSrcDir, "layout.png");
        var biomePath = Path.Combine(_mapSrcDir, "biome.json");
        if (!File.Exists(layoutPath) || !File.Exists(biomePath)) return false;

        var lmt = File.GetLastWriteTimeUtc(layoutPath);
        var bmt = File.GetLastWriteTimeUtc(biomePath);
        bool layoutChanged = lmt != _lastLayoutMtime;
        bool biomeChanged = bmt != _lastBiomeMtime;
        if (!layoutChanged && !biomeChanged) return false;

        if (layoutChanged && _layoutDirty)
        {
            _statusOverride = "草图有未保存修改，外部更新已暂停";
            _statusIsError = false;
            UpdateStatusLabel();
            layoutChanged = false;
        }
        if (!layoutChanged && !biomeChanged) return false;

        try
        {
            if (layoutChanged)
            {
                var img = Image.LoadFromFile(layoutPath);
                if (img is not null)
                {
                    img.Convert(Image.Format.Rgba8);
                    _layoutW = img.GetWidth();
                    _layoutH = img.GetHeight();
                    _layoutRgba = img.GetData();
                    SyncBrushPreviewFromLayout();
                }
                _lastLayoutMtime = lmt;
            }
            if (biomeChanged)
            {
                _biome = MapBakeWriter.LoadBiome(biomePath);
                _lastBiomeMtime = bmt;
            }
            _statusOverride = "检测到草图/biome 更新，已热重载";
            _statusIsError = false;
            return true;
        }
        catch (Exception ex)
        {
            _statusOverride = $"热重载失败: {ex.Message}";
            _statusIsError = true;
            UpdateStatusLabel();
            return false;
        }
    }

    private void RebakeInMemory(bool applyRender)
    {
        if (!_hasPaintedSources) return;
        var sw = Stopwatch.StartNew();
        var bake = MapBakeWriter.BakeFromSpecs(
            _mapId, _layoutRgba, _layoutW, _layoutH, _palette, _biome, _manual,
            GameDataCatalog.Shared, out _, out var errors);
        sw.Stop();
        _lastBakeMs = sw.Elapsed.TotalMilliseconds;

        if (bake is null || errors.Count > 0)
        {
            _statusOverride = errors.Count > 0 ? $"烘焙错误: {errors[0]}" : "烘焙失败";
            _statusIsError = true;
            UpdateStatusLabel();
            return;
        }

        _lastBake = bake;
        _statusIsError = !bake.Report.Ok;
        _statusOverride = bake.Report.Ok ? "" : $"可达性/校验错误 {bake.Report.Errors.Count} 项";

        if (applyRender)
        {
            _renderer.LoadMapData(bake.MapData);
            RefreshOverlaysFromBake(bake);
        }
        UpdateStatusLabel();
    }

    private void RefreshOverlaysFromBake(BakeResult bake)
    {
        int dim = bake.MapData.GridDim;
        var col = bake.CollisionGrid;
        var rgba = new byte[dim * dim * 4];
        for (int i = 0; i < col.Length; i++)
        {
            byte f = col[i];
            int o = i * 4;
            if ((f & IsoCellFlag.Blocked) != 0)
            {
                rgba[o] = 230;
                rgba[o + 1] = 40;
                rgba[o + 2] = 40;
                rgba[o + 3] = 89;
            }
            else if ((f & IsoCellFlag.Water) != 0)
            {
                rgba[o] = 40;
                rgba[o + 1] = 140;
                rgba[o + 2] = 240;
                rgba[o + 3] = 64;
            }
        }
        var img = Image.CreateFromData(dim, dim, false, Image.Format.Rgba8, rgba);
        var tex = ImageTexture.CreateFromImage(img);
        float ext = (float)bake.MapData.HalfExtent;
        Vector2[] diamond =
        [
            IsoMapRenderer.ToIso(-ext, -ext),
            IsoMapRenderer.ToIso(ext, -ext),
            IsoMapRenderer.ToIso(ext, ext),
            IsoMapRenderer.ToIso(-ext, ext),
        ];
        _collisionPoly.Polygon = diamond;
        _collisionMat.SetShaderParameter("mask_tex", tex);
        _collisionMat.SetShaderParameter("ext", ext);

        _brushPreviewPoly.Polygon = diamond;
        _brushPreviewMat.SetShaderParameter("ext", ext);

        _overlayNode.GridDim = dim;
        _overlayNode.CellSize = bake.MapData.CellSize;
        _overlayNode.HalfExtent = bake.MapData.HalfExtent;
        _overlayNode.Unreachable = bake.Report.Reachability.UnreachablePoints;
        _overlayNode.SelectedProp = _selectedProp;
        _overlayNode.QueueRedraw();
    }

    private void UpdateOverlayVisibility()
    {
        _collisionPoly.Visible = _chkCollision.ButtonPressed;
        _basemapPoly.Visible = _chkBasemap.ButtonPressed && _hasBasemap;
        _overlayNode.ShowReachability = _chkReach.ButtonPressed;
        _overlayNode.ShowEntities = _chkEntities.ButtonPressed;
        _overlayNode.QueueRedraw();
    }

    private void UpdateStatusLabel()
    {
        if (_statusLabel is null) return;
        int manCount = _lastBake?.Report.ManualProps ?? _manual.Props.Count;
        int autoCount = _lastBake?.Report.AutoProps ?? 0;
        int errCount = _lastBake?.Report.Errors.Count ?? 0;
        string modeName = _mode switch { EditorMode.Terrain => "地形", EditorMode.Entities => "实体", _ => "摆件" };
        string dirtyStr = _dirty ? " [未保存*]" : "";
        string extra = "";
        if (_mode == EditorMode.Props)
        {
            extra = _placingAsset is not null ? $"\n放置: {_placingAsset.Key}" :
                _selectedProp is not null ? $"\n选中: {_selectedProp.Id} (Scale={_selectedProp.Scale ?? 1.0:F2})" : "";
        }
        else if (_mode == EditorMode.Terrain)
        {
            var entry = _palette.FirstOrDefault(e => e.Id == _selectedTerrainId);
            extra = $"\n画笔: {entry?.Name ?? _selectedTerrainId.ToString()} (R={_brushRadius})";
        }
        else if (!string.IsNullOrEmpty(_overlayNode.SelectedEntityLabel))
        {
            extra = $"\n{_overlayNode.SelectedEntityLabel}";
        }

        var txt = $"[{modeName}] manual={manCount} auto={autoCount} err={errCount} ({_lastBakeMs:F0}ms){dirtyStr}{extra}";
        if (!string.IsNullOrEmpty(_statusOverride)) txt += $"\n{_statusOverride}";
        _statusLabel.Text = txt;
        _statusLabel.AddThemeColorOverride("font_color", _statusIsError ? new Color(1f, 0.45f, 0.45f) : new Color(0.86f, 0.94f, 0.86f));
    }

    private void ScheduleRebake()
    {
        _dirty = true;
        _rebakeTimer = 0.3;
        UpdateStatusLabel();
    }

    private UndoSnapshot CaptureSnapshot() =>
        new((byte[])_layoutRgba.Clone(), MapBakeWriter.SerializeManual(_manual), CaptureEntityJson());

    private void PushUndo(UndoSnapshot snap)
    {
        _undoStack.Add(snap);
        if (_undoStack.Count > MaxUndoSteps)
            _undoStack.RemoveAt(0);
        _redoStack.Clear();
    }

    private void ApplySnapshot(UndoSnapshot snap)
    {
        Buffer.BlockCopy(snap.LayoutRgba, 0, _layoutRgba, 0, System.Math.Min(_layoutRgba.Length, snap.LayoutRgba.Length));
        SyncBrushPreviewFromLayout();
        _manual = JsonSerializer.Deserialize<ManualSpec>(snap.ManualJson, GameDataCatalog.JsonOpts) ?? new ManualSpec();
        ApplyEntityJson(snap.EntityJson);
        _selectedProp = null;
        _overlayNode.SelectedProp = null;
        _dirty = true;
        _layoutDirty = true;
        _manualDirty = true;
        RebakeInMemory(applyRender: true);
    }

    private void PerformUndo()
    {
        if (_undoStack.Count == 0) return;
        _redoStack.Add(CaptureSnapshot());
        var snap = _undoStack[^1];
        _undoStack.RemoveAt(_undoStack.Count - 1);
        ApplySnapshot(snap);
        _statusOverride = "已撤销";
        UpdateStatusLabel();
    }

    private void PerformRedo()
    {
        if (_redoStack.Count == 0) return;
        _undoStack.Add(CaptureSnapshot());
        var snap = _redoStack[^1];
        _redoStack.RemoveAt(_redoStack.Count - 1);
        ApplySnapshot(snap);
        _statusOverride = "已重做";
        UpdateStatusLabel();
    }

    private void SaveAll()
    {
        if (!_hasPaintedSources) return;
        RebakeInMemory(applyRender: true);
        if (_lastBake is null || !_lastBake.Report.Ok)
        {
            _statusOverride = "存在烘焙错误，未写入任何文件";
            _statusIsError = true;
            UpdateStatusLabel();
            return;
        }

        if (_entitiesDirty)
            SaveEntitiesToWorldJson();

        if (_layoutDirty)
        {
            var layoutPath = Path.Combine(_mapSrcDir, "layout.png");
            var img = Image.CreateFromData(_layoutW, _layoutH, false, Image.Format.Rgba8, _layoutRgba);
            img.SavePng(layoutPath);
            _lastLayoutMtime = File.GetLastWriteTimeUtc(layoutPath);
            _layoutDirty = false;
        }

        var manualPath = Path.Combine(_mapSrcDir, "manual.json");
        File.WriteAllText(manualPath, MapBakeWriter.SerializeManual(_manual), Encoding.UTF8);
        _manualDirty = false;

        MapBakeWriter.WriteOutputs(_repoRoot, _mapId, _lastBake.MapData);
        _dirty = false;
        _entitiesDirty = false;
        _statusOverride = "已保存全部改动并写入地图数据";
        _statusIsError = false;
        UpdateStatusLabel();
    }

    private IsoPropSpec AddManualProp(AssetListItem asset, double wx, double wz)
    {
        string kind = asset.Group switch
        {
            AssetGroup.Building => "building",
            AssetGroup.Landmark => asset.Key.Contains("bridge", StringComparison.OrdinalIgnoreCase) ? "bridge" : "terrain_landmark",
            _ => asset.Key,
        };
        double footprint = asset.Group == AssetGroup.Prop ? 2.0 : System.Math.Round(asset.WorldUnitsWidth * 0.8, 2);

        int n = 1;
        var usedIds = _manual.Props.Select(p => p.Id).ToHashSet(StringComparer.Ordinal);
        string id;
        do { id = $"m_{asset.Key}_{n++}"; } while (usedIds.Contains(id));

        var prop = new IsoPropSpec
        {
            Id = id,
            Kind = kind,
            AssetKey = asset.Key,
            X = System.Math.Round(wx, 2),
            Z = System.Math.Round(wz, 2),
            W = footprint,
            D = footprint,
            Scale = 1.0,
            FlipX = false,
        };
        _manual.Props.Add(prop);
        _manualDirty = true;
        return prop;
    }

    private IsoPropSpec? FindClosestProp(Vector2 mouseIso, bool autoOnly)
    {
        float threshold = 48f / System.Math.Max(0.05f, _zoom);
        float bestDist = threshold;
        IsoPropSpec? best = null;
        var list = autoOnly ? _lastBake?.MapData.Props : _manual.Props;
        if (list is null) return null;
        foreach (var p in list)
        {
            if (autoOnly && !p.Id.StartsWith("auto_", StringComparison.Ordinal)) continue;
            var pos = IsoMapRenderer.ToIso(p.X, p.Z);
            float d = pos.DistanceTo(mouseIso);
            if (d < bestDist)
            {
                bestDist = d;
                best = p;
            }
        }
        return best;
    }

    public override void _Process(double delta)
    {
        if (!string.IsNullOrEmpty(_snapshotPath))
        {
            _framesWaited++;
            if (_framesWaited >= 5)
            {
                var img = GetViewport().GetTexture().GetImage();
                var dir = Path.GetDirectoryName(_snapshotPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                var err = img.SavePng(_snapshotPath);
                GD.Print($"[MapEditorScene] Snapshot saved to {_snapshotPath} (err={err}, size={img.GetWidth()}x{img.GetHeight()})");
                GetTree().Quit(err == Error.Ok ? 0 : 1);
            }
            return;
        }

        if (_hasPaintedSources)
        {
            if (_rebakeTimer > 0)
            {
                _rebakeTimer -= delta;
                if (_rebakeTimer <= 0) RebakeInMemory(applyRender: true);
            }

            _pollTimer += delta;
            if (_pollTimer >= 0.5)
            {
                _pollTimer = 0;
                if (ReloadWatchedSources())
                    RebakeInMemory(applyRender: true);
            }
        }

        // Skip WASD / arrow camera movement while typing inside the search LineEdit
        if (GetViewport().GuiGetFocusOwner() is LineEdit)
            return;

        float dt = (float)delta;
        float speed = 900f / System.Math.Max(0.03f, _camera.Zoom.X);
        var move = Vector2.Zero;
        if (Input.IsKeyPressed(Key.W) || Input.IsKeyPressed(Key.Up)) move.Y -= 1f;
        if (Input.IsKeyPressed(Key.S) || Input.IsKeyPressed(Key.Down)) move.Y += 1f;
        if (Input.IsKeyPressed(Key.A) || Input.IsKeyPressed(Key.Left)) move.X -= 1f;
        if (Input.IsKeyPressed(Key.D) || Input.IsKeyPressed(Key.Right)) move.X += 1f;
        if (move != Vector2.Zero)
            _camera.Position += move.Normalized() * speed * dt;
    }

    private void ApplyZoomAtMouse(float targetZoom)
    {
        float oldZoom = _zoom;
        float nextZoom = System.Math.Clamp(targetZoom, 0.03f, 3.0f);
        if (MathF.Abs(nextZoom - oldZoom) < 1e-6f) return;

        var vp = GetViewport();
        var viewCenter = vp.GetVisibleRect().Size * 0.5f;
        var mouseScreen = vp.GetMousePosition();
        var beforeIso = _camera.Position + (mouseScreen - viewCenter) / oldZoom;

        _zoom = nextZoom;
        _camera.Zoom = new Vector2(_zoom, _zoom);
        _camera.Position = beforeIso - (mouseScreen - viewCenter) / _zoom;
    }

    private bool HandleCameraInput(InputEvent e)
    {
        if (e is InputEventPanGesture pg)
        {
            // Two-finger scroll on macOS trackpad: positive delta scrolls content up/left.
            _camera.Position += pg.Delta * 24f / System.Math.Max(0.03f, _zoom);
            return true;
        }
        if (e is InputEventMagnifyGesture mg)
        {
            ApplyZoomAtMouse(_zoom * mg.Factor);
            return true;
        }
        if (e is InputEventMouseButton mb)
        {
            if (mb.ButtonIndex == MouseButton.Middle)
            {
                _panning = mb.Pressed;
                _lastMousePos = mb.Position;
                return true;
            }
            if (mb.ButtonIndex == MouseButton.Left &&
                ((mb.Pressed && (Input.IsKeyPressed(Key.Space) || mb.AltPressed)) || (!mb.Pressed && _panning)))
            {
                _panning = mb.Pressed;
                _lastMousePos = mb.Position;
                return true;
            }
            if (mb.Pressed && mb.ButtonIndex == MouseButton.WheelUp)
            {
                ApplyZoomAtMouse(_zoom * 1.15f);
                return true;
            }
            if (mb.Pressed && mb.ButtonIndex == MouseButton.WheelDown)
            {
                ApplyZoomAtMouse(_zoom / 1.15f);
                return true;
            }
        }
        if (e is InputEventMouseMotion mm && _panning)
        {
            var delta = mm.Position - _lastMousePos;
            _lastMousePos = mm.Position;
            _camera.Position -= delta / System.Math.Max(0.03f, _camera.Zoom.X);
            return true;
        }
        return false;
    }

    public override void _UnhandledInput(InputEvent @event)
    {
        if (HandleCameraInput(@event))
            return;

        if (@event is InputEventKey ke && ke.Pressed && !ke.Echo)
        {
            bool mod = ke.CtrlPressed || ke.MetaPressed;
            if (mod && ke.Keycode == Key.S) { SaveAll(); return; }
            if (mod && ke.Keycode == Key.Z)
            {
                if (ke.ShiftPressed) PerformRedo();
                else PerformUndo();
                return;
            }
            if (ke.Keycode == Key.Tab)
            {
                var next = _mode switch
                {
                    EditorMode.Props => EditorMode.Terrain,
                    EditorMode.Terrain => EditorMode.Entities,
                    _ => EditorMode.Props,
                };
                SetMode(next);
                return;
            }
            if (ke.Keycode == Key.B && _hasBasemap)
            {
                _chkBasemap.ButtonPressed = !_chkBasemap.ButtonPressed;
                return;
            }
            if (ke.Keycode == Key.Escape)
            {
                _selectedProp = null;
                _placingAsset = null;
                _assetList.DeselectAll();
                _overlayNode.SelectedProp = null;
                _overlayNode.QueueRedraw();
                UpdateStatusLabel();
                return;
            }
            if (_mode == EditorMode.Terrain)
            {
                if (ke.Keycode == Key.Bracketleft) { SetBrushRadius(_brushRadius - 1); return; }
                if (ke.Keycode == Key.Bracketright) { SetBrushRadius(_brushRadius + 1); return; }
            }
            if (_mode == EditorMode.Props && _selectedProp is not null && _hasPaintedSources)
            {
                if (ke.Keycode == Key.Delete || ke.Keycode == Key.Backspace)
                {
                    PushUndo(CaptureSnapshot());
                    _manual.Props.Remove(_selectedProp);
                    _selectedProp = null;
                    _overlayNode.SelectedProp = null;
                    _manualDirty = true;
                    ScheduleRebake();
                }
                else if (ke.Keycode == Key.F)
                {
                    PushUndo(CaptureSnapshot());
                    _selectedProp.FlipX = !(_selectedProp.FlipX ?? false);
                    _manualDirty = true;
                    ScheduleRebake();
                }
                else if (ke.Keycode == Key.Bracketleft)
                {
                    PushUndo(CaptureSnapshot());
                    _selectedProp.Scale = System.Math.Round(System.Math.Clamp((_selectedProp.Scale ?? 1.0) - 0.05, 0.3, 3.0), 2);
                    _manualDirty = true;
                    ScheduleRebake();
                }
                else if (ke.Keycode == Key.Bracketright)
                {
                    PushUndo(CaptureSnapshot());
                    _selectedProp.Scale = System.Math.Round(System.Math.Clamp((_selectedProp.Scale ?? 1.0) + 0.05, 0.3, 3.0), 2);
                    _manualDirty = true;
                    ScheduleRebake();
                }
            }
            return;
        }

        if (@event is InputEventMouseButton mb)
        {
            if (mb.Pressed)
                GetViewport().GuiReleaseFocus();

            if (_mode == EditorMode.Terrain && _hasPaintedSources)
            {
                HandleTerrainMouseButton(mb);
                return;
            }
            if (_mode == EditorMode.Entities && _hasPaintedSources)
            {
                HandleEntityMouseButton(mb);
                return;
            }

            if (mb.ButtonIndex == MouseButton.Left && _hasPaintedSources)
            {
                var mouseIso = GetGlobalMousePosition();
                if (mb.Pressed)
                {
                    var hit = FindClosestProp(mouseIso, autoOnly: false);
                    if (hit is not null && _placingAsset is null)
                    {
                        _pendingStrokeBefore = CaptureSnapshot();
                        _selectedProp = hit;
                        _draggingProp = true;
                        _overlayNode.SelectedProp = hit;
                        _overlayNode.QueueRedraw();
                        UpdateStatusLabel();
                    }
                    else if (_placingAsset is not null)
                    {
                        PushUndo(CaptureSnapshot());
                        var w = IsoProjection.IsoScreenToWorld(mouseIso.X, mouseIso.Y);
                        var created = AddManualProp(_placingAsset, w.X, w.Z);
                        _selectedProp = created;
                        _overlayNode.SelectedProp = created;
                        ScheduleRebake();
                    }
                    else
                    {
                        _selectedProp = null;
                        _overlayNode.SelectedProp = null;
                        _overlayNode.QueueRedraw();
                        UpdateStatusLabel();
                    }
                }
                else
                {
                    if (_draggingProp && _pendingStrokeBefore is not null)
                    {
                        PushUndo(_pendingStrokeBefore);
                        _pendingStrokeBefore = null;
                    }
                    _draggingProp = false;
                }
            }
            else if (mb.Pressed && mb.ButtonIndex == MouseButton.Right && _hasPaintedSources)
            {
                var mouseIso = GetGlobalMousePosition();
                var autoHit = FindClosestProp(mouseIso, autoOnly: true);
                if (autoHit is not null)
                {
                    PushUndo(CaptureSnapshot());
                    _manual.Exclusions.Add(new ExclusionCircle
                    {
                        X = System.Math.Round(autoHit.X, 2),
                        Z = System.Math.Round(autoHit.Z, 2),
                        R = 3.0,
                    });
                    _manualDirty = true;
                    _statusOverride = $"已添加排除区 ({autoHit.X:F1}, {autoHit.Z:F1}, r=3)";
                    ScheduleRebake();
                }
            }
        }
        else if (@event is InputEventMouseMotion mm)
        {
            if (_mode == EditorMode.Terrain && _paintingStroke)
            {
                PaintAtIsoPos(GetGlobalMousePosition());
            }
            else if (_mode == EditorMode.Entities)
            {
                HandleEntityMouseMotion(GetGlobalMousePosition());
            }
            else if (_draggingProp && _selectedProp is not null)
            {
                var mouseIso = GetGlobalMousePosition();
                var w = IsoProjection.IsoScreenToWorld(mouseIso.X, mouseIso.Y);
                _selectedProp.X = System.Math.Round(w.X, 2);
                _selectedProp.Z = System.Math.Round(w.Z, 2);
                _manualDirty = true;
                _overlayNode.QueueRedraw();
                ScheduleRebake();
            }
        }
    }

    // Stub hooks implemented in MapEditorScene.Entities.cs (Step 4)
    private int RunSelftest()
    {
        if (!_hasPaintedSources || _lastBake is null)
        {
            GD.PrintErr("[SELFTEST FAIL] starter_village painted sources not loaded.");
            return 1;
        }
        int origManual = _manual.Props.Count;
        var origEntities = CaptureEntityJson();
        var treeItem = _allAssets.FirstOrDefault(a => a.Group == AssetGroup.Prop && a.Key == "peach_tree");
        var pavItem = _allAssets.FirstOrDefault(a => a.Group == AssetGroup.Building && a.Key == "sv_gaze_pavilion");
        if (treeItem is null || pavItem is null)
        {
            GD.PrintErr("[SELFTEST FAIL] Missing peach_tree or sv_gaze_pavilion in asset catalog.");
            return 1;
        }

        // 1. Props placement & footprint blocking
        var tree = AddManualProp(treeItem, -200, 180);
        var pav = AddManualProp(pavItem, -200, 180);
        RebakeInMemory(applyRender: false);
        if (_lastBake is null || _lastBake.Report.ManualProps != origManual + 2)
        {
            GD.PrintErr($"[SELFTEST FAIL] Expected manualProps={origManual + 2}, got {_lastBake?.Report.ManualProps}");
            return 1;
        }
        if (new IsoNavGrid(_lastBake.MapData).IsWalkable(-200, 180))
        {
            GD.PrintErr("[SELFTEST FAIL] Pavilion footprint cell (-200, 180) should be blocked.");
            return 1;
        }
        _manual.Props.Remove(pav);
        _manual.Props.Remove(tree);

        // 2. Exclusion circle
        var sampleAuto = _lastBake.MapData.Props.FirstOrDefault(p => p.Id.StartsWith("auto_", StringComparison.Ordinal));
        if (sampleAuto is null) { GD.PrintErr("[SELFTEST FAIL] No auto prop found."); return 1; }
        double ex = sampleAuto.X, ez = sampleAuto.Z;
        _manual.Exclusions.Add(new ExclusionCircle { X = ex, Z = ez, R = 3.0 });
        RebakeInMemory(applyRender: false);
        if (_lastBake!.MapData.Props.Any(p => p.Id.StartsWith("auto_", StringComparison.Ordinal) && IsoProjection.Distance2D(p.X, p.Z, ex, ez) < 2.5))
        {
            GD.PrintErr($"[SELFTEST FAIL] Auto prop remained near exclusion ({ex}, {ez}).");
            return 1;
        }

        // 3. Terrain brush + undo
        RebakeInMemory(applyRender: false);
        var snapBeforeBrush = CaptureSnapshot();
        _selectedTerrainId = (byte)PaintTerrainId.DeepWater;
        _brushRadius = 3;
        PaintAtIsoPos(IsoMapRenderer.ToIso(-200, 180));
        PushUndo(snapBeforeBrush);
        RebakeInMemory(applyRender: false);
        if (new IsoNavGrid(_lastBake!.MapData).IsWalkable(-200, 180))
        {
            GD.PrintErr("[SELFTEST FAIL] DeepWater brush stroke at (-200, 180) should block cell.");
            return 1;
        }
        PerformUndo();
        if (!new IsoNavGrid(_lastBake!.MapData).IsWalkable(-200, 180))
        {
            GD.PrintErr("[SELFTEST FAIL] Undo after DeepWater brush should restore walkability at (-200, 180).");
            return 1;
        }

        // 4. Entity editing + reachability warning + restore
        if (!RunEntitySelftest())
        {
            ApplyEntityJson(origEntities);
            return 1;
        }
        ApplyEntityJson(origEntities);

        // 5. Camera pan/magnify gesture test
        var origCamPos = _camera.Position;
        var origZoom = _zoom;
        bool panHandled = HandleCameraInput(new InputEventPanGesture { Delta = new Vector2(10, 0) });
        if (!panHandled || _camera.Position == origCamPos)
        {
            GD.PrintErr($"[SELFTEST FAIL] Pan gesture did not move camera (handled={panHandled}, pos={_camera.Position}).");
            return 1;
        }
        bool magHandled = HandleCameraInput(new InputEventMagnifyGesture { Factor = 1.5f });
        if (!magHandled || _zoom <= origZoom)
        {
            GD.PrintErr($"[SELFTEST FAIL] Magnify gesture did not increase zoom (handled={magHandled}, zoom={_zoom} <= {origZoom}).");
            return 1;
        }
        _camera.Position = origCamPos;
        _zoom = origZoom;
        _camera.Zoom = new Vector2(_zoom, _zoom);

        GD.Print($"SELFTEST OK (rebakeMs={_lastBakeMs:F0}, origManual={origManual}, exclusionChecked=({ex:F1},{ez:F1}))");
        return 0;
    }

    private static string? GetArg(string[] args, string flag)
    {
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (args[i] == flag) return args[i + 1];
        }
        return null;
    }
}
