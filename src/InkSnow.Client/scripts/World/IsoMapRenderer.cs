using System.Text.Json;
using Godot;
using InkSnow.Client.Ui;
using InkSnow.Shared.Data;
using InkSnow.Shared.Math;

namespace InkSnow.Client.World;

/// <summary>
/// Godot 4.8 原生 2.5D 等距地图渲染器：
/// 优先加载 Tiled 编译产物 assets/iso/maps/{mapId}.json，回退 data/compiled；
/// 1:1 复刻青墨镇八角暖石板城内 + 双青砖主干大道 + 金纹圆阵 + sv_wall_seg_* 真实手绘城墙 + 城门/月亮门三段切片深度排序 + 东清溪四带水岸与水纹 Shader。
/// </summary>
public sealed partial class IsoMapRenderer : Node2D
{
    public Node2D GroundLayer { get; private set; } = null!;
    public Node2D DecalLayer { get; private set; } = null!;
    public Node2D WorldSortableLayer { get; private set; } = null!;
    public Node2D VfxLayer { get; private set; } = null!;
    public Node2D AmbientLayer { get; private set; } = null!;

    public string CurrentMapId { get; private set; } = "starter_village";
    public IsoMapData? CurrentMapData { get; private set; }
    public IsoNavGrid? NavGrid { get; private set; }
    public List<(double X, double Z, double W, double D)> Bridges { get; } = [];

    private struct OccludableEntry
    {
        public Node2D Node;
        public float Sx;
        public float Sy;
        public float HeightPx;
        public float HalfW;
        public float LastAlpha;
    }

    private struct AmbientParticle
    {
        public float BaseX;
        public float BaseY;
        public float Vx;
        public float Vy;
        public float Phase;
        public float Life;
        public float MaxLife;
        public float Radius;
        public Color Color;
    }

    private sealed partial class AmbientParticleDrawNode : Node2D
    {
        public readonly List<AmbientParticle> Particles = new(40);

        public override void _Draw()
        {
            for (int i = 0; i < Particles.Count; i++)
            {
                var p = Particles[i];
                float t = p.Life / p.MaxLife;
                float a = MathF.Sin(t * MathF.PI) * 0.85f;
                if (a <= 0.01f) continue;
                float sway = MathF.Sin((p.Life + p.Phase) * 2f) * 20f;
                var pos = new Vector2(p.BaseX + p.Vx * p.Life + sway, p.BaseY + p.Vy * p.Life);
                DrawCircle(pos, p.Radius, new Color(p.Color.R, p.Color.G, p.Color.B, a));
            }
        }
    }

    private static ShaderMaterial? _treeSwayMaterial;
    private static ShaderMaterial GetTreeSwayMaterial()
    {
        if (_treeSwayMaterial is not null) return _treeSwayMaterial;
        var shader = new Shader
        {
            Code = """
                shader_type canvas_item;
                void vertex() {
                    float worldSeed = MODEL_MATRIX[3].x * 0.013 + MODEL_MATRIX[3].y * 0.017;
                    VERTEX.x += sin(TIME * 1.3 + worldSeed) * (1.0 - UV.y) * 4.5;
                }
                """,
        };
        _treeSwayMaterial = new ShaderMaterial { Shader = shader };
        return _treeSwayMaterial;
    }

    private struct StaticPropVis
    {
        public Node2D Node;
        public Rect2 Bounds;
        public bool Visible;
    }

    private sealed partial class StaticShadowBatchNode : Node2D
    {
        public readonly List<(Vector2 Pos, float Rx, float Ry, Color Color)> Ellipses = new(256);
        private static readonly Vector2[] UnitEllipse16 = BuildUnitEllipse16();
        private readonly Vector2[] _polyBuf = new Vector2[16];

        private static Vector2[] BuildUnitEllipse16()
        {
            var pts = new Vector2[16];
            for (int i = 0; i < 16; i++)
            {
                float a = i * Mathf.Tau / 16f;
                pts[i] = new Vector2(MathF.Cos(a), MathF.Sin(a));
            }
            return pts;
        }

        public override void _Draw()
        {
            for (int i = 0; i < Ellipses.Count; i++)
            {
                var e = Ellipses[i];
                for (int k = 0; k < 16; k++)
                    _polyBuf[k] = new Vector2(e.Pos.X + UnitEllipse16[k].X * e.Rx, e.Pos.Y + UnitEllipse16[k].Y * e.Ry);
                DrawColoredPolygon(_polyBuf, e.Color);
            }
        }
    }

