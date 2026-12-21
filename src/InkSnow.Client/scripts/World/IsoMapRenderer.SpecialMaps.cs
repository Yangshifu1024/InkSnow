using Godot;
using InkSnow.Shared.Data;
using InkSnow.Shared.Math;

namespace InkSnow.Client.World;

public sealed partial class IsoMapRenderer
{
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
                        float segW, segH;
                        Vector2 segTopLeft;
                        if (kind == "h")
                        {
                            float scX = dx / Math.Max(1f, wallHoriz.Width * 0.88f);
                            _staticShadowBatch.Ellipses.Add((pMid + new Vector2(6, 8), Math.Max(24f, dx * 0.54f), 16f, new Color(0.13f, 0.19f, 0.15f, 0.16f)));
                            seg.AddChild(new Sprite2D
                            {
                                Texture = texH,
                                Centered = false,
                                Offset = new Vector2(-0.5f * texH.GetWidth(), -0.9f * texH.GetHeight()),
                                Scale = new Vector2(scX, 0.54f),
                            });
                            segW = Math.Max(160f, texH.GetWidth() * scX + 80f);
                            segH = Math.Max(200f, texH.GetHeight() * 0.54f + 80f);
                            segTopLeft = new Vector2(pMid.X - 0.5f * texH.GetWidth() * scX - 40f, pMid.Y - 0.9f * texH.GetHeight() * 0.54f - 40f);
                        }
                        else if (kind == "v")
                        {
                            float scY = dy / Math.Max(1f, wallVert.Height * 0.72f);
                            _staticShadowBatch.Ellipses.Add((pMid + new Vector2(8, 8), 28f, Math.Max(30f, dy * 0.54f), new Color(0.13f, 0.19f, 0.15f, 0.16f)));
                            seg.AddChild(new Sprite2D
                            {
                                Texture = texV,
                                Centered = false,
                                Offset = new Vector2(-0.5f * texV.GetWidth(), -0.62f * texV.GetHeight()),
                                Scale = new Vector2(0.68f, scY),
                            });
                            segW = Math.Max(160f, texV.GetWidth() * 0.68f + 80f);
                            segH = Math.Max(200f, texV.GetHeight() * scY + 80f);
                            segTopLeft = new Vector2(pMid.X - 0.5f * texV.GetWidth() * 0.68f - 40f, pMid.Y - 0.62f * texV.GetHeight() * scY - 40f);
                        }
                        else
                        {
                            var asset = kind == "nw" ? wallNw : wallNe;
                            var tex = kind == "nw" ? texNw : texNe;
                            float scX = dx / Math.Max(1f, asset.Width * 0.80f);
                            float scY = dy / Math.Max(1f, asset.Height * 0.40f);
                            _staticShadowBatch.Ellipses.Add((pMid + new Vector2(8, 8), Math.Max(24f, dx * 0.54f), 18f, new Color(0.13f, 0.19f, 0.15f, 0.16f)));
                            seg.AddChild(new Sprite2D
                            {
                                Texture = tex,
                                Centered = false,
                                Offset = new Vector2(-0.5f * tex.GetWidth(), -0.76f * tex.GetHeight()),
                                Scale = new Vector2(scX, scY),
                            });
                            segW = Math.Max(160f, tex.GetWidth() * scX + 80f);
                            segH = Math.Max(200f, tex.GetHeight() * scY + 80f);
                            segTopLeft = new Vector2(pMid.X - 0.5f * tex.GetWidth() * scX - 40f, pMid.Y - 0.76f * tex.GetHeight() * scY - 40f);
                        }
                        WorldSortableLayer.AddChild(seg);
                        RegisterStaticProp(seg, new Rect2(segTopLeft, new Vector2(segW, segH)));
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
                        float scX = dx / Math.Max(1f, asset.Width * 0.94f);
                        float scY = dy / Math.Max(1f, asset.Height * 0.48f);
                        var seg = new Node2D { Position = pMid };
                        _staticShadowBatch.Ellipses.Add((pMid + new Vector2(6, 7), Math.Max(22f, dx * 0.52f), 14f, new Color(0.16f, 0.13f, 0.08f, 0.16f)));
                        seg.AddChild(new Sprite2D
                        {
                            Texture = tex,
                            Centered = false,
                            Offset = new Vector2(-0.5f * tex.GetWidth(), -0.74f * tex.GetHeight()),
                            Scale = new Vector2(scX, scY),
                        });
                        WorldSortableLayer.AddChild(seg);
                        float segW = Math.Max(160f, tex.GetWidth() * scX + 80f);
                        float segH = Math.Max(200f, tex.GetHeight() * scY + 80f);
                        RegisterStaticProp(seg, new Rect2(pMid.X - 0.5f * tex.GetWidth() * scX - 40f, pMid.Y - 0.74f * tex.GetHeight() * scY - 40f, segW, segH));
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
}
