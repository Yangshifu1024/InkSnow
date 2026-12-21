using Godot;
using InkSnow.Client.Ui;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;

namespace InkSnow.Client.World;

public sealed class PlayerVisual
{
    public required string CharId { get; init; }
    public required bool IsLocal { get; init; }
    public required Node2D Root { get; init; }
    public required Sprite2D BodySprite { get; init; }
    public required Sprite2D WeaponSprite { get; init; }
    public required Sprite2D CloakSprite { get; init; }
    public required Label NameLabel { get; init; }
    public required ColorRect HpFill { get; init; }
    public double X, Z, TargetX, TargetZ;
    public float Yaw;
    public string Sect = "blade", Gender = "male", Faction = "none", CloakDye = "default";
    public int JobTier, WeaponEnhance;
    public string? WeaponItemId, CloakId, StallTitle;
    public bool HideCloak, IsDead, IsQinggong, IsMeditating, IsRage, LocalMoving;
    public double AnimTime, SlashUntilSec;
}

public sealed class MonsterVisual
{
    public required string Id { get; init; }
    public required string TemplateId { get; init; }
    public required Node2D Root { get; init; }
    public required Sprite2D Sprite { get; init; }
    public required Label NameLabel { get; init; }
    public required ColorRect HpFill { get; init; }
    public double X, Z, TargetX, TargetZ;
    public float Yaw, Scale = 1f;
    public int Hp, MaxHp;
    public bool IsBoss, IsAggressive;
    public string State = "idle";
    public double AnimTime, HitFlashUntilSec;
}

public sealed class NpcVisual
{
    public required NpcDef Def { get; init; }
    public required Node2D Root { get; init; }
    public required Sprite2D Sprite { get; init; }
    public required Sprite2D QuestIcon { get; init; }
    public required Label QuestMark { get; init; }
}

public sealed class LootVisual
{
    public required string Id { get; init; }
    public required Node2D Root { get; init; }
    public required Node2D IconNode { get; init; }
    public double X, Z;
    public string Rarity = "common", Label = "";
}

/// <summary>
/// 2.5D 等距实体渲染层：
/// 玩家 80px 身高对齐、8 向身体+兵器+披风前后深度动态排序、过桥平滑拱起、NPC 贴图任务标、8 向四态怪物、掉落光柱。
/// </summary>
public sealed class IsoEntityLayer
{
    public const float TargetPlayerHeightPx = 80f;