    private readonly List<OccludableEntry> _occludables = [];
    private readonly List<StaticPropVis> _staticProps = [];
    private readonly List<(Node2D Node, float Life, float MaxLife)> _ripples = [];
    private readonly List<ShaderMaterial> _waterShaders = [];

    private NavPathDrawNode _navPathNode = null!;
    private TargetRingNode _targetRingNode = null!;
    private AmbientParticleDrawNode _ambientDrawNode = null!;
    private StaticShadowBatchNode _staticShadowBatch = null!;
    private float _ambientRedrawAccum;
    private bool _hasLastCullRect;
    private Vector2 _lastCullPos;
    private Vector2 _lastCullSize;
    private float _lastTargetRingRedrawSec = -10f;
    private Vector2 _lastTargetRingPos;
    private float _lastTargetRingRadius;
    private Color _lastTargetRingColor;
    private float _lastNavRedrawSec = -10f;
    private Vector2 _lastNavOrigin;
    private int _lastNavCount;

    public override void _Ready()
    {
        GroundLayer = new Node2D { Name = "GroundLayer", ZIndex = 0 };
        DecalLayer = new Node2D { Name = "DecalLayer", ZIndex = 10 };
        WorldSortableLayer = new Node2D { Name = "WorldSortableLayer", ZIndex = 20, YSortEnabled = true };
        VfxLayer = new Node2D { Name = "VfxLayer", ZIndex = 40 };
        AmbientLayer = new Node2D { Name = "AmbientLayer", ZIndex = 60 };

        AddChild(GroundLayer);
        AddChild(DecalLayer);
        AddChild(WorldSortableLayer);
        AddChild(VfxLayer);
        AddChild(AmbientLayer);

        _navPathNode = new NavPathDrawNode { Visible = false };
        _targetRingNode = new TargetRingNode { Visible = false };
        _staticShadowBatch = new StaticShadowBatchNode { Name = "StaticShadowBatchNode", ZIndex = 5 };
        _ambientDrawNode = new AmbientParticleDrawNode { Name = "AmbientParticleDrawNode" };
        DecalLayer.AddChild(_staticShadowBatch);
        DecalLayer.AddChild(_targetRingNode);
        DecalLayer.AddChild(_navPathNode);
        AmbientLayer.AddChild(_ambientDrawNode);
    }

    private static IsoMapData LoadIsoMapData(string mapId)
    {
        var compiledPath = ProjectSettings.GlobalizePath($"res://assets/iso/maps/{mapId}.json");
        if (File.Exists(compiledPath))
        {
            try
            {
                var parsed = JsonSerializer.Deserialize<IsoMapData>(File.ReadAllText(compiledPath), GameDataCatalog.JsonOpts);
                if (parsed is not null && parsed.Props.Count > 0)
                    return parsed;
            }
            catch (Exception ex)
            {
                GD.PrintErr($"[IsoMapRenderer] Failed to load Tiled map JSON {compiledPath}: {ex.Message}");
            }
        }
        var cat = GameDataCatalog.Shared;
        return cat.IsoMaps.TryGetValue(mapId, out var seed) ? seed : cat.IsoMaps[GameConstants.DefaultMapId];
    }

    public void LoadMap(string mapId)
    {
        IsoAssetRegistry.Shared.EnsureInitialized();
        var mapData = LoadIsoMapData(mapId);
        LoadMapDataCore(mapData);
    }

    public void LoadMapData(IsoMapData mapData)
    {
        IsoAssetRegistry.Shared.EnsureInitialized();
        LoadMapDataCore(mapData);
    }

