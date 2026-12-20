using Godot;
using InkSnow.Client.Ui;
using InkSnow.Shared.Data;
using InkSnow.Shared.Math;

namespace InkSnow.Client.World;

/// <summary>
/// Godot 4.8 原生 2.5D 等距地图渲染器（全 11 图通用 + 青墨镇双材质铺装/东清溪 Shader 水纹/YSort 建筑城墙/屋檐半透明/A* 导航流线/波纹）。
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
                uniform vec4 tint : source_color = vec4(0.75, 0.94, 0.98, 0.92);
                void fragment() {
                    vec2 uv = UV + TIME * scroll_speed;
                    float wave = sin(uv.y * 28.0 + TIME * 2.4) * 0.008;
                    vec4 c = texture(TEXTURE, vec2(uv.x + wave, uv.y));
                    float sparkle = smoothstep(0.72, 0.98, sin((uv.x * 18.0 + uv.y * 10.0) + TIME * 3.1) * 0.5 + 0.5) * 0.18;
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

        _navPathNode = new NavPathDrawNode { Visible = false };
        _targetRingNode = new TargetRingNode { Visible = false };
        DecalLayer.AddChild(_targetRingNode);
        DecalLayer.AddChild(_navPathNode);

        CurrentMapId = mapId;
        var cat = GameDataCatalog.Shared;
        if (!cat.IsoMaps.TryGetValue(mapId, out var mapData))
            mapData = cat.IsoMaps[GameConstants.DefaultMapId];
        CurrentMapData = mapData;
        NavGrid = new IsoNavGrid(mapData);

        var ext = (float)mapData.HalfExtent;
        var corners = new[]
        {
            ToIso(-ext, -ext),
            ToIso(ext, -ext),
            ToIso(ext, ext),
            ToIso(-ext, ext),
        };

        // 1. Base terrain seamless tile
        var baseTileKey = ResolveBaseTileKey(mapId);
        var baseTex = IsoAssetRegistry.Shared.GetTileTexture(baseTileKey) ?? IsoAssetRegistry.Shared.GetTileTexture("grass");
        var groundPoly = new Polygon2D
        {
            Polygon = corners,
            Color = baseTex is not null ? Colors.White : Color.FromHtml(mapData.Theme.GroundHex),
        };
        if (baseTex is not null)
        {
            groundPoly.Texture = baseTex;
            groundPoly.TextureRepeat = TextureRepeatEnum.Enabled;
            float tileScale = IsoAssetRegistry.Shared.TileDefs.TryGetValue(baseTileKey, out var td) ? td.TileScale : 0.56f;
            groundPoly.TextureScale = new Vector2(1f / Math.Max(0.1f, tileScale), 1f / Math.Max(0.1f, tileScale));
        }
        GroundLayer.AddChild(groundPoly);

        // 2. Starter village octagonal interior warm stone + blue brick cross avenues
        var stoneTex = IsoAssetRegistry.Shared.GetTileTexture("stone");
        var blueBrickTex = IsoAssetRegistry.Shared.GetTileTexture("blue_brick") ?? stoneTex;
        var earthTex = IsoAssetRegistry.Shared.GetTileTexture("earth");
        var waterTex = IsoAssetRegistry.Shared.GetTileTexture("creek_water");

        if (mapId == "starter_village")
        {
            double wh = cat.StarterVillageWallHalf;
            double se = 99.0;
            Vector2[] octPts =
            [
                ToIso(-se, -wh), ToIso(se, -wh),
                ToIso(wh, -se), ToIso(wh, se),
                ToIso(se, wh), ToIso(-se, wh),
                ToIso(-wh, se), ToIso(-wh, -se),
            ];
            AddTexturedPoly(GroundLayer, octPts, stoneTex, new Color(0.95f, 0.91f, 0.84f, 0.96f), 0.42f);

            // Cross main blue brick avenues with slate curb
            AddWorldRectDecal(GroundLayer, 0, 0, 14, wh * 2 - 4, blueBrickTex, Color.FromHtml("#90a4ae"), 0.42f, true);
            AddWorldRectDecal(GroundLayer, 0, 0, wh * 2 - 4, 14, blueBrickTex, Color.FromHtml("#90a4ae"), 0.42f, true);
        }

        // 3. Decals from compiled map data (plazas, roads, rivers, ponds, biomes, hills)
        foreach (var d in mapData.Decals)
        {
            if (d.Kind == "creek")
            {
                RenderCreekDecal(d, waterTex, mapId);
            }
            else if (d.Kind == "pond")
            {
                var pts = BuildEllipsePoly(d.X, d.Z, d.W * 0.5, d.D * 0.5, 22);
                AddTexturedPoly(GroundLayer, pts, waterTex, Color.FromHtml("#6fc3d0"), 0.65f, isWater: true);
            }
            else if (d.Kind == "plaza" || d.Kind == "camp_pad")
            {
                AddWorldRectDecal(GroundLayer, d.X, d.Z, d.W, d.D, stoneTex, Color.FromHtml(d.ColorHex), 0.44f, true);
            }
            else if (d.Kind == "dirt_path" || d.Kind == "road")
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
                    AddWorldRectDecal(GroundLayer, d.X, d.Z, d.W, d.D, tex, Color.FromHtml(d.ColorHex), 0.5f, false);
                }
            }
            else if (d.Kind == "biome_autumn" || d.Kind == "biome_barren" || d.Kind == "bamboo_grove" || d.Kind == "wetland")
            {
                var key = d.Kind switch
                {
                    "biome_autumn" => "autumn_leaf",
                    "biome_barren" => "barren_rock",
                    "bamboo_grove" => "bamboo_moss",
                    _ => "grass",
                };
                var pts = BuildEllipsePoly(d.X, d.Z, d.W * 0.52, d.D * 0.52, 20);
                var tex = IsoAssetRegistry.Shared.GetTileTexture(key);
                AddTexturedPoly(GroundLayer, pts, tex, new Color(Color.FromHtml(d.ColorHex), (float)(d.Alpha ?? 0.55)), 0.52f);
            }
        }

        // Safe zone golden dashed aura ring
        if (cat.Maps.TryGetValue(mapId, out var mapCfg) && mapCfg.SafeZone.Radius > 0)
        {
            var ringPts = BuildEllipsePoly(mapCfg.SafeZone.X, mapCfg.SafeZone.Z, mapCfg.SafeZone.Radius, mapCfg.SafeZone.Radius, 48);
            var safeLine = new Line2D
            {
                Points = [.. ringPts, ringPts[0]],
                Width = 2.5f,
                DefaultColor = new Color(WuxiaTheme.GoldSoft, 0.36f),
            };
            GroundLayer.AddChild(safeLine);
        }

        // 4. Props (Buildings, landmarks, trees, gates, lanterns, waypoints)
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

        if (entry is not null)
        {
            var tex = reg.GetTexture(entry.ImagePath);
            if (tex is not null)
            {
                float targetW = entry.WorldUnitsWidth * (float)IsoProjection.HalfW * 1.414f * (float)(prop.Scale ?? 1.0);
                float scale = targetW / Math.Max(1f, tex.GetWidth());
                var sp = new Sprite2D
                {
                    Texture = tex,
                    Centered = false,
                    Offset = new Vector2(-entry.AnchorX * tex.GetWidth(), -entry.AnchorY * tex.GetHeight()),
                    Scale = new Vector2(prop.FlipX == true ? -scale : scale, scale),
                    TextureFilter = entry.PixelArt ? TextureFilterEnum.Nearest : TextureFilterEnum.Linear,
                };
                container.AddChild(sp);

                bool isLarge = prop.Kind is "building" or "gate" || targetW > 180f;
                if (isLarge)
                {
                    _occludables.Add((container, scr.X, scr.Y, tex.GetHeight() * scale, targetW * 0.42f));
                }
                if (entry.Sway || prop.Kind.Contains("tree") || prop.Kind is "bamboo" or "reed")
                {
                    _swayingTrees.Add((sp, (float)(prop.X * 0.13 + prop.Z * 0.17)));
                }
                if (!string.IsNullOrEmpty(prop.Label) && prop.Kind is "building" or "waypoint" or "gate")
                {
                    var lbl = new Label
                    {
                        Text = prop.Label,
                        Position = new Vector2(-60, -tex.GetHeight() * scale * 0.85f - 18),
                        CustomMinimumSize = new Vector2(120, 20),
                        HorizontalAlignment = HorizontalAlignment.Center,
                    };
                    lbl.AddThemeFontSizeOverride("font_size", 12);
                    lbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
                    lbl.AddThemeColorOverride("font_outline_color", Colors.Black);
                    lbl.AddThemeConstantOverride("outline_size", 3);
                    container.AddChild(lbl);
                }
            }
        }
        else if (prop.Kind is "lantern" or "red_lantern")
        {
            var glow = new Polygon2D
            {
                Polygon = BuildCircle(14),
                Color = new Color(Color.FromHtml(prop.LightHex ?? "#ffba5a"), 0.28f),
                Position = new Vector2(0, -18),
            };
            container.AddChild(glow);
        }

        WorldSortableLayer.AddChild(container);
    }

    private void BuildStarterVillageWall()
    {
        var cat = GameDataCatalog.Shared;
        double wh = cat.StarterVillageWallHalf;
        double se = 99.0;
        double gh = cat.StarterVillageWallGateHalf;
        var wallColor = Color.FromHtml("#6a7378");
        var topColor = Color.FromHtml("#98a1a5");

        (double X1, double Z1, double X2, double Z2)[] segs =
        [
            (-se, -wh, -gh, -wh), (gh, -wh, se, -wh),
            (-se, wh, -gh, wh), (gh, wh, se, wh),
            (-wh, -se, -wh, -gh), (-wh, gh, -wh, se),
            (wh, -se, wh, -gh), (wh, gh, wh, se),
            (se, -wh, wh, -se), (wh, se, se, wh),
            (-se, wh, -wh, se), (-wh, -se, -se, -wh),
        ];
        foreach (var (x1, z1, x2, z2) in segs)
        {
            var p1 = ToIso(x1, z1);
            var p2 = ToIso(x2, z2);
            var node = new Node2D { Position = (p1 + p2) * 0.5f };
            var rel1 = p1 - node.Position;
            var rel2 = p2 - node.Position;
            var poly = new Polygon2D
            {
                Polygon = [rel1, rel2, rel2 + new Vector2(0, -42), rel1 + new Vector2(0, -42)],
                Color = wallColor,
            };
            var cap = new Line2D
            {
                Points = [rel1 + new Vector2(0, -42), rel2 + new Vector2(0, -42)],
                Width = 5f,
                DefaultColor = topColor,
            };
            node.AddChild(poly);
            node.AddChild(cap);
            WorldSortableLayer.AddChild(node);
        }
    }

    private void BuildTaoxiStrongholdWalls()
    {
        foreach (var sh in GameDataCatalog.Shared.TaoxiStrongholds)
        {
            var wood = Color.FromHtml("#7a5130");
            var minX = sh.Cx - sh.Half; var maxX = sh.Cx + sh.Half;
            var minZ = sh.Cz - sh.Half; var maxZ = sh.Cz + sh.Half;
            (double X1, double Z1, double X2, double Z2)[] segs =
            [
                (minX, minZ, maxX, minZ), (minX, minZ, minX, maxZ), (maxX, minZ, maxX, maxZ),
                (minX, maxZ, sh.Cx - sh.GateGapHalf, maxZ), (sh.Cx + sh.GateGapHalf, maxZ, maxX, maxZ),
            ];
            foreach (var (x1, z1, x2, z2) in segs)
            {
                var p1 = ToIso(x1, z1);
                var p2 = ToIso(x2, z2);
                var node = new Node2D { Position = (p1 + p2) * 0.5f };
                var l = new Line2D
                {
                    Points = [p1 - node.Position, p2 - node.Position],
                    Width = 8f,
                    DefaultColor = wood,
                };
                node.AddChild(l);
                WorldSortableLayer.AddChild(node);
            }
        }
    }

    private void RenderCreekDecal(IsoDecalSpec d, Texture2D? waterTex, string mapId)
    {
        Vector2[] poly;
        if (d.Points is { Count: >= 2 })
        {
            var left = new List<Vector2>();
            var right = new List<Vector2>();
            double hw = Math.Max(3.5, d.W * 0.5);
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
            poly = [.. left, .. right];
        }
        else if (mapId == "starter_village")
        {
            var left = new List<Vector2>();
            var right = new List<Vector2>();
            for (double z = d.Z - d.D * 0.5; z <= d.Z + d.D * 0.5; z += 8)
            {
                var e = MapCollision.GetStarterVillageCreekEdges(z);
                left.Add(ToIso(e.LeftX, z));
                right.Add(ToIso(e.RightX, z));
            }
            right.Reverse();
            poly = [.. left, .. right];
        }
        else
        {
            poly =
            [
                ToIso(d.X - d.W * 0.5, d.Z - d.D * 0.5),
                ToIso(d.X + d.W * 0.5, d.Z - d.D * 0.5),
                ToIso(d.X + d.W * 0.5, d.Z + d.D * 0.5),
                ToIso(d.X - d.W * 0.5, d.Z + d.D * 0.5),
            ];
        }
        AddTexturedPoly(GroundLayer, poly, waterTex, Color.FromHtml("#7fd2da"), 0.65f, isWater: true);
    }

    private void AddWorldRectDecal(Node2D parent, double cx, double cz, double w, double d, Texture2D? tex, Color color, float tileScale, bool border)
    {
        double hw = w * 0.5, hd = d * 0.5;
        Vector2[] pts =
        [
            ToIso(cx - hw, cz - hd),
            ToIso(cx + hw, cz - hd),
            ToIso(cx + hw, cz + hd),
            ToIso(cx - hw, cz + hd),
        ];
        AddTexturedPoly(parent, pts, tex, color, tileScale);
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

    private void AddTexturedPoly(Node2D parent, Vector2[] pts, Texture2D? tex, Color color, float tileScale, bool isWater = false)
    {
        var poly = new Polygon2D { Polygon = pts, Color = tex is not null && !isWater ? Colors.White : color };
        if (tex is not null)
        {
            poly.Texture = tex;
            poly.TextureRepeat = TextureRepeatEnum.Enabled;
            poly.TextureScale = new Vector2(1f / Math.Max(0.1f, tileScale), 1f / Math.Max(0.1f, tileScale));
        }
        if (isWater)
        {
            var mat = new ShaderMaterial { Shader = GetWaterShader() };
            mat.SetShaderParameter("tint", color);
            poly.Material = mat;
            _waterShaders.Add(mat);
        }
        parent.AddChild(poly);
    }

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
        var line = new Line2D { Width = 2.5f, DefaultColor = color ?? WuxiaTheme.GoldSoft };
        var pts = new Vector2[25];
        for (int i = 0; i <= 24; i++)
        {
            float a = i / 24f * Mathf.Tau;
            pts[i] = new Vector2(MathF.Cos(a) * 18f, MathF.Sin(a) * 9f);
        }
        line.Points = pts;
        ring.AddChild(line);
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
        // Sway visible trees gently
        for (int i = 0; i < _swayingTrees.Count; i++)
        {
            var (node, phase) = _swayingTrees[i];
            node.Skew = MathF.Sin(nowSec * 1.3f + phase) * 0.022f;
        }

        // Occlude tall buildings/roofs when player walks behind them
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

        // Ambient particles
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

        // Click ripples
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

    private static Vector2[] BuildCircle(float r)
    {
        var pts = new Vector2[8];
        for (int i = 0; i < 8; i++)
        {
            float a = i * Mathf.Tau / 8f;
            pts[i] = new Vector2(MathF.Cos(a) * r, MathF.Sin(a) * r);
        }
        return pts;
    }

    private static void ClearLayer(Node2D layer)
    {
        foreach (var c in layer.GetChildren()) c.QueueFree();
    }
}