    private readonly Node2D _sortableLayer;
    public Dictionary<string, PlayerVisual> Players { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, MonsterVisual> Monsters { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, NpcVisual> Npcs { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, LootVisual> Loots { get; } = new(StringComparer.Ordinal);

    public IsoEntityLayer(Node2D sortableLayer)
    {
        _sortableLayer = sortableLayer;
    }

    public void ClearAll()
    {
        foreach (var p in Players.Values) p.Root.QueueFree();
        foreach (var m in Monsters.Values) m.Root.QueueFree();
        foreach (var n in Npcs.Values) n.Root.QueueFree();
        foreach (var l in Loots.Values) l.Root.QueueFree();
        Players.Clear();
        Monsters.Clear();
        Npcs.Clear();
        Loots.Clear();
    }

    public void BuildNpcs(string mapId)
    {
        foreach (var n in Npcs.Values) n.Root.QueueFree();
        Npcs.Clear();

        foreach (var npc in GameDataCatalog.Shared.GetNpcsForMap(mapId))
        {
            var root = new Node2D { Name = $"npc_{npc.Id}", Position = IsoMapRenderer.ToIso(npc.X, npc.Z) };
            root.AddChild(MakeShadow(22));
            var tex = IsoAssetRegistry.Shared.GetNpcTexture(npc.Id);
            var sp = new Sprite2D { Centered = false };
            if (tex is not null)
            {
                float scale = 84f / Math.Max(1f, tex.GetHeight());
                sp.Texture = tex;
                sp.Offset = new Vector2(-tex.GetWidth() * 0.5f, -tex.GetHeight() * 0.94f);
                sp.Scale = Vector2.One * scale;
            }
            root.AddChild(sp);

            var lbl = MakeWorldLabel($"{npc.Name}\n[{npc.Title}]", WuxiaTheme.GoldSoft, new Vector2(-70, -112), 140);
            root.AddChild(lbl);

            var qIcon = new Sprite2D { Position = new Vector2(0, -132), Visible = false, Scale = Vector2.One * 0.65f };
            root.AddChild(qIcon);

            var qMark = MakeWorldLabel("", Color.FromHtml("#fde047"), new Vector2(-20, -142), 40);
            qMark.AddThemeFontSizeOverride("font_size", 22);
            root.AddChild(qMark);

            _sortableLayer.AddChild(root);
            Npcs[npc.Id] = new NpcVisual { Def = npc, Root = root, Sprite = sp, QuestIcon = qIcon, QuestMark = qMark };
        }
    }

    public void UpdateNpcQuestMarks(IReadOnlyList<QuestProgressDto> quests)
    {
        var cat = GameDataCatalog.Shared;
        var doneTex = IsoAssetRegistry.Shared.GetTexture("res://assets/iso/effects/quest_done_icon.png");
        var availTex = IsoAssetRegistry.Shared.GetTexture("res://assets/iso/effects/quest_available_icon.png")
            ?? IsoAssetRegistry.Shared.GetTexture("res://assets/iso/effects/quest_ready_icon.png");

        foreach (var nv in Npcs.Values)
        {
            bool hasReady = false, hasAvail = false;
            foreach (var q in quests)
            {
                if (q.Status == QuestStatus.Ready && cat.Quests.TryGetValue(q.QuestId, out var qd) && qd.TurnInNpcId == nv.Def.Id)
                    hasReady = true;
            }
            if (!hasReady)
            {
                foreach (var qd in cat.Quests.Values)
                {
                    if (qd.GiverNpcId != nv.Def.Id) continue;
                    if (!quests.Any(x => x.QuestId == qd.Id)) { hasAvail = true; break; }
                }
            }

            if (hasReady && doneTex is not null)
            {
                nv.QuestIcon.Texture = doneTex;
                nv.QuestIcon.Visible = true;
                nv.QuestMark.Text = "";
            }
            else if (hasAvail && availTex is not null)
            {
                nv.QuestIcon.Texture = availTex;
                nv.QuestIcon.Visible = true;
                nv.QuestMark.Text = "";
            }
            else
            {
                nv.QuestIcon.Visible = false;
                nv.QuestMark.Text = hasReady ? "?" : hasAvail ? "!" : "";
                nv.QuestMark.AddThemeColorOverride("font_color", hasReady ? Color.FromHtml("#facc15") : Color.FromHtml("#4ade80"));
            }
        }
    }

    public void SyncSnapshot(
        string localCharId,
        List<ZonePlayerEntityDto> players,
        List<ZoneMonsterEntityDto> monsters,
        List<ZoneLootEntityDto> loots)
    {
        var seenP = new HashSet<string>(StringComparer.Ordinal);
        foreach (var dto in players)
        {
            seenP.Add(dto.CharId);
            bool isLocal = dto.CharId == localCharId;
            if (!Players.TryGetValue(dto.CharId, out var vis))
            {
                vis = CreatePlayerVisual(dto, isLocal);
                Players[dto.CharId] = vis;
            }
            vis.TargetX = dto.X;
            vis.TargetZ = dto.Z;
            if (!isLocal) vis.Yaw = dto.Yaw;
            vis.Sect = dto.Sect; vis.Gender = dto.Gender; vis.Faction = dto.Faction;
            vis.JobTier = dto.JobTier; vis.CloakDye = dto.CloakDye; vis.HideCloak = dto.HideCloak;
            vis.CloakId = dto.CloakId; vis.WeaponItemId = dto.WeaponItemId; vis.WeaponEnhance = dto.WeaponEnhance;
            vis.StallTitle = dto.StallTitle;
            vis.IsDead = dto.IsDead; vis.IsQinggong = dto.IsQinggong; vis.IsMeditating = dto.IsMeditating; vis.IsRage = dto.IsRage;
            var title = !string.IsNullOrEmpty(dto.StallTitle) ? $"[摊] {dto.StallTitle}\n{dto.Name}"
                : !string.IsNullOrEmpty(dto.GuildName) ? $"<{dto.GuildName}> {dto.Name}"
                : dto.Name;
            vis.NameLabel.Text = title;
            vis.NameLabel.AddThemeColorOverride("font_color",
                dto.Faction == "righteous" ? Color.FromHtml("#7dd3fc")
                : dto.Faction == "evil" ? Color.FromHtml("#fca5a5")
                : WuxiaTheme.TextLight);
            vis.HpFill.Size = new Vector2(44f * Math.Clamp(dto.Hp / (float)Math.Max(1, dto.MaxHp), 0f, 1f), 4f);
        }
        foreach (var id in Players.Keys.Where(k => !seenP.Contains(k)).ToList())
        {
            Players[id].Root.QueueFree();
            Players.Remove(id);
        }

        var seenM = new HashSet<string>(StringComparer.Ordinal);
        foreach (var dto in monsters)
        {
            seenM.Add(dto.Id);
            if (!Monsters.TryGetValue(dto.Id, out var vis))
            {
                vis = CreateMonsterVisual(dto);
                Monsters[dto.Id] = vis;
            }
            vis.TargetX = dto.X; vis.TargetZ = dto.Z;
            vis.Yaw = dto.Yaw; vis.Hp = dto.Hp; vis.MaxHp = dto.MaxHp;
            vis.State = dto.State.ToWireName();
            vis.HpFill.Size = new Vector2(42f * Math.Clamp(dto.Hp / (float)Math.Max(1, dto.MaxHp), 0f, 1f), 4f);
        }
        foreach (var id in Monsters.Keys.Where(k => !seenM.Contains(k)).ToList())
        {
            Monsters[id].Root.QueueFree();
            Monsters.Remove(id);
        }

        var seenL = new HashSet<string>(StringComparer.Ordinal);
        foreach (var dto in loots)
        {
            seenL.Add(dto.Id);
            if (!Loots.ContainsKey(dto.Id))
                Loots[dto.Id] = CreateLootVisual(dto);
        }
        foreach (var id in Loots.Keys.Where(k => !seenL.Contains(k)).ToList())
        {
            Loots[id].Root.QueueFree();
            Loots.Remove(id);
        }
    }

    private PlayerVisual CreatePlayerVisual(ZonePlayerEntityDto dto, bool isLocal)
    {
        var root = new Node2D { Name = $"p_{dto.CharId}", Position = IsoMapRenderer.ToIso(dto.X, dto.Z) };
        root.AddChild(MakeShadow(20));
        var cloakSp = new Sprite2D { Centered = true, Visible = false, ZIndex = -1 };
        var bodySp = new Sprite2D { Centered = true, ZIndex = 0 };
        var weaponSp = new Sprite2D { Centered = true, Visible = false, ZIndex = 2 };
        root.AddChild(cloakSp);
        root.AddChild(bodySp);
        root.AddChild(weaponSp);

        var (hpBg, hpFill) = MakeHpBar(44f, isLocal ? Color.FromHtml("#4ade80") : Color.FromHtml("#38bdf8"), -92);
        root.AddChild(hpBg);
        var nameLbl = MakeWorldLabel(dto.Name, WuxiaTheme.TextLight, new Vector2(-80, -114), 160);
        root.AddChild(nameLbl);

        _sortableLayer.AddChild(root);
        return new PlayerVisual
        {
            CharId = dto.CharId,
            IsLocal = isLocal,
            Root = root,
            BodySprite = bodySp,
            WeaponSprite = weaponSp,
            CloakSprite = cloakSp,
            NameLabel = nameLbl,
            HpFill = hpFill,
            X = dto.X, Z = dto.Z, TargetX = dto.X, TargetZ = dto.Z, Yaw = dto.Yaw,
            StallTitle = dto.StallTitle,
        };
    }

    private MonsterVisual CreateMonsterVisual(ZoneMonsterEntityDto dto)
    {
        var root = new Node2D { Name = dto.Id, Position = IsoMapRenderer.ToIso(dto.X, dto.Z) };
        root.AddChild(MakeShadow(dto.IsBoss ? 34 : 20));
        var sp = new Sprite2D { Centered = true };
        root.AddChild(sp);

        var color = dto.IsBoss ? Color.FromHtml("#fbbf24") : dto.IsAggressive ? Color.FromHtml("#ef4444") : Color.FromHtml("#facc15");
        var (hpBg, hpFill) = MakeHpBar(42f, color, dto.IsBoss ? -116 : -78);
        root.AddChild(hpBg);
        var nameLbl = MakeWorldLabel($"Lv.{dto.Level} {dto.Name}", dto.IsBoss ? WuxiaTheme.GoldSoft : Colors.White, new Vector2(-80, dto.IsBoss ? -138 : -98), 160);
        root.AddChild(nameLbl);

        _sortableLayer.AddChild(root);
        return new MonsterVisual
        {
            Id = dto.Id,
            TemplateId = dto.TemplateId,
            Root = root,
            Sprite = sp,
            NameLabel = nameLbl,
            HpFill = hpFill,
            X = dto.X, Z = dto.Z, TargetX = dto.X, TargetZ = dto.Z, Yaw = dto.Yaw,
            Scale = dto.Scale, Hp = dto.Hp, MaxHp = dto.MaxHp,
            IsBoss = dto.IsBoss, IsAggressive = dto.IsAggressive, State = dto.State.ToWireName(),
        };
    }

    private LootVisual CreateLootVisual(ZoneLootEntityDto dto)
    {
        var root = new Node2D { Name = dto.Id, Position = IsoMapRenderer.ToIso(dto.X, dto.Z) };
        var rColor = WuxiaTheme.RarityLightColor(dto.Rarity.ToWireName());
        var beam = new Polygon2D
        {
            Polygon = [new Vector2(-4, 0), new Vector2(4, 0), new Vector2(10, -48), new Vector2(-10, -48)],
            Color = new Color(rColor, 0.28f),
        };
        var iconNode = new Node2D { Position = new Vector2(0, -14) };
        iconNode.AddChild(new Polygon2D
        {
            Polygon = [new Vector2(0, -8), new Vector2(8, 0), new Vector2(0, 8), new Vector2(-8, 0)],
            Color = rColor,
        });
        root.AddChild(beam);
        root.AddChild(iconNode);
        root.AddChild(MakeWorldLabel(dto.Label, rColor, new Vector2(-60, -36), 120));
        _sortableLayer.AddChild(root);
        return new LootVisual { Id = dto.Id, Root = root, IconNode = iconNode, X = dto.X, Z = dto.Z, Rarity = dto.Rarity.ToWireName(), Label = dto.Label };
    }

    public static float ComputeBridgeArchLiftPx(double wx, double wz, IReadOnlyList<(double X, double Z, double W, double D)>? bridges, float maxLiftPx = 22f)
    {
        if (bridges is null || bridges.Count == 0) return 0f;
        foreach (var (bx, bz, bw, bd) in bridges)
        {
            bool ew = bw >= bd;
            double halfAlong = Math.Max(0.5, (ew ? bw : bd) * 0.5);
            double halfAcross = Math.Max(0.5, (ew ? bd : bw) * 0.5);
            double along = Math.Abs((ew ? wx : wz) - (ew ? bx : bz)) / halfAlong;
            double across = Math.Abs((ew ? wz : wx) - (ew ? bz : bx)) / halfAcross;
            if (along < 1.0 && across <= 1.05)
                return maxLiftPx * 0.5f * (1f + MathF.Cos((float)(Math.PI * along)));
        }
        return 0f;
    }

    public void Update(float dt, double nowSec, Rect2 viewRect, IReadOnlyList<(double X, double Z, double W, double D)>? bridges = null)
    {
        foreach (var vis in Players.Values)
        {
            bool moving = vis.LocalMoving;
            if (!vis.IsLocal)
            {
                double dx = vis.TargetX - vis.X, dz = vis.TargetZ - vis.Z;
                double dist = Math.Sqrt(dx * dx + dz * dz);
                if (dist > 0.04)
                {
                    moving = true;
                    double step = Math.Min(dist, dist * Math.Min(1.0, dt * 14.0));
                    vis.X += dx / dist * step;
                    vis.Z += dz / dist * step;
                    vis.Yaw = (float)Math.Atan2(dx, dz);
                }
                else
                {
                    vis.X = vis.TargetX;
                    vis.Z = vis.TargetZ;
                }
            }
            var scr = IsoMapRenderer.ToIso(vis.X, vis.Z);
            vis.Root.Position = scr;

            float bridgeLift = ComputeBridgeArchLiftPx(vis.X, vis.Z, bridges);
            string state = vis.IsDead ? "fall" : nowSec < vis.SlashUntilSec ? "slash" : moving ? "run" : vis.IsMeditating ? "sit" : "idle";
            int dir = IsoProjection.WorldYawToIsoDir(vis.Yaw);
            var bodySheet = IsoAssetRegistry.Shared.GetCharacterSheet(vis.Sect, vis.Gender, vis.JobTier, vis.Faction);
            if (bodySheet is not null)
            {
                float fps = bodySheet.States.TryGetValue(state, out var st) ? st.Fps : 5f;
                vis.AnimTime += dt * fps * (vis.IsQinggong && state == "run" ? 1.25 : 1.0);
                var tex = bodySheet.GetStateFrame(dir, state, vis.AnimTime);
                vis.BodySprite.Texture = tex;
                float standingPx = bodySheet.StandingHeightPx > 0 ? bodySheet.StandingHeightPx : bodySheet.FrameHeight * 0.48f;
                float scale = TargetPlayerHeightPx / Math.Max(1f, standingPx);
                vis.BodySprite.Scale = Vector2.One * scale;
                vis.BodySprite.Offset = new Vector2(0, (0.5f - bodySheet.AnchorY) * bodySheet.FrameHeight);
                float qgLift = vis.IsQinggong ? -6f - MathF.Sin((float)nowSec * 10f) * 2.5f : 0f;
                vis.BodySprite.Position = new Vector2(0, qgLift - bridgeLift);
                vis.BodySprite.TextureFilter = bodySheet.PixelArt ? CanvasItem.TextureFilterEnum.Nearest : CanvasItem.TextureFilterEnum.Linear;

                if (bodySheet.SplitWeapon)
                {
                    var wpSheet = IsoAssetRegistry.Shared.GetWeaponSheet(vis.WeaponItemId, vis.Sect, vis.Faction);
                    var wpTex = wpSheet?.GetStateFrame(dir, state, vis.AnimTime);
                    vis.WeaponSprite.Visible = wpTex is not null;
                    if (wpTex is not null && wpSheet is not null)
                    {
                        vis.WeaponSprite.Texture = wpTex;
                        vis.WeaponSprite.Scale = vis.BodySprite.Scale * (bodySheet.FrameHeight / Math.Max(1f, wpSheet.FrameHeight));
                        vis.WeaponSprite.Offset = new Vector2(0, (0.5f - wpSheet.AnchorY) * wpSheet.FrameHeight);
                        vis.WeaponSprite.Position = vis.BodySprite.Position;
                    }
                }
                else vis.WeaponSprite.Visible = false;

                if (!string.IsNullOrEmpty(vis.CloakId) && !vis.HideCloak && !vis.IsDead)
                {
                    // Dynamic cloak front/back draw order matching legacy IsoEntityLayer.ts line 2527
                    bool cloakInFront = dir is 3 or 4 or 5;
                    vis.CloakSprite.ZIndex = cloakInFront ? 1 : -1;

                    var clkSheet = IsoAssetRegistry.Shared.GetCloakSheet(vis.CloakId, vis.Faction);
                    var clkTex = clkSheet?.GetStateFrame(dir, state, vis.AnimTime);
                    vis.CloakSprite.Visible = clkTex is not null;
                    if (clkTex is not null && clkSheet is not null)
                    {
                        vis.CloakSprite.Texture = clkTex;
                        vis.CloakSprite.Scale = vis.BodySprite.Scale * (bodySheet.FrameHeight / Math.Max(1f, clkSheet.FrameHeight));
                        vis.CloakSprite.Offset = new Vector2(0, (0.5f - clkSheet.AnchorY) * clkSheet.FrameHeight);
                        vis.CloakSprite.Position = vis.BodySprite.Position;
                        vis.CloakSprite.Modulate = GameDataCatalog.Shared.CloakDyes.TryGetValue(vis.CloakDye, out var cd) && vis.CloakDye != "default"
                            ? Colors.White.Lerp(Color.FromHtml(cd.Hex), 0.55f)
                            : Colors.White;
                    }
                }
                else vis.CloakSprite.Visible = false;
            }
        }

        var paddedView = viewRect.Grow(220f);
        foreach (var m in Monsters.Values)
        {
            double dx = m.TargetX - m.X, dz = m.TargetZ - m.Z;
            double dist = Math.Sqrt(dx * dx + dz * dz);
            bool moving = false;
            if (dist > 0.04 && m.State != "dead")
            {
                moving = true;
                double step = Math.Min(dist, dist * Math.Min(1.0, dt * 12.0));
                m.X += dx / dist * step;
                m.Z += dz / dist * step;
                m.Yaw = (float)Math.Atan2(dx, dz);
            }
            else { m.X = m.TargetX; m.Z = m.TargetZ; }

            var scr = IsoMapRenderer.ToIso(m.X, m.Z);
            m.Root.Position = scr;
            bool inView = paddedView.HasPoint(scr);
            m.Root.Visible = inView;
            if (!inView) continue;

            float bridgeLift = ComputeBridgeArchLiftPx(m.X, m.Z, bridges);
            var sheet = IsoAssetRegistry.Shared.GetMonsterSheet(m.TemplateId);
            if (sheet is not null)
            {
                string stKey = m.State == "dead" ? "death" : moving ? "run" : "idle";
                float fps = sheet.States.TryGetValue(stKey, out var sp) ? sp.Fps : 5f;
                m.AnimTime += dt * fps;
                int dir = IsoProjection.WorldYawToIsoDir(m.Yaw);
                m.Sprite.Texture = sheet.GetStateFrame(dir, stKey, m.AnimTime);
                float sc = (m.IsBoss ? 1.35f : 0.9f) * m.Scale * (120f / Math.Max(1f, sheet.StandingHeightPx));
                m.Sprite.Scale = Vector2.One * sc;
                m.Sprite.Offset = new Vector2(0, (0.5f - sheet.AnchorY) * sheet.FrameHeight);
                m.Sprite.Position = new Vector2(0, -bridgeLift);
            }
            else if (IsoAssetRegistry.Shared.MonsterDefs.TryGetValue(m.TemplateId, out var md))
            {
                var tex = IsoAssetRegistry.Shared.GetTexture(md.ImagePath);
                m.Sprite.Texture = tex;
                m.Sprite.Scale = Vector2.One * (m.IsBoss ? 1.35f : 0.95f) * m.Scale;
                m.Sprite.Position = new Vector2(0, -bridgeLift);
            }
            m.Sprite.Modulate = nowSec < m.HitFlashUntilSec ? Color.FromHtml("#ffaaaa") : Colors.White;
            m.Root.Modulate = new Color(1, 1, 1, m.State == "dead" ? 0.35f : 1f);
        }

        foreach (var npc in Npcs.Values)
        {
            npc.Sprite.Scale = new Vector2(npc.Sprite.Scale.X, Math.Abs(npc.Sprite.Scale.X) * (1f + MathF.Sin((float)nowSec * 2.4f + (float)npc.Def.X * 0.2f) * 0.015f));
            npc.QuestIcon.Position = new Vector2(0, -132f + MathF.Sin((float)nowSec * 3.5f) * 3f);
        }

        foreach (var l in Loots.Values)
        {
            l.IconNode.Position = new Vector2(0, -14f + MathF.Sin((float)nowSec * 3.8f + (float)l.X) * 3f);
        }
    }

    public (string Kind, string Id)? PickAt(Vector2 worldIsoPos, IReadOnlyList<IsoGameObjectSpec>? waypoints = null)
    {
        foreach (var l in Loots.Values)
            if (l.Root.Position.DistanceTo(worldIsoPos) <= 28f) return ("loot", l.Id);
        foreach (var n in Npcs.Values)
            if ((n.Root.Position + new Vector2(0, -40)).DistanceTo(worldIsoPos) <= 44f) return ("npc", n.Def.Id);
        foreach (var m in Monsters.Values)
            if (m.State != "dead" && m.Hp > 0 && (m.Root.Position + new Vector2(0, -34)).DistanceTo(worldIsoPos) <= (m.IsBoss ? 64f : 42f))
                return ("monster", m.Id);
        foreach (var p in Players.Values)
        {
            if (!p.IsLocal && (p.Root.Position + new Vector2(0, -42)).DistanceTo(worldIsoPos) <= 38f)
                return (!string.IsNullOrEmpty(p.StallTitle) ? "stall" : "player", p.CharId);
        }
        if (waypoints is not null)
        {
            foreach (var wp in waypoints)
            {
                if (wp.Kind is not ("waypoint" or "portal")) continue;
                var wpIso = IsoMapRenderer.ToIso(wp.X, wp.Z);
                if (wpIso.DistanceTo(worldIsoPos) <= 52f)
                    return ("waypoint", wp.Id);
            }
        }
        return null;
    }

    private static Polygon2D MakeShadow(float rx)
    {
        var pts = new Vector2[16];
        for (int i = 0; i < 16; i++)
        {
            float a = i * Mathf.Tau / 16f;
            pts[i] = new Vector2(MathF.Cos(a) * rx, MathF.Sin(a) * rx * 0.45f);
        }
        return new Polygon2D { Polygon = pts, Color = new Color(0.06f, 0.09f, 0.06f, 0.28f) };
    }

    private static (Control Bg, ColorRect Fill) MakeHpBar(float w, Color fillColor, float y)
    {
        var bg = new ColorRect { Position = new Vector2(-w * 0.5f, y), Size = new Vector2(w, 4f), Color = new Color(0, 0, 0, 0.65f) };
        var fill = new ColorRect { Position = Vector2.Zero, Size = new Vector2(w, 4f), Color = fillColor };
        bg.AddChild(fill);
        return (bg, fill);
    }

    private static Label MakeWorldLabel(string text, Color color, Vector2 pos, float w)
    {
        var lbl = new Label
        {
            Text = text,
            Position = pos,
            CustomMinimumSize = new Vector2(w, 18),
            HorizontalAlignment = HorizontalAlignment.Center,
        };
        lbl.AddThemeFontSizeOverride("font_size", 11);
        lbl.AddThemeColorOverride("font_color", color);
        lbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        lbl.AddThemeConstantOverride("outline_size", 3);
        return lbl;
    }
}