    private void LoadMapDataCore(IsoMapData mapData)
    {
        var mapId = mapData.MapId;
        ClearLayer(GroundLayer);
        ClearLayer(DecalLayer);
        ClearLayer(WorldSortableLayer);
        ClearLayer(AmbientLayer);
        _occludables.Clear();
        _staticProps.Clear();
        _hasLastCullRect = false;
        _ambientRedrawAccum = 0f;
        _lastTargetRingRedrawSec = -10f;
        _lastNavRedrawSec = -10f;
        _lastNavCount = 0;
        _ripples.Clear();
        _waterShaders.Clear();
        Bridges.Clear();

        _navPathNode = new NavPathDrawNode { Visible = false };
        _targetRingNode = new TargetRingNode { Visible = false };
        _staticShadowBatch = new StaticShadowBatchNode { Name = "StaticShadowBatchNode", ZIndex = 5 };
        _ambientDrawNode = new AmbientParticleDrawNode { Name = "AmbientParticleDrawNode" };
        DecalLayer.AddChild(_staticShadowBatch);
        DecalLayer.AddChild(_targetRingNode);
        DecalLayer.AddChild(_navPathNode);
        AmbientLayer.AddChild(_ambientDrawNode);

        CurrentMapId = mapId;
        var cat = GameDataCatalog.Shared;
        CurrentMapData = mapData;
        NavGrid = new IsoNavGrid(mapData);

        var baseTileKey = ResolveBaseTileKey(mapId);
        // 切图前多线程并发预解码本图所需贴图 PNG（仅加载本地图引用到的地块），大幅缩短切图主线程卡顿
        var preloadPaths = new List<string>(96);
        var reg = IsoAssetRegistry.Shared;
        void AddTileIfExists(string key)
        {
            if (reg.TileDefs.TryGetValue(key, out var tdv)) preloadPaths.Add(tdv.ImagePath);
        }
        AddTileIfExists(baseTileKey);
        AddTileIfExists("grass");
        AddTileIfExists("stone");
        AddTileIfExists("blue_brick");
        AddTileIfExists("earth");
        AddTileIfExists("creek_water");
        if (mapData.Painted is { } paintedPreload)
        {
            AddTileIfExists(paintedPreload.Materials.Ground);
            AddTileIfExists(paintedPreload.Materials.Path);
            AddTileIfExists(paintedPreload.Materials.Stone);
            AddTileIfExists(paintedPreload.Materials.Water);
            if (!string.IsNullOrEmpty(paintedPreload.Materials.GroundB)) AddTileIfExists(paintedPreload.Materials.GroundB);
            if (!string.IsNullOrEmpty(paintedPreload.Materials.GroundC)) AddTileIfExists(paintedPreload.Materials.GroundC);
        }
        if (mapId == "crimson_forge") AddTileIfExists("lava_stream");
        for (int i = 0; i < mapData.Decals.Count; i++)
        {
            var dk = mapData.Decals[i].Kind;
            if (dk == "biome_autumn") AddTileIfExists("autumn_leaf");
            else if (dk == "biome_barren") AddTileIfExists("barren_rock");
            else if (dk == "bamboo_grove") AddTileIfExists("bamboo_moss");
        }
        for (int i = 0; i < mapData.Props.Count; i++)
        {
            var ak = mapData.Props[i].AssetKey;
            if (string.IsNullOrEmpty(ak)) continue;
            if (reg.Buildings.TryGetValue(ak, out var b)) preloadPaths.Add(b.ImagePath);
            else if (reg.Landmarks.TryGetValue(ak, out var l)) preloadPaths.Add(l.ImagePath);
            else if (reg.Props.TryGetValue(ak, out var pr)) preloadPaths.Add(pr.ImagePath);
        }
        foreach (var npc in cat.GetNpcsForMap(mapId))
            if (reg.Npcs.TryGetValue(npc.Id, out var np)) preloadPaths.Add(np.ImagePath);
        reg.PreloadTexturesParallel(preloadPaths);

        cat.Maps.TryGetValue(mapId, out var mapCfg);
        if (mapData.Painted is not null)
        {
            LoadPaintedGround(mapData);
        }
        else
        {
            var ext = (float)mapData.HalfExtent;
            Vector2[] corners =
            [
                ToIso(-ext, -ext),
                ToIso(ext, -ext),
                ToIso(ext, ext),
                ToIso(-ext, ext),
            ];

            // 1. Base terrain seamless tile
            var baseTex = IsoAssetRegistry.Shared.GetTileTexture(baseTileKey) ?? IsoAssetRegistry.Shared.GetTileTexture("grass");
            float baseTileScale = IsoAssetRegistry.Shared.TileDefs.TryGetValue(baseTileKey, out var td) ? td.TileScale : 0.56f;
            AddTexturedPoly(GroundLayer, corners, baseTex, Color.FromHtml(mapData.Theme.GroundHex), baseTileScale, 1.0f, 1.0f);

            // 1b. Macro sunlit/dappled-shade ground variation to reduce wallpaper repetition
            SpawnMacroPatches(mapId);

            var stoneTex = IsoAssetRegistry.Shared.GetTileTexture("stone");
            var blueBrickTex = IsoAssetRegistry.Shared.GetTileTexture("blue_brick") ?? stoneTex;
            var earthTex = IsoAssetRegistry.Shared.GetTileTexture("earth");
            var waterTex = IsoAssetRegistry.Shared.GetTileTexture("creek_water");
            var lavaTex = IsoAssetRegistry.Shared.GetTileTexture("lava_stream") ?? waterTex;
            bool isForgeMap = mapId == "crimson_forge";
            bool isSnowMap = mapId is "snowlisten_pass" or "snow_summit" or "paragon_realm";

            // 2. Starter village octagonal interior warm stone base
            if (mapId == "starter_village" && stoneTex is not null)
            {
                const double H = 174.0;
                const double E = 99.0;
                Vector2[] octPts =
                [
                    ToIso(-E, -H), ToIso(E, -H),
                    ToIso(H, -E), ToIso(H, E),
                    ToIso(E, H), ToIso(-E, H),
                    ToIso(-H, E), ToIso(-H, -E),
                ];
                AddTexturedPoly(GroundLayer, octPts, stoneTex, Colors.White, 0.42f, 0.74f, 0.96f);
            }

            // 3. Decals from compiled map data
            var roadCurbs = new List<Node2D>();
            var plazaOverlays = new List<Node2D>();
            foreach (var d in mapData.Decals)
            {
                if (d.Kind == "bridge")
                {
                    Bridges.Add((d.X, d.Z, d.W, d.D));
                }
                else if (d.Kind == "creek")
                {
                    RenderCreekDecal(d, isForgeMap && d.ColorHex.Contains("e0", StringComparison.OrdinalIgnoreCase) ? lavaTex : waterTex, mapId, isForgeMap, isSnowMap);
                }
                else if (d.Kind == "pond")
                {
                    var pts = BuildEllipsePoly(d.X, d.Z, d.W * 0.5, d.D * 0.5, 24);
                    AddTexturedPoly(GroundLayer, pts, waterTex, Color.FromHtml("#6fc3d0"), 0.65f, 1.0f, 0.92f, isWater: true);
                }
                else if (mapId == "starter_village" && d.Kind == "plaza")
                {
                    RenderStarterVillagePlaza(d, stoneTex, plazaOverlays);
                }
                else if (mapId == "starter_village" && d.Kind == "courtyard")
                {
                    double hw = d.W * 0.5, hd = d.D * 0.5;
                    Vector2[] pts =
                    [
                        ToIso(d.X - hw, d.Z - hd),
                        ToIso(d.X + hw, d.Z - hd),
                        ToIso(d.X + hw, d.Z + hd),
                        ToIso(d.X - hw, d.Z + hd),
                    ];
                    if (stoneTex is null)
                        GroundLayer.AddChild(new Polygon2D { Polygon = pts, Color = new Color(Color.FromHtml(d.ColorHex), (float)(d.Alpha ?? 0.9)) });
                    roadCurbs.Add(new Line2D
                    {
                        Points = [.. pts, pts[0]],
                        Width = 4.5f,
                        DefaultColor = new Color(Color.FromHtml("#8d826e"), 0.58f),
                    });
                }
                else if (mapId == "starter_village" && d.Kind == "road")
                {
                    RenderStarterVillageRoad(d, blueBrickTex ?? stoneTex, roadCurbs);
                }
                else if (d.Kind is "plaza" or "camp_pad")
                {
                    AddWorldRectDecal(GroundLayer, d.X, d.Z, d.W, d.D, stoneTex, Color.FromHtml(d.ColorHex), 0.42f, 0.74f, (float)(d.Alpha ?? 0.96), true);
                }
                else if (d.Kind is "dirt_path" or "road")
                {
                    if (d.Points is { Count: >= 2 })
                    {
                        var line = new Line2D
                        {
                            Points = d.Points.Select(p => ToIso(p.X, p.Z)).ToArray(),
                            Width = (float)Math.Max(16, d.W * 22),
                            DefaultColor = new Color(Color.FromHtml("#cbb386"), (float)(d.Alpha ?? 0.82)),
                            BeginCapMode = Line2D.LineCapMode.Round,
                            EndCapMode = Line2D.LineCapMode.Round,
                            JointMode = Line2D.LineJointMode.Round,
                        };
                        GroundLayer.AddChild(line);
                    }
                    else
                    {
                        var tex = d.Kind == "road" ? blueBrickTex : earthTex;
                        AddWorldRectDecal(GroundLayer, d.X, d.Z, d.W, d.D, tex, Color.FromHtml(d.ColorHex), 0.46f, 0.74f, (float)(d.Alpha ?? 0.92), false);
                    }
                }
                else if (d.Kind is "biome_autumn" or "biome_barren" or "bamboo_grove" or "wetland")
                {
                    var key = d.Kind switch
                    {
                        "biome_autumn" => "autumn_leaf",
                        "biome_barren" => "barren_rock",
                        "bamboo_grove" => "bamboo_moss",
                        _ => "grass",
                    };
                    var pts = BuildEllipsePoly(d.X, d.Z, d.W * 0.52, d.D * 0.52, 22);
                    var tex = IsoAssetRegistry.Shared.GetTileTexture(key);
                    AddTexturedPoly(GroundLayer, pts, tex, new Color(Color.FromHtml(d.ColorHex), (float)(d.Alpha ?? 0.55)), 0.52f, 1.0f, (float)(d.Alpha ?? 0.55));
                }
            }
            foreach (var rc in roadCurbs) GroundLayer.AddChild(rc);
            foreach (var po in plazaOverlays) GroundLayer.AddChild(po);
        }

        // Safe zone golden dashed aura ring
        if (mapCfg is not null && mapCfg.SafeZone.Radius > 0)
        {
            var ringPts = BuildEllipsePoly(mapCfg.SafeZone.X, mapCfg.SafeZone.Z, mapCfg.SafeZone.Radius, mapCfg.SafeZone.Radius, 64);
            var safeLine = new Line2D
            {
                Points = [.. ringPts, ringPts[0]],
                Width = 2.5f,
                DefaultColor = new Color(WuxiaTheme.GoldSoft, 0.36f),
            };
            GroundLayer.AddChild(safeLine);
        }

        // 4. Props (Buildings, 3-way sliced gates & moon gates, landmarks, bridges, trees, lanterns)
        foreach (var prop in mapData.Props)
        {
            SpawnProp(prop);
        }
        if (mapData.Painted is not null)
        {
            if (mapData.Painted.LegacyFeatures.Contains("starter_village_wall"))
                BuildStarterVillageWall();
        }
        else if (mapId == "starter_village") BuildStarterVillageWall();
        else if (mapId == "taoxi_road") BuildTaoxiStrongholdWalls();

        foreach (var go in mapData.GameObjects)
        {
            SpawnProp(new IsoPropSpec
            {
                Id = go.Id,
                Kind = "waypoint",
                AssetKey = "sv_teleport_circle",
                X = go.X,
                Z = go.Z,
                W = 2.5,
                D = 2.5,
                Label = go.Name,
                LightHex = "#5eead4",
            });
        }

        // 5. Subtle ambient particles (petals, maple leaves, snow, embers)
        SpawnAmbientParticles(mapId, mapCfg?.TerrainParadigm ?? "A");
        _staticShadowBatch.QueueRedraw();
    }

