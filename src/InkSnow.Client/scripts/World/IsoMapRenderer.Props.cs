using Godot;
using InkSnow.Client.Ui;
using InkSnow.Shared.Data;
using InkSnow.Shared.Math;

namespace InkSnow.Client.World;

public sealed partial class IsoMapRenderer
{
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
                    container.Free();
                    SpawnThreeWaySlicedGate(prop, entry, tex, scr, scale, propScaleMul);
                    return;
                }

                // Grounding contact shadow ellipse (batched on DecalLayer)
                if (!isGroundOverlay && prop.Kind != "waterwheel" && (prop.Kind == "building" || prop.Kind == "terrain_landmark" || entry.WorldUnitsWidth >= 2.2f))
                {
                    float rx = prop.Kind == "building" ? (float)(prop.W * 13) : prop.Kind == "terrain_landmark" ? (float)(prop.W * 12.5) : entry.WorldUnitsWidth * 9.5f;
                    float ry = prop.Kind == "building" ? (float)(prop.D * 7.5) : prop.Kind == "terrain_landmark" ? (float)(prop.D * 6.8) : entry.WorldUnitsWidth * 4.6f;
                    var shOff = prop.Kind == "building" ? new Vector2(0, 6) : new Vector2(10, 5);
                    _staticShadowBatch.Ellipses.Add((scr + shOff, Math.Max(10f, rx), Math.Max(6f, ry), new Color(0.09f, 0.13f, 0.10f, 0.16f)));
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
                    _occludables.Add(new OccludableEntry
                    {
                        Node = container,
                        Sx = scr.X,
                        Sy = scr.Y,
                        HeightPx = entry.Height * entry.AnchorY * scale * 0.92f,
                        HalfW = entry.Width * scale * 0.44f,
                        LastAlpha = 1f,
                    });
                }
                if (entry.Sway || prop.Kind.Contains("tree") || prop.Kind is "bamboo" or "reed")
                {
                    sp.Material = GetTreeSwayMaterial();
                }
                if (prop.Kind == "lantern")
                {
                    _staticShadowBatch.Ellipses.Add((scr + new Vector2(0, -56), 34f, 34f, new Color(Color.FromHtml("#ffd27a"), 0.13f)));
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

                float bw = Math.Max(160f, tex.GetWidth() * scale + 80f);
                float bh = Math.Max(200f, tex.GetHeight() * scale + 80f);
                var bPos = new Vector2(scr.X - entry.AnchorX * tex.GetWidth() * scale - 40f, scr.Y - entry.AnchorY * tex.GetHeight() * scale - 40f);
                WorldSortableLayer.AddChild(container);
                RegisterStaticProp(container, new Rect2(bPos, new Vector2(bw, bh)));
                return;
            }
        }
        else if (prop.Kind is "lantern" or "red_lantern")
        {
            _staticShadowBatch.Ellipses.Add((scr + new Vector2(0, -18), 14f, 14f, new Color(Color.FromHtml(prop.LightHex ?? "#ffba5a"), 0.28f)));
        }

        WorldSortableLayer.AddChild(container);
        RegisterStaticProp(container, new Rect2(scr - new Vector2(80f, 100f), new Vector2(160f, 200f)));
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
            _staticShadowBatch.Ellipses.Add((scr + new Vector2(0, 6), (float)(prop.W * 13), (float)(prop.D * 7.5), new Color(0.09f, 0.13f, 0.10f, 0.16f)));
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
            float sliceW = Math.Max(160f, sw * scale + 80f);
            float sliceH = Math.Max(200f, h * scale + 80f);
            var sliceTopLeft = new Vector2(scr.X + baseOriginX + x0 * scale - 40f, scr.Y + baseOriginY - 40f);
            RegisterStaticProp(seg, new Rect2(sliceTopLeft, new Vector2(sliceW, sliceH)));
            if (!isMoonGate)
                _occludables.Add(new OccludableEntry
                {
                    Node = seg,
                    Sx = scr.X,
                    Sy = scr.Y,
                    HeightPx = occH,
                    HalfW = occHalfW,
                    LastAlpha = 1f,
                });
        }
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
            _ambientDrawNode.Particles.Add(new AmbientParticle
            {
                BaseX = sc.X,
                BaseY = sc.Y - 120f,
                Vx = 18f + (float)rng.NextDouble() * 14f,
                Vy = kind == "ember" ? -28f : 26f + (float)rng.NextDouble() * 12f,
                Phase = (float)rng.NextDouble() * 6.28f,
                Life = (float)rng.NextDouble() * 6f,
                MaxLife = 6f + (float)rng.NextDouble() * 3f,
                Radius = kind == "snow" ? 2.6f : 3.6f,
                Color = col,
            });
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
}
