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

    private readonly List<OccludableEntry> _occludables = [];
    private readonly List<(Node2D Node, float Life, float MaxLife)> _ripples = [];
    private readonly List<ShaderMaterial> _waterShaders = [];

    private NavPathDrawNode _navPathNode = null!;
    private TargetRingNode _targetRingNode = null!;
    private AmbientParticleDrawNode _ambientDrawNode = null!;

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
        _ambientDrawNode = new AmbientParticleDrawNode { Name = "AmbientParticleDrawNode" };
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
        ClearLayer(GroundLayer);
        ClearLayer(DecalLayer);
        ClearLayer(WorldSortableLayer);
        ClearLayer(VfxLayer);
        ClearLayer(AmbientLayer);
        _occludables.Clear();
        _ripples.Clear();
        _waterShaders.Clear();
        Bridges.Clear();

        _navPathNode = new NavPathDrawNode { Visible = false };
        _targetRingNode = new TargetRingNode { Visible = false };
        _ambientDrawNode = new AmbientParticleDrawNode { Name = "AmbientParticleDrawNode" };
        DecalLayer.AddChild(_targetRingNode);
        DecalLayer.AddChild(_navPathNode);
        AmbientLayer.AddChild(_ambientDrawNode);

        CurrentMapId = mapId;
        var cat = GameDataCatalog.Shared;
        var mapData = LoadIsoMapData(mapId);
        CurrentMapData = mapData;
        NavGrid = new IsoNavGrid(mapData);

        // 切图前多线程并发预解码本图所需贴图 PNG，大幅缩短切图主线程卡顿
        var preloadPaths = new List<string>(128);
        var reg = IsoAssetRegistry.Shared;
        foreach (var tdv in reg.TileDefs.Values) preloadPaths.Add(tdv.ImagePath);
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

        var ext = (float)mapData.HalfExtent;
        Vector2[] corners =
        [
            ToIso(-ext, -ext),
            ToIso(ext, -ext),
            ToIso(ext, ext),
            ToIso(-ext, ext),
        ];

        // 1. Base terrain seamless tile
        var baseTileKey = ResolveBaseTileKey(mapId);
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

        // Safe zone golden dashed aura ring
        if (cat.Maps.TryGetValue(mapId, out var mapCfg) && mapCfg.SafeZone.Radius > 0)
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
        if (mapId == "starter_village") BuildStarterVillageWall();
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
    }

    public void UpdateNavPath(Vector2? originIso, IReadOnlyList<IsoWorldPoint> waypoints, float nowSec)
    {
        if (originIso is null || waypoints.Count == 0)
        {
            _navPathNode.Visible = false;
            return;
        }
        var pts = new List<Vector2>(waypoints.Count + 1) { originIso.Value };
        foreach (var wp in waypoints) pts.Add(ToIso(wp.X, wp.Z));
        _navPathNode.Points = pts;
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
        _targetRingNode.Position = ToIso(wx.Value, wz.Value);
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
            var particles = _ambientDrawNode.Particles;
            for (int i = 0; i < particles.Count; i++)
            {
                var p = particles[i];
                p.Life += dt;
                if (p.Life >= p.MaxLife) p.Life -= p.MaxLife;
                particles[i] = p;
            }
            _ambientDrawNode.QueueRedraw();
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