    private void RegisterStaticProp(Node2D node, Rect2 bounds)
    {
        _staticProps.Add(new StaticPropVis
        {
            Node = node,
            Bounds = bounds,
            Visible = true,
        });
    }

    public void UpdateViewportCulling(Rect2 viewRect)
    {
        if (_hasLastCullRect
            && (viewRect.Position - _lastCullPos).LengthSquared() < 64f * 64f
            && (viewRect.Size - _lastCullSize).LengthSquared() < 32f * 32f)
            return;

        _hasLastCullRect = true;
        _lastCullPos = viewRect.Position;
        _lastCullSize = viewRect.Size;

        var padded = viewRect.Grow(360f);
        for (int i = 0; i < _staticProps.Count; i++)
        {
            var prop = _staticProps[i];
            bool vis = padded.Intersects(prop.Bounds);
            if (vis != prop.Visible)
            {
                prop.Visible = vis;
                prop.Node.Visible = vis;
                _staticProps[i] = prop;
            }
        }
    }

    public void UpdateNavPath(Vector2? originIso, IReadOnlyList<IsoWorldPoint> waypoints, float nowSec)
    {
        if (originIso is null || waypoints.Count == 0)
        {
            _navPathNode.Visible = false;
            _lastNavCount = 0;
            return;
        }
        bool dirty = !_navPathNode.Visible
            || waypoints.Count != _lastNavCount
            || (originIso.Value - _lastNavOrigin).LengthSquared() > 1f
            || nowSec - _lastNavRedrawSec >= 1f / 30f;
        if (!dirty) return;

        var pts = _navPathNode.Points;
        pts.Clear();
        pts.Add(originIso.Value);
        for (int i = 0; i < waypoints.Count; i++) pts.Add(ToIso(waypoints[i].X, waypoints[i].Z));
        _lastNavOrigin = originIso.Value;
        _lastNavCount = waypoints.Count;
        _lastNavRedrawSec = nowSec;
        _navPathNode.Phase = nowSec * 40f;
        _navPathNode.Visible = true;
        _navPathNode.QueueRedraw();
    }

