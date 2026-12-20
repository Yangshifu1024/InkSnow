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

    private readonly List<(Node2D Node, float Sx, float Sy, float HeightPx, float HalfW)> _occludables = [];
    private readonly List<(Node2D Node, float Phase)> _swayingTrees = [];
    private readonly List<(Node2D Node, float BaseX, float BaseY, float Vx, float Vy, float Phase, float Life, float MaxLife, string Kind)> _particles = [];
    private readonly List<(Node2D Node, float Life, float MaxLife)> _ripples = [];
    private readonly List<ShaderMaterial> _waterShaders = [];

    private NavPathDrawNode _navPathNode = null!;
    private TargetRingNode _targetRingNode = null!;

    private sealed partial class NavPathDrawNode : Node2D
    {
        public List<Vector2> Points { get; set; } = [];
        public float Phase;
        public override void _Draw()
        {
            if (Points.Count < 2) return;
            for (int i = 0; i < Points.Count - 1; i++)
            {
                var a = Points[i];
                var b = Points[i + 1];
                var diff = b - a;
                float len = diff.Length();
                if (len < 1f) continue;
                var dir = diff / len;
                float period = 24f;
                float d = -(Phase % period);
                while (d < len)
                {
                    float s0 = Math.Max(0f, d);
                    float s1 = Math.Min(len, d + 14f);
                    if (s1 > s0 + 0.5f)
                    {
                        DrawLine(a + dir * s0, a + dir * s1, new Color(0.04f, 0.09f, 0.09f, 0.45f), 5.5f, true);
                        DrawLine(a + dir * s0, a + dir * s1, Color.FromHtml("#6ee7b7"), 2.8f, true);
                    }
                    d += period;
                }
            }
            var end = Points[^1];
            float pulse = 1f + MathF.Sin(Phase * 0.14f) * 0.08f;
            DrawArc(end, 16f * pulse, 0, Mathf.Tau, 28, Color.FromHtml("#6ee7b7"), 2.2f, true);
            DrawCircle(end, 5f * pulse, Color.FromHtml("#f2cf82"));
        }
    }

    private sealed partial class TargetRingNode : Node2D
    {
        public float Radius = 24f;
        public Color RingColor = Color.FromHtml("#facc15");
        public float PulseTime;
        public override void _Draw()
        {
            float p = 1f + MathF.Sin(PulseTime * 5.2f) * 0.07f;
            DrawSetTransform(Vector2.Zero, 0, new Vector2(1f, 0.5f));
            DrawArc(Vector2.Zero, Radius * p, 0, Mathf.Tau, 32, RingColor, 2.8f, true);
            DrawCircle(Vector2.Zero, Radius * 0.72f * p, new Color(RingColor, 0.15f));
        }
    }

    private static Shader? _waterShader;

    private static Shader GetWaterShader()
    {
        if (_waterShader is not null) return _waterShader;
        _waterShader = new Shader
        {
            Code = """
                shader_type canvas_item;
                uniform vec2 scroll_speed = vec2(-0.08, 0.04);
                uniform vec4 tint : source_color = vec4(0.75, 0.94, 0.98, 0.95);
                void fragment() {
                    vec2 uv = UV + TIME * scroll_speed;
                    float wave = sin(uv.y * 28.0 + TIME * 2.4) * 0.008;
                    vec4 c = texture(TEXTURE, vec2(uv.x + wave, uv.y));
                    float sparkle = smoothstep(0.72, 0.98, sin((uv.x * 18.0 + uv.y * 10.0) + TIME * 3.1) * 0.5 + 0.5) * 0.16;
                    COLOR = vec4(c.rgb * tint.rgb + sparkle, c.a * tint.a);
                }
                """,
        };
        return _waterShader;
    }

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
        DecalLayer.AddChild(_targetRingNode);
        DecalLayer.AddChild(_navPathNode);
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
        _swayingTrees.Clear();
        _particles.Clear();
        _ripples.Clear();
        _waterShaders.Clear();
        Bridges.Clear();

        _navPathNode = new NavPathDrawNode { Visible = false };
        _targetRingNode = new TargetRingNode { Visible = false };
        DecalLayer.AddChild(_targetRingNode);
        DecalLayer.AddChild(_navPathNode);

        CurrentMapId = mapId;
        var cat = GameDataCatalog.Shared;
        var mapData = LoadIsoMapData(mapId);
        CurrentMapData = mapData;
        NavGrid = new IsoNavGrid(mapData);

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

    private void SpawnMacroPatches(string mapId)
    {
        (double X, double Z, double Rx, double Ry, string Hex, float Alpha)[] patches = mapId switch
        {
            "taoxi_road" =>
            [
                (96, 120, 120, 72, "#f7cfd6", 0.08f),
                (-68, 126, 96, 58, "#f7e3a8", 0.07f),
                (24, -148, 120, 68, "#3b6e49", 0.08f),
                (-172, -18, 86, 54, "#62a898", 0.07f),
                (176, -42, 82, 52, "#6f9e52", 0.07f),
            ],
            "starter_village" =>
            [
                (-235, -235, 130, 82, "#d8a862", 0.08f),
                (120, -220, 140, 84, "#e8b862", 0.085f),
                (268, -228, 92, 68, "#8ea0ab", 0.08f),
                (180, 210, 128, 76, "#3b6e49", 0.075f),
                (-190, 200, 135, 80, "#f7cfd6", 0.075f),
                (-20, 120, 110, 62, "#ffe49e", 0.06f),
                (35, -135, 110, 60, "#f2df9b", 0.055f),
            ],
            _ => [],
        };
        foreach (var (mx, mz, rx, ry, hex, alpha) in patches)
        {
            var pts = BuildEllipsePoly(mx, mz, rx, ry, 24);
            GroundLayer.AddChild(new Polygon2D { Polygon = pts, Color = new Color(Color.FromHtml(hex), alpha) });
        }
    }

    private void RenderStarterVillagePlaza(IsoDecalSpec d, Texture2D? stoneTex, List<Node2D> plazaOverlays)
    {
        bool isCenterPlaza = Math.Abs(d.X) < 1 && Math.Abs(d.Z) < 1;
        if (isCenterPlaza)
        {
            double hw = d.W * 0.5, hd = d.D * 0.5;
            Vector2[] sqPts =
            [
                ToIso(d.X - hw, d.Z - hd),
                ToIso(d.X + hw, d.Z - hd),
                ToIso(d.X + hw, d.Z + hd),
                ToIso(d.X - hw, d.Z + hd),
            ];
            var poly = MakeTexturedPoly(sqPts, stoneTex, Color.FromHtml(d.ColorHex), 0.42f, 0.74f, (float)(d.Alpha ?? 0.96));
            plazaOverlays.Add(poly);

            double inHw = Math.Max(2, hw - 3.5), inHd = Math.Max(2, hd - 3.5);
            Vector2[] innerPts =
            [
                ToIso(d.X - inHw, d.Z - inHd),
                ToIso(d.X + inHw, d.Z - inHd),
                ToIso(d.X + inHw, d.Z + inHd),
                ToIso(d.X - inHw, d.Z + inHd),
            ];
            plazaOverlays.Add(new Line2D { Points = [.. sqPts, sqPts[0]], Width = 7f, DefaultColor = new Color(Color.FromHtml("#7a7060"), 0.68f) });
            plazaOverlays.Add(new Line2D { Points = [.. sqPts, sqPts[0]], Width = 3f, DefaultColor = new Color(Color.FromHtml("#d5cab6"), 0.9f) });
            plazaOverlays.Add(new Line2D { Points = [.. innerPts, innerPts[0]], Width = 2.5f, DefaultColor = new Color(Color.FromHtml("#9c8e78"), 0.58f) });

            if (IsoAssetRegistry.Shared.Landmarks.TryGetValue("sv_plaza_medallion", out var cMed))
            {
                var medTex = IsoAssetRegistry.Shared.GetTexture(cMed.ImagePath);
                if (medTex is not null)
                {
                    float targetPxW = (float)(Math.Min(d.W, d.D) * 0.66 * IsoProjection.HalfW * Math.Sqrt(2.0));
                    float scaleX = targetPxW / Math.Max(1f, cMed.Width);
                    float aspect = cMed.Height / Math.Max(1f, (float)cMed.Width);
                    float scaleY = scaleX * ((float)(IsoProjection.HalfH / IsoProjection.HalfW) / Math.Max(0.01f, aspect));
                    plazaOverlays.Add(new Sprite2D
                    {
                        Texture = medTex,
                        Position = ToIso(d.X, d.Z),
                        Centered = false,
                        Offset = new Vector2(-cMed.AnchorX * medTex.GetWidth(), -cMed.AnchorY * medTex.GetHeight()),
                        Scale = new Vector2(scaleX, scaleY),
                        Modulate = new Color(1, 1, 1, 0.96f),
                    });
                }
            }
            return;
        }

        double radius = Math.Min(d.W, d.D) * 0.5;
        var circlePts = BuildEllipsePoly(d.X, d.Z, radius, radius, 48);
        plazaOverlays.Add(MakeTexturedPoly(circlePts, stoneTex, Color.FromHtml(d.ColorHex), 0.42f, 0.74f, (float)(d.Alpha ?? 0.96)));
        var outerPts = BuildEllipsePoly(d.X, d.Z, radius + 0.5, radius + 0.5, 48);
        plazaOverlays.Add(new Line2D { Points = [.. outerPts, outerPts[0]], Width = 8f, DefaultColor = new Color(Color.FromHtml("#7a7060"), 0.68f) });
        plazaOverlays.Add(new Line2D { Points = [.. circlePts, circlePts[0]], Width = 3.5f, DefaultColor = new Color(Color.FromHtml("#d5cab6"), 0.9f) });

        if (IsoAssetRegistry.Shared.Landmarks.TryGetValue("sv_plaza_medallion", out var med))
        {
            var medTex = IsoAssetRegistry.Shared.GetTexture(med.ImagePath);
            if (medTex is not null)
            {
                float targetPxW = (float)(Math.Min(d.W, d.D) * 0.86 * IsoProjection.HalfW * Math.Sqrt(2.0));
                float scaleX = targetPxW / Math.Max(1f, med.Width);
                float aspect = med.Height / Math.Max(1f, (float)med.Width);
                float scaleY = scaleX * ((float)(IsoProjection.HalfH / IsoProjection.HalfW) / Math.Max(0.01f, aspect));
                var medSp = new Sprite2D
                {
                    Texture = medTex,
                    Position = ToIso(d.X, d.Z),
                    Centered = false,
                    Offset = new Vector2(-med.AnchorX * medTex.GetWidth(), -med.AnchorY * medTex.GetHeight()),
                    Scale = new Vector2(scaleX, scaleY),
                    Modulate = new Color(1, 1, 1, 0.96f),
                };
                plazaOverlays.Add(medSp);
            }
        }
    }

    private void RenderStarterVillageRoad(IsoDecalSpec d, Texture2D? avenueTex, List<Node2D> roadCurbs)
    {
        double wallR = 174.0;
        bool isVertical = d.D > d.W;
        Vector2[] pts = isVertical
            ? [ToIso(d.X - d.W * 0.5, -wallR), ToIso(d.X + d.W * 0.5, -wallR), ToIso(d.X + d.W * 0.5, wallR), ToIso(d.X - d.W * 0.5, wallR)]
            : [ToIso(-wallR, d.Z - d.D * 0.5), ToIso(wallR, d.Z - d.D * 0.5), ToIso(wallR, d.Z + d.D * 0.5), ToIso(-wallR, d.Z + d.D * 0.5)];
        AddTexturedPoly(GroundLayer, pts, avenueTex, Color.FromHtml(d.ColorHex), 0.42f, 0.74f, (float)(d.Alpha ?? 0.96));

        var (e0a, e0b, e1a, e1b) = isVertical
            ? (ToIso(d.X - d.W * 0.5, -wallR), ToIso(d.X - d.W * 0.5, wallR), ToIso(d.X + d.W * 0.5, -wallR), ToIso(d.X + d.W * 0.5, wallR))
            : (ToIso(-wallR, d.Z - d.D * 0.5), ToIso(wallR, d.Z - d.D * 0.5), ToIso(-wallR, d.Z + d.D * 0.5), ToIso(wallR, d.Z + d.D * 0.5));
        foreach (var (a, b) in new[] { (e0a, e0b), (e1a, e1b) })
        {
            roadCurbs.Add(new Line2D { Points = [a, b], Width = 5f, DefaultColor = new Color(Color.FromHtml("#5c6d7a"), 0.78f) });
            roadCurbs.Add(new Line2D { Points = [a, b], Width = 2f, DefaultColor = new Color(Color.FromHtml("#cad5de"), 0.65f) });
        }
    }

    private void SpawnProp(IsoPropSpec prop)
    {
        var scr = ToIso(prop.X, prop.Z);
        var container = new Node2D { Name = prop.Id, Position = scr };
        var reg = IsoAssetRegistry.Shared;

        ManifestAssetEntry? entry = null;
        if (!string.IsNullOrEmpty(prop.AssetKey))
        {
            if (reg.Buildings.TryGetValue(prop.AssetKey, out var b)) entry = b;
            else if (reg.Landmarks.TryGetValue(prop.AssetKey, out var l)) entry = l;
            else if (reg.Props.TryGetValue(prop.AssetKey, out var p)) entry = p;
        }
        if (entry is null && reg.Props.TryGetValue(prop.Kind, out var pk)) entry = pk;

        if (prop.Kind == "bridge")
        {
            Bridges.Add((prop.X, prop.Z, prop.W, prop.D));
            if (entry is not null && reg.GetTexture(entry.ImagePath) is { } bTex)
            {
                float pxW = (float)(entry.WorldUnitsWidth * IsoProjection.HalfW * Math.Sqrt(2.0));
                float sc = pxW / Math.Max(1f, entry.Width);
                container.AddChild(new Sprite2D
                {
                    Texture = bTex,
                    Centered = false,
                    Offset = new Vector2(-entry.AnchorX * bTex.GetWidth(), -entry.AnchorY * bTex.GetHeight()),
                    Scale = new Vector2(prop.FlipX == true ? -sc : sc, sc),
                    TextureFilter = entry.PixelArt ? TextureFilterEnum.Nearest : TextureFilterEnum.Linear,
                });
            }
            DecalLayer.AddChild(container);
            return;
        }

        if (prop.Kind == "waypoint")
        {
            if (entry is not null && reg.GetTexture(entry.ImagePath) is { } wpTex)
            {
                float pxW = (float)(entry.WorldUnitsWidth * IsoProjection.HalfW * Math.Sqrt(2.0));
                float sc = pxW / Math.Max(1f, entry.Width);
                container.AddChild(new Sprite2D
                {
                    Texture = wpTex,
                    Centered = false,
                    Offset = new Vector2(-entry.AnchorX * wpTex.GetWidth(), -entry.AnchorY * wpTex.GetHeight()),
                    Scale = Vector2.One * sc,
                });
            }
            else
            {
                container.AddChild(new Polygon2D { Polygon = BuildEllipseLocal(88, 44, 24), Color = new Color(Color.FromHtml("#9aa4ac"), 0.88f) });
            }
            var ring = new Line2D
            {
                Points = [.. BuildEllipseLocal(96, 48, 32), BuildEllipseLocal(96, 48, 32)[0]],
                Width = 2.5f,
                DefaultColor = new Color(Color.FromHtml("#bae6fd"), 0.65f),
            };
            container.AddChild(ring);
            if (!string.IsNullOrEmpty(prop.Label))
            {
                var lbl = new Label
                {
                    Text = $"✦ {prop.Label}",
                    Position = new Vector2(-70, -100),
                    CustomMinimumSize = new Vector2(140, 20),
                    HorizontalAlignment = HorizontalAlignment.Center,
                };
                lbl.AddThemeFontSizeOverride("font_size", 13);
                lbl.AddThemeColorOverride("font_color", Color.FromHtml("#bae6fd"));
                lbl.AddThemeColorOverride("font_outline_color", Color.FromHtml("#0f172a"));
                lbl.AddThemeConstantOverride("outline_size", 3);
                container.AddChild(lbl);
            }
            DecalLayer.AddChild(container);
            return;
        }

        if (entry is not null)
        {
            var tex = reg.GetTexture(entry.ImagePath);
            if (tex is not null)
            {
                float propScaleMul = (float)(prop.Scale ?? 1.0);
                float pxPerM = (float)(IsoProjection.HalfW * Math.Sqrt(2.0));
                float targetW = entry.WorldUnitsWidth * pxPerM * propScaleMul;
                float scale = targetW / Math.Max(1f, entry.Width);

                bool isGroundOverlay = prop.Kind == "terrain_landmark" &&
                    prop.AssetKey is "sv_wetland_pond" or "sv_low_hill" or "sv_terrace_slope";

                if (prop.Kind is "gate" or "moon_gate")
                {
                    SpawnThreeWaySlicedGate(prop, entry, tex, scr, scale, propScaleMul);
                    return;
                }

                // Grounding contact shadow ellipse
                if (!isGroundOverlay && prop.Kind != "waterwheel" && (prop.Kind == "building" || prop.Kind == "terrain_landmark" || entry.WorldUnitsWidth >= 2.2f))
                {
                    float rx = prop.Kind == "building" ? (float)(prop.W * 13) : prop.Kind == "terrain_landmark" ? (float)(prop.W * 12.5) : entry.WorldUnitsWidth * 9.5f;
                    float ry = prop.Kind == "building" ? (float)(prop.D * 7.5) : prop.Kind == "terrain_landmark" ? (float)(prop.D * 6.8) : entry.WorldUnitsWidth * 4.6f;
                    container.AddChild(new Polygon2D
                    {
                        Polygon = BuildEllipseLocal(Math.Max(10f, rx), Math.Max(6f, ry), 20),
                        Color = new Color(0.09f, 0.13f, 0.10f, 0.16f),
                        Position = prop.Kind == "building" ? new Vector2(0, 6) : new Vector2(10, 5),
                    });
                }

                var sp = new Sprite2D
                {
                    Texture = tex,
                    Centered = false,
                    Offset = new Vector2(-entry.AnchorX * tex.GetWidth(), -entry.AnchorY * tex.GetHeight()),
                    Scale = new Vector2(prop.FlipX == true ? -scale : scale, scale),
                    TextureFilter = entry.PixelArt ? TextureFilterEnum.Nearest : TextureFilterEnum.Linear,
                };
                container.AddChild(sp);

                if (isGroundOverlay)
                {
                    DecalLayer.AddChild(container);
                    return;
                }

                bool isLarge = prop.Kind == "building" || prop.Kind.Contains("tree") || prop.Kind is "bamboo";
                if (isLarge && targetW > 75f)
                {
                    _occludables.Add((container, scr.X, scr.Y, entry.Height * entry.AnchorY * scale * 0.92f, entry.Width * scale * 0.44f));
                }
                if (entry.Sway || prop.Kind.Contains("tree") || prop.Kind is "bamboo" or "reed")
                {
                    _swayingTrees.Add((sp, (float)(prop.X * 0.13 + prop.Z * 0.17)));
                }
                if (prop.Kind == "lantern")
                {
                    container.AddChild(new Polygon2D
                    {
                        Polygon = BuildCircle(34),
                        Color = new Color(Color.FromHtml("#ffd27a"), 0.13f),
                        Position = new Vector2(0, -56),
                        ZIndex = -1,
                    });
                }
                // Only draw floating plaque label if building does NOT already have a baked plaque!
                if (!string.IsNullOrEmpty(prop.Label) && prop.Kind == "building" && !entry.HasBakedPlaque)
                {
                    var lbl = new Label
                    {
                        Text = prop.Label,
                        Position = new Vector2(-70, -entry.Height * entry.AnchorY * scale - 20),
                        CustomMinimumSize = new Vector2(140, 22),
                        HorizontalAlignment = HorizontalAlignment.Center,
                    };
                    lbl.AddThemeFontSizeOverride("font_size", 14);
                    lbl.AddThemeColorOverride("font_color", Color.FromHtml("#fff3d1"));
                    lbl.AddThemeColorOverride("font_outline_color", Color.FromHtml("#261a0e"));
                    lbl.AddThemeConstantOverride("outline_size", 4);
                    container.AddChild(lbl);
                }
            }
        }
        else if (prop.Kind is "lantern" or "red_lantern")
        {
            container.AddChild(new Polygon2D
            {
                Polygon = BuildCircle(14),
                Color = new Color(Color.FromHtml(prop.LightHex ?? "#ffba5a"), 0.28f),
                Position = new Vector2(0, -18),
            });
        }

        WorldSortableLayer.AddChild(container);
    }

    private void SpawnThreeWaySlicedGate(IsoPropSpec prop, ManifestAssetEntry entry, Texture2D tex, Vector2 scr, float scale, float propScaleMul)
    {
        int w = tex.GetWidth();
        int h = tex.GetHeight();
        int x1 = (int)Math.Round(w * 0.33);
        int x2 = (int)Math.Round(w * 0.67);
        bool isMoonGate = prop.Kind == "moon_gate";
        bool isNS = isMoonGate || prop.AssetKey is "sv_town_gate_n" or "sv_town_gate_s" or "tx_bandit_gate";
        double wingOffset = isMoonGate ? 4.0 : 5.0 * propScaleMul;

        (int X0, int Sw, float ZSy)[] slices = isNS
            ? [
                (0, x1, ToIso(prop.X - wingOffset, prop.Z + (isMoonGate ? 0.2 : 0.5)).Y),
                (x1, x2 - x1, ToIso(prop.X, prop.Z + 0.2).Y),
                (x2, w - x2, ToIso(prop.X + wingOffset, prop.Z + 0.2).Y),
              ]
            : [
                (0, x1, ToIso(prop.X + 0.5, prop.Z + wingOffset).Y),
                (x1, x2 - x1, ToIso(prop.X + 0.2, prop.Z).Y),
                (x2, w - x2, ToIso(prop.X + 0.2, prop.Z - wingOffset).Y),
              ];

        float baseOriginX = -entry.Width * entry.AnchorX * scale;
        float baseOriginY = -entry.Height * entry.AnchorY * scale;
        float occHalfW = entry.Width * scale * 0.42f;
        float occH = entry.Height * entry.AnchorY * scale * 0.92f;

        if (!isMoonGate)
        {
            var shNode = new Node2D { Position = new Vector2(scr.X, scr.Y - 240) };
            shNode.AddChild(new Polygon2D
            {
                Polygon = BuildEllipseLocal((float)(prop.W * 13), (float)(prop.D * 7.5), 20),
                Color = new Color(0.09f, 0.13f, 0.10f, 0.16f),
                Position = new Vector2(0, 246),
            });
            DecalLayer.AddChild(shNode);
        }

        foreach (var (x0, sw, zSy) in slices)
        {
            // Place each slice root at zSy so Godot's YSortEnabled sorts wings independently against players!
            var seg = new Node2D { Name = $"{prop.Id}_s{x0}", Position = new Vector2(scr.X, zSy) };
            var atlas = new AtlasTexture { Atlas = tex, Region = new Rect2(x0, 0, sw, h) };
            var sp = new Sprite2D
            {
                Texture = atlas,
                Centered = false,
                Position = new Vector2(baseOriginX + x0 * scale, baseOriginY + (scr.Y - zSy)),
                Scale = Vector2.One * scale,
                TextureFilter = entry.PixelArt ? TextureFilterEnum.Nearest : TextureFilterEnum.Linear,
            };
            seg.AddChild(sp);
            WorldSortableLayer.AddChild(seg);
            if (!isMoonGate)
                _occludables.Add((seg, scr.X, scr.Y, occH, occHalfW));
        }
    }

    private void BuildStarterVillageWall()
    {
        const double H = 174.0;
        const double E = 99.0;
        const double G = 8.4;
        int straightSegs = Math.Max(8, (int)Math.Round((E - G) / 7.0));
        int horizSegs = Math.Max(4, (int)Math.Round(((H - E) * 2 * IsoProjection.HalfW) / 252.0));
        int vertSegs = Math.Max(2, (int)Math.Round(((H - E) * 2 * IsoProjection.HalfH) / 252.0));

        (double X0, double Z0, double X1, double Z1, string Kind, int Segs)[] wallRuns =
        [
            // 北/南直墙 (斜率 +0.5)
            (-E, -H, -G, -H, "nw", straightSegs),
            (G, -H, E, -H, "nw", straightSegs),
            (-E, H, -G, H, "nw", straightSegs),
            (G, H, E, H, "nw", straightSegs),
            // 西/东直墙 (斜率 -0.5)
            (-H, -E, -H, -G, "ne", straightSegs),
            (-H, G, -H, E, "ne", straightSegs),
            (H, -E, H, -G, "ne", straightSegs),
            (H, G, H, E, "ne", straightSegs),
            // 西北/东南 45° 斜切 (水平)
            (-H, -E, -E, -H, "h", horizSegs),
            (E, H, H, E, "h", horizSegs),
            // 东北/西南 45° 斜切 (竖直)
            (E, -H, H, -E, "v", vertSegs),
            (-H, E, -E, H, "v", vertSegs),
        ];

        var reg = IsoAssetRegistry.Shared;
        var wallNe = reg.Landmarks.GetValueOrDefault("sv_wall_seg_ne");
        var wallNw = reg.Landmarks.GetValueOrDefault("sv_wall_seg_nw");
        var wallVert = reg.Landmarks.GetValueOrDefault("sv_wall_seg_v");
        var wallHoriz = reg.Landmarks.GetValueOrDefault("sv_wall_seg_h");

        if (wallNe is not null && wallNw is not null && wallVert is not null && wallHoriz is not null)
        {
            var texNe = reg.GetTexture(wallNe.ImagePath);
            var texNw = reg.GetTexture(wallNw.ImagePath);
            var texV = reg.GetTexture(wallVert.ImagePath);
            var texH = reg.GetTexture(wallHoriz.ImagePath);
            if (texNe is not null && texNw is not null && texV is not null && texH is not null)
            {
                foreach (var (x0, z0, x1, z1, kind, segs) in wallRuns)
                {
                    for (int i = 0; i < segs; i++)
                    {
                        double t0 = i / (double)segs;
                        double t1 = (i + 1) / (double)segs;
                        double tMid = (t0 + t1) * 0.5;
                        var p0 = ToIso(x0 + (x1 - x0) * t0, z0 + (z1 - z0) * t0);
                        var p1 = ToIso(x0 + (x1 - x0) * t1, z0 + (z1 - z0) * t1);
                        var pMid = ToIso(x0 + (x1 - x0) * tMid, z0 + (z1 - z0) * tMid);
                        float dx = Math.Abs(p1.X - p0.X);
                        float dy = Math.Abs(p1.Y - p0.Y);

                        var seg = new Node2D { Position = pMid };
                        if (kind == "h")
                        {
                            seg.AddChild(new Polygon2D { Polygon = BuildEllipseLocal(Math.Max(24f, dx * 0.54f), 16f, 16), Position = new Vector2(6, 8), Color = new Color(0.13f, 0.19f, 0.15f, 0.16f) });
                            seg.AddChild(new Sprite2D
                            {
                                Texture = texH,
                                Centered = false,
                                Offset = new Vector2(-0.5f * texH.GetWidth(), -0.9f * texH.GetHeight()),
                                Scale = new Vector2(dx / Math.Max(1f, wallHoriz.Width * 0.88f), 0.54f),
                            });
                        }
                        else if (kind == "v")
                        {
                            seg.AddChild(new Polygon2D { Polygon = BuildEllipseLocal(28f, Math.Max(30f, dy * 0.54f), 16), Position = new Vector2(8, 8), Color = new Color(0.13f, 0.19f, 0.15f, 0.16f) });
                            seg.AddChild(new Sprite2D
                            {
                                Texture = texV,
                                Centered = false,
                                Offset = new Vector2(-0.5f * texV.GetWidth(), -0.62f * texV.GetHeight()),
                                Scale = new Vector2(0.68f, dy / Math.Max(1f, wallVert.Height * 0.72f)),
                            });
                        }
                        else
                        {
                            var asset = kind == "nw" ? wallNw : wallNe;
                            var tex = kind == "nw" ? texNw : texNe;
                            seg.AddChild(new Polygon2D { Polygon = BuildEllipseLocal(Math.Max(24f, dx * 0.54f), 18f, 16), Position = new Vector2(8, 8), Color = new Color(0.13f, 0.19f, 0.15f, 0.16f) });
                            seg.AddChild(new Sprite2D
                            {
                                Texture = tex,
                                Centered = false,
                                Offset = new Vector2(-0.5f * tex.GetWidth(), -0.76f * tex.GetHeight()),
                                Scale = new Vector2(dx / Math.Max(1f, asset.Width * 0.80f), dy / Math.Max(1f, asset.Height * 0.40f)),
                            });
                        }
                        WorldSortableLayer.AddChild(seg);
                    }
                }
                return;
            }
        }

        // Procedural fallback if textures missing
        var wallColor = Color.FromHtml("#6a7378");
        var topColor = Color.FromHtml("#98a1a5");
        foreach (var (x0, z0, x1, z1, _, _) in wallRuns)
        {
            var p1 = ToIso(x0, z0);
            var p2 = ToIso(x1, z1);
            var node = new Node2D { Position = (p1 + p2) * 0.5f };
            var rel1 = p1 - node.Position;
            var rel2 = p2 - node.Position;
            node.AddChild(new Polygon2D { Polygon = [rel1, rel2, rel2 + new Vector2(0, -48), rel1 + new Vector2(0, -48)], Color = wallColor });
            node.AddChild(new Line2D { Points = [rel1 + new Vector2(0, -48), rel2 + new Vector2(0, -48)], Width = 6f, DefaultColor = topColor });
            WorldSortableLayer.AddChild(node);
        }
    }

    private void BuildTaoxiStrongholdWalls()
    {
        var reg = IsoAssetRegistry.Shared;
        var palNw = reg.Landmarks.GetValueOrDefault("tx_palisade_nw");
        var palNe = reg.Landmarks.GetValueOrDefault("tx_palisade_ne");
        var texNw = palNw is not null ? reg.GetTexture(palNw.ImagePath) : null;
        var texNe = palNe is not null ? reg.GetTexture(palNe.ImagePath) : null;

        foreach (var sh in GameDataCatalog.Shared.TaoxiStrongholds)
        {
            double minX = sh.Cx - sh.Half, maxX = sh.Cx + sh.Half;
            double minZ = sh.Cz - sh.Half, maxZ = sh.Cz + sh.Half;
            (double X0, double Z0, double X1, double Z1, string Kind, int Segs)[] runs =
            [
                (minX, minZ, maxX, minZ, "nw", 8),
                (minX, minZ, minX, maxZ, "ne", 8),
                (maxX, minZ, maxX, maxZ, "ne", 8),
                (minX, maxZ, sh.Cx - sh.GateGapHalf, maxZ, "nw", 3),
                (sh.Cx + sh.GateGapHalf, maxZ, maxX, maxZ, "nw", 3),
            ];
            foreach (var (x0, z0, x1, z1, kind, segs) in runs)
            {
                if (texNw is not null && texNe is not null && palNw is not null && palNe is not null)
                {
                    var tex = kind == "nw" ? texNw : texNe;
                    var asset = kind == "nw" ? palNw : palNe;
                    for (int i = 0; i < segs; i++)
                    {
                        double t0 = i / (double)segs;
                        double t1 = (i + 1) / (double)segs;
                        double tMid = (t0 + t1) * 0.5;
                        var p0 = ToIso(x0 + (x1 - x0) * t0, z0 + (z1 - z0) * t0);
                        var p1 = ToIso(x0 + (x1 - x0) * t1, z0 + (z1 - z0) * t1);
                        var pMid = ToIso(x0 + (x1 - x0) * tMid, z0 + (z1 - z0) * tMid);
                        float dx = Math.Abs(p1.X - p0.X);
                        float dy = Math.Abs(p1.Y - p0.Y);
                        var seg = new Node2D { Position = pMid };
                        seg.AddChild(new Polygon2D { Polygon = BuildEllipseLocal(Math.Max(22f, dx * 0.52f), 14f, 16), Position = new Vector2(6, 7), Color = new Color(0.16f, 0.13f, 0.08f, 0.16f) });
                        seg.AddChild(new Sprite2D
                        {
                            Texture = tex,
                            Centered = false,
                            Offset = new Vector2(-0.5f * tex.GetWidth(), -0.74f * tex.GetHeight()),
                            Scale = new Vector2(dx / Math.Max(1f, asset.Width * 0.94f), dy / Math.Max(1f, asset.Height * 0.48f)),
                        });
                        WorldSortableLayer.AddChild(seg);
                    }
                }
                else
                {
                    var p1 = ToIso(x0, z0);
                    var p2 = ToIso(x1, z1);
                    var node = new Node2D { Position = (p1 + p2) * 0.5f };
                    node.AddChild(new Line2D { Points = [p1 - node.Position, p2 - node.Position], Width = 8f, DefaultColor = Color.FromHtml("#7a5130") });
                    WorldSortableLayer.AddChild(node);
                }
            }
        }
    }

    private void RenderCreekDecal(IsoDecalSpec d, Texture2D? waterTex, string mapId, bool isForgeMap, bool isSnowMap)
    {
        Vector2[] BuildPoly(double extraHw)
        {
            if (d.Points is { Count: >= 2 })
            {
                var left = new List<Vector2>();
                var right = new List<Vector2>();
                double hw = Math.Max(2.5, d.W * 0.5 + extraHw);
                for (int i = 0; i < d.Points.Count; i++)
                {
                    var p = d.Points[i];
                    var next = d.Points[Math.Min(d.Points.Count - 1, i + 1)];
                    var prev = d.Points[Math.Max(0, i - 1)];
                    double tx = next.X - prev.X, tz = next.Z - prev.Z;
                    double len = Math.Max(0.01, Math.Sqrt(tx * tx + tz * tz));
                    double nx = -tz / len, nz = tx / len;
                    left.Add(ToIso(p.X - nx * hw, p.Z - nz * hw));
                    right.Add(ToIso(p.X + nx * hw, p.Z + nz * hw));
                }
                right.Reverse();
                return [.. left, .. right];
            }
            if (mapId == "starter_village")
            {
                var left = new List<Vector2>();
                var right = new List<Vector2>();
                for (double z = d.Z - d.D * 0.5; z <= d.Z + d.D * 0.5; z += 5)
                {
                    var e = MapCollision.GetStarterVillageCreekEdges(z);
                    left.Add(ToIso(e.LeftX - extraHw, z));
                    right.Add(ToIso(e.RightX + extraHw, z));
                }
                right.Reverse();
                return [.. left, .. right];
            }
            return
            [
                ToIso(d.X - d.W * 0.5 - extraHw, d.Z - d.D * 0.5),
                ToIso(d.X + d.W * 0.5 + extraHw, d.Z - d.D * 0.5),
                ToIso(d.X + d.W * 0.5 + extraHw, d.Z + d.D * 0.5),
                ToIso(d.X - d.W * 0.5 - extraHw, d.Z + d.D * 0.5),
            ];
        }

        // 4-band painterly banks
        (double Extra, string Hex, float A)[] bands = isForgeMap && d.ColorHex.Contains("e0", StringComparison.OrdinalIgnoreCase)
            ? [(4.0, "#6b3f2b", 0.42f), (2.2, "#8f4d28", 0.62f), (1.0, "#c9732a", 0.88f), (0.25, "#ffb347", 0.94f)]
            : isSnowMap
                ? [(4.0, "#8baec4", 0.34f), (2.2, "#b6d3e6", 0.56f), (1.0, "#d9edf7", 0.88f), (0.25, "#88cde8", 0.94f)]
                : [(4.2, "#6f9458", 0.34f), (2.5, "#9ab072", 0.46f), (1.4, "#cab88c", 0.84f), (0.25, "#7fd2da", 0.94f)];
        foreach (var (extra, hex, a) in bands)
        {
            GroundLayer.AddChild(new Polygon2D { Polygon = BuildPoly(extra), Color = new Color(Color.FromHtml(hex), a) });
        }
        AddTexturedPoly(GroundLayer, BuildPoly(0), waterTex, isForgeMap ? Color.FromHtml("#ffb347") : Color.FromHtml("#7fd2da"), 0.65f, 1.0f, 0.95f, isWater: true);
    }

    private void AddWorldRectDecal(Node2D parent, double cx, double cz, double w, double d, Texture2D? tex, Color color, float tileScale, float scaleYFactor, float alpha, bool border)
    {
        double hw = w * 0.5, hd = d * 0.5;
        Vector2[] pts =
        [
            ToIso(cx - hw, cz - hd),
            ToIso(cx + hw, cz - hd),
            ToIso(cx + hw, cz + hd),
            ToIso(cx - hw, cz + hd),
        ];
        AddTexturedPoly(parent, pts, tex, color, tileScale, scaleYFactor, alpha);
        if (border)
        {
            parent.AddChild(new Line2D
            {
                Points = [.. pts, pts[0]],
                Width = 2.5f,
                DefaultColor = new Color(WuxiaTheme.Bamboo, 0.35f),
            });
        }
    }

    private Polygon2D MakeTexturedPoly(Vector2[] pts, Texture2D? tex, Color color, float tileScale, float scaleYFactor, float alpha, bool isWater = false)
    {
        var poly = new Polygon2D
        {
            Polygon = pts,
            Color = tex is not null && !isWater ? new Color(1, 1, 1, alpha) : new Color(color, alpha),
        };
        if (tex is not null)
        {
            poly.Texture = tex;
            poly.TextureRepeat = TextureRepeatEnum.Enabled;
            poly.TextureScale = new Vector2(1f / Math.Max(0.1f, tileScale), 1f / Math.Max(0.1f, tileScale * scaleYFactor));
        }
        if (isWater)
        {
            var mat = new ShaderMaterial { Shader = GetWaterShader() };
            mat.SetShaderParameter("tint", new Color(color, alpha));
            poly.Material = mat;
            _waterShaders.Add(mat);
        }
        return poly;
    }

    private void AddTexturedPoly(Node2D parent, Vector2[] pts, Texture2D? tex, Color color, float tileScale, float scaleYFactor, float alpha, bool isWater = false)
        => parent.AddChild(MakeTexturedPoly(pts, tex, color, tileScale, scaleYFactor, alpha, isWater));

    private void SpawnAmbientParticles(string mapId, string paradigm)
    {
        var rng = new Random(mapId.GetHashCode(StringComparison.Ordinal));
        string kind = paradigm == "C" || mapId.Contains("snow") ? "snow"
            : mapId == "redmaple_valley" ? "leaf"
            : mapId == "crimson_forge" ? "ember"
            : "petal";
        int count = mapId == "starter_village" ? 36 : 24;
        for (int i = 0; i < count; i++)
        {
            double wx = (rng.NextDouble() * 2 - 1) * 180;
            double wz = (rng.NextDouble() * 2 - 1) * 180;
            var sc = ToIso(wx, wz);
            var col = kind switch
            {
                "snow" => new Color(1, 1, 1, 0.85f),
                "leaf" => Color.FromHtml(i % 2 == 0 ? "#de5b35" : "#f0c248"),
                "ember" => Color.FromHtml("#ffb347"),
                _ => Color.FromHtml(i % 2 == 0 ? "#f7a8be" : "#fde2e8"),
            };
            var p = new Polygon2D { Polygon = BuildCircle(kind == "snow" ? 2.6f : 3.6f), Color = col, Position = sc };
            AmbientLayer.AddChild(p);
            _particles.Add((p, sc.X, sc.Y - 120f, 18f + (float)rng.NextDouble() * 14f, kind == "ember" ? -28f : 26f + (float)rng.NextDouble() * 12f, (float)rng.NextDouble() * 6.28f, (float)rng.NextDouble() * 6f, 6f + (float)rng.NextDouble() * 3f, kind));
        }
    }

    public void SpawnClickRipple(double wx, double wz, Color? color = null)
    {
        var sc = ToIso(wx, wz);
        var ring = new Node2D { Position = sc };
        var pts = BuildEllipseLocal(18f, 9f, 24);
        ring.AddChild(new Line2D { Points = [.. pts, pts[0]], Width = 2.5f, DefaultColor = color ?? WuxiaTheme.GoldSoft });
        DecalLayer.AddChild(ring);
        _ripples.Add((ring, 0f, 0.45f));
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
        for (int i = 0; i < _swayingTrees.Count; i++)
        {
            var (node, phase) = _swayingTrees[i];
            node.Skew = MathF.Sin(nowSec * 1.3f + phase) * 0.022f;
        }

        float fadeLerp = Math.Min(1f, dt * 12f);
        for (int i = 0; i < _occludables.Count; i++)
        {
            var (node, sx, sy, hPx, hw) = _occludables[i];
            bool behind = playerIso.HasValue &&
                          playerIso.Value.Y < sy - 8f &&
                          playerIso.Value.Y > sy - hPx &&
                          Math.Abs(playerIso.Value.X - sx) < hw;
            float targetA = behind ? 0.45f : 1f;
            if (Math.Abs(node.Modulate.A - targetA) > 0.01f)
            {
                var m = node.Modulate;
                m.A += (targetA - m.A) * fadeLerp;
                node.Modulate = m;
            }
        }

        for (int i = 0; i < _particles.Count; i++)
        {
            var p = _particles[i];
            float life = p.Life + dt;
            if (life >= p.MaxLife) life -= p.MaxLife;
            float t = life / p.MaxLife;
            float sway = MathF.Sin(nowSec * 2f + p.Phase) * 20f;
            p.Node.Position = new Vector2(p.BaseX + p.Vx * life + sway, p.BaseY + p.Vy * life);
            var mod = p.Node.Modulate;
            mod.A = MathF.Sin(t * MathF.PI) * 0.85f;
            p.Node.Modulate = mod;
            _particles[i] = p with { Life = life };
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

    public static Vector2 ToIso(double x, double z)
    {
        var sp = IsoProjection.WorldToIsoScreen(x, z);
        return new Vector2((float)sp.Sx, (float)sp.Sy);
    }

    private static string ResolveBaseTileKey(string mapId) => mapId switch
    {
        "snow_summit" or "snowlisten_pass" or "paragon_realm" => "snow",
        "crimson_forge" => "barren_rock",
        "bamboo_mist" => "bamboo_moss",
        "redmaple_valley" => "autumn_leaf",
        "waterfall_plank" => "waterfall_stone",
        _ => "grass",
    };

    private static Vector2[] BuildEllipsePoly(double cx, double cz, double rx, double rz, int segs)
    {
        var pts = new Vector2[segs];
        for (int i = 0; i < segs; i++)
        {
            double a = i * Math.PI * 2 / segs;
            pts[i] = ToIso(cx + Math.Cos(a) * rx, cz + Math.Sin(a) * rz);
        }
        return pts;
    }

    private static Vector2[] BuildEllipseLocal(float rx, float ry, int segs)
    {
        var pts = new Vector2[segs];
        for (int i = 0; i < segs; i++)
        {
            float a = i * Mathf.Tau / segs;
            pts[i] = new Vector2(MathF.Cos(a) * rx, MathF.Sin(a) * ry);
        }
        return pts;
    }

    private static Vector2[] BuildCircle(float r) => BuildEllipseLocal(r, r, 10);

    private static void ClearLayer(Node2D layer)
    {
        foreach (var c in layer.GetChildren()) c.QueueFree();
    }
}