    public void UpdateTargetRing(double? wx, double? wz, float radius, Color color, float nowSec)
    {
        if (!wx.HasValue || !wz.HasValue)
        {
            _targetRingNode.Visible = false;
            return;
        }
        var pos = ToIso(wx.Value, wz.Value);
        bool dirty = !_targetRingNode.Visible
            || (pos - _lastTargetRingPos).LengthSquared() > 0.25f
            || MathF.Abs(radius - _lastTargetRingRadius) > 0.1f
            || color != _lastTargetRingColor
            || nowSec - _lastTargetRingRedrawSec >= 1f / 20f;
        if (!dirty) return;

        _lastTargetRingPos = pos;
        _lastTargetRingRadius = radius;
        _lastTargetRingColor = color;
        _lastTargetRingRedrawSec = nowSec;
        _targetRingNode.Position = pos;
        _targetRingNode.Radius = radius;
        _targetRingNode.RingColor = color;
        _targetRingNode.PulseTime = nowSec;
        _targetRingNode.Visible = true;
        _targetRingNode.QueueRedraw();
    }

    public void StepAnimations(float dt, float nowSec, Vector2? playerIso)
    {
        float fadeLerp = Math.Min(1f, dt * 12f);
        for (int i = 0; i < _occludables.Count; i++)
        {
            var entry = _occludables[i];
            if (!entry.Node.Visible) continue;
            bool behind = playerIso.HasValue &&
                          Math.Abs(playerIso.Value.X - entry.Sx) < entry.HalfW &&
                          playerIso.Value.Y < entry.Sy - 8f &&
                          playerIso.Value.Y > entry.Sy - entry.HeightPx;
            float targetA = behind ? 0.45f : 1f;
            if (Math.Abs(entry.LastAlpha - targetA) > 0.01f)
            {
                float nextA = entry.LastAlpha + (targetA - entry.LastAlpha) * fadeLerp;
                entry.LastAlpha = nextA;
                var m = entry.Node.Modulate;
                m.A = nextA;
                entry.Node.Modulate = m;
                _occludables[i] = entry;
            }
        }

        if (_ambientDrawNode.Particles.Count > 0)
        {
            _ambientRedrawAccum += dt;
            if (_ambientRedrawAccum >= 1f / 30f)
            {
                float stepDt = _ambientRedrawAccum;
                _ambientRedrawAccum = 0f;
                var particles = _ambientDrawNode.Particles;
                for (int i = 0; i < particles.Count; i++)
                {
                    var p = particles[i];
                    p.Life += stepDt;
                    if (p.Life >= p.MaxLife) p.Life -= p.MaxLife;
                    particles[i] = p;
                }
                _ambientDrawNode.QueueRedraw();
            }
        }

        for (int i = _ripples.Count - 1; i >= 0; i--)
        {
            var r = _ripples[i];
            float life = r.Life + dt;
            float t = life / r.MaxLife;
            if (t >= 1f)
            {
                r.Node.QueueFree();
                _ripples.RemoveAt(i);
            }
            else
            {
                r.Node.Scale = Vector2.One * (0.75f + t * 1.15f);
                var m = r.Node.Modulate;
                m.A = 1f - t;
                r.Node.Modulate = m;
                _ripples[i] = r with { Life = life };
            }
        }
    }
}
