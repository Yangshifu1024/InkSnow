using Godot;
using InkSnow.Client.Ui;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;

namespace InkSnow.Client.World;

public sealed class PlayerVisual
{
    public uint NetId { get; set; }
    public required string CharId { get; init; }
    public required bool IsLocal { get; init; }
    public required Node2D Root { get; init; }
    public required Sprite2D BodySprite { get; init; }
    public required Sprite2D WeaponSprite { get; init; }
    public required Sprite2D CloakSprite { get; init; }
    public double X, Z, TargetX, TargetZ;
    public Vector2 ScreenPos;
    public float Yaw;
    public float HpRatio = 1f;
    public string DisplayName = "";
    public Color NameColor = WuxiaTheme.TextLight;
    public bool InView = true;
    public string Sect = "blade", Gender = "male", Faction = "none", CloakDye = "default";
    public int JobTier, WeaponEnhance;
    public string? WeaponItemId, CloakId, StallTitle;
    public bool HideCloak, IsDead, IsQinggong, IsMeditating, IsRage, LocalMoving;
    public double AnimTime, SlashUntilSec;
    public double LastSlashStartedSec = -10;
    public string LastSpriteState = "idle";
    public string? LastFaction;
    public Texture2D? LastBodyTex, LastWeaponTex, LastCloakTex;
    public Vector2 LastBodyScale, LastBodyOffset;
    public CanvasItem.TextureFilterEnum LastBodyFilter = CanvasItem.TextureFilterEnum.Max;
    public int LastCloakZ = int.MinValue;
    public Color LastCloakModulate = new(-1f, -1f, -1f, -1f);
}

public sealed class MonsterVisual
{
    public uint NetId { get; set; }
    public required string Id { get; init; }
    public required string TemplateId { get; init; }
    public required Node2D Root { get; init; }
    public required Sprite2D Sprite { get; init; }
    public double X, Z, TargetX, TargetZ;
    public Vector2 ScreenPos;
    public float Yaw, Scale = 1f;
    public int Hp, MaxHp, Level;
    public int LastThreatSelfLv = -1;
    public float HpRatio = 1f;
    public string BaseName = "";
    public string DisplayName = "";
    public Color HpColor = Colors.Yellow;
    public Color NameColor = Colors.White;
    public bool InView = true;
    public bool IsBoss, IsAggressive;
    public string State = "idle";
    public string LastAnimState = "idle";
    public string LastSpriteState = "idle";
    public double AnimTime, HitFlashUntilSec, StateChangedAtSec, AttackUntilSec, AttackStartedSec, MovingUntilSec;
    public float LastDeadAlpha = -1f;
    public Texture2D? LastTex;
    public Vector2 LastScale, LastOffset;
    public bool LastHitFlash;
}

public sealed class NpcVisual
{
    public required NpcDef Def { get; init; }
    public required Node2D Root { get; init; }
    public required Sprite2D Sprite { get; init; }
    public required Sprite2D QuestIcon { get; init; }
    public Vector2 ScreenPos;
    public string DisplayName = "";
    public string QuestMarkText = "";
    public Color QuestMarkColor = Colors.Yellow;
    public bool InView = true;
    public int LastQuestState = -1;
}

/// <summary>纯数据掉落物条目（0 Godot 节点，全部由 OverlayBatchNode 批处理绘制）。</summary>
public sealed class LootVisual
{
    public required string Id { get; init; }
    public double X, Z;
    public Vector2 ScreenPos;
    public string Rarity = "common", Label = "";
    public Color Color = Colors.White;
    public bool InView = true;
}

/// <summary>
/// 2.5D 等距实体渲染层：
/// 玩家/怪物/NPC 精灵保留在 YSort 层进行前后遮挡排序；
/// 阴影、血条、名牌、任务标与掉落物光柱/菱形统一由两个单节点 _Draw() 批处理层绘制，大幅压低 DrawCall 与场景树节点数。
/// </summary>
public sealed partial class IsoEntityLayer
{
    public const float TargetPlayerHeightPx = 80f;

    private static readonly Color ColShadow = new(0.06f, 0.09f, 0.06f, 0.28f);
    private static readonly Color ColHpBg = new(0f, 0f, 0f, 0.65f);
    private static readonly Color ColRighteousName = Color.FromHtml("#7dd3fc");
    private static readonly Color ColEvilName = Color.FromHtml("#fca5a5");
    private static readonly Color ColBossHp = Color.FromHtml("#fbbf24");
    private static readonly Color ColAggroHp = Color.FromHtml("#ef4444");
    private static readonly Color ColPassiveHp = Color.FromHtml("#facc15");
    private static readonly Color ColLocalHp = Color.FromHtml("#4ade80");
    private static readonly Color ColOtherPlayerHp = Color.FromHtml("#38bdf8");
    private static readonly Color ColHitFlash = Color.FromHtml("#ffaaaa");
    private static readonly Color ColQuestReady = Color.FromHtml("#facc15");
    private static readonly Color ColQuestAvail = Color.FromHtml("#4ade80");
    private static readonly Vector2[] UnitShadow16 = BuildUnitShadow();

    private static Vector2[] BuildUnitShadow()
    {
        var pts = new Vector2[16];
        for (int i = 0; i < 16; i++)
        {
            float a = i * Mathf.Tau / 16f;
            pts[i] = new Vector2(MathF.Cos(a), MathF.Sin(a) * 0.45f);
        }
        return pts;
    }

    private sealed partial class EntityShadowBatchNode : Node2D
    {
        public IsoEntityLayer Layer = null!;
        private readonly Vector2[] _polyBuf = new Vector2[16];

        private void DrawEllipseShadow(Vector2 pos, float rx)
        {
            for (int i = 0; i < 16; i++)
                _polyBuf[i] = new Vector2(pos.X + UnitShadow16[i].X * rx, pos.Y + UnitShadow16[i].Y * rx);
            DrawColoredPolygon(_polyBuf, ColShadow);
        }

        public override void _Draw()
        {
            foreach (var p in Layer.Players.Values)
                if (p.InView) DrawEllipseShadow(p.ScreenPos, 20f);
            foreach (var m in Layer.Monsters.Values)
            {
                if (!m.InView) continue;
                DrawEllipseShadow(m.ScreenPos, m.IsBoss ? 34f : 20f);
                if (m.IsBoss && m.State != "dead")
                {
                    for (int i = 0; i < 16; i++)
                        _polyBuf[i] = new Vector2(m.ScreenPos.X + UnitShadow16[i].X * 42f, m.ScreenPos.Y + UnitShadow16[i].Y * 42f);
                    DrawPolyline(_polyBuf, new Color(ColBossHp.R, ColBossHp.G, ColBossHp.B, 0.85f), 2.5f, true);
                    DrawLine(_polyBuf[15], _polyBuf[0], new Color(ColBossHp.R, ColBossHp.G, ColBossHp.B, 0.85f), 2.5f, true);
                }
            }
            foreach (var n in Layer.Npcs.Values)
                if (n.InView) DrawEllipseShadow(n.ScreenPos, 22f);
        }
    }

    private sealed partial class EntityOverlayBatchNode : Node2D
    {
        public IsoEntityLayer Layer = null!;
        public double NowSec;
        private Font? _font;
        private readonly Vector2[] _beamBuf = new Vector2[4];
        private readonly Vector2[] _diamondBuf = new Vector2[4];

        public override void _Draw()
        {
            _font ??= WuxiaTheme.CreateChineseFont(true);

            // 1. 掉落物光柱、菱形与名称（0 Godot 节点）
            foreach (var l in Layer.Loots.Values)
            {
                if (!l.InView) continue;
                var sp = l.ScreenPos;
                _beamBuf[0] = new Vector2(sp.X - 4f, sp.Y);
                _beamBuf[1] = new Vector2(sp.X + 4f, sp.Y);
                _beamBuf[2] = new Vector2(sp.X + 10f, sp.Y - 48f);
                _beamBuf[3] = new Vector2(sp.X - 10f, sp.Y - 48f);
                DrawColoredPolygon(_beamBuf, new Color(l.Color.R, l.Color.G, l.Color.B, 0.28f));

                float bobY = sp.Y - 14f + MathF.Sin((float)NowSec * 3.8f + (float)l.X) * 3f;
                _diamondBuf[0] = new Vector2(sp.X, bobY - 8f);
                _diamondBuf[1] = new Vector2(sp.X + 8f, bobY);
                _diamondBuf[2] = new Vector2(sp.X, bobY + 8f);
                _diamondBuf[3] = new Vector2(sp.X - 8f, bobY);
                DrawColoredPolygon(_diamondBuf, l.Color);

                DrawCenteredLabel(sp + new Vector2(0f, -26f), l.Label, l.Color, 11, 140f);
            }

            // 2. NPC 名牌与无贴图任务标
            foreach (var n in Layer.Npcs.Values)
            {
                if (!n.InView) continue;
                var offset = 0f;
                foreach (var player in Layer.Players.Values)
                {
                    if (!player.InView || Math.Abs(player.ScreenPos.X - n.ScreenPos.X) > 96) continue;
                    if (Math.Abs(player.ScreenPos.Y - n.ScreenPos.Y) < 36) { offset = -40; break; }
                }
                DrawCenteredLabel(n.ScreenPos + new Vector2(0f, -96f + offset), n.DisplayName, WuxiaTheme.GoldSoft, 11, 160f);
                if (!string.IsNullOrEmpty(n.QuestMarkText))
                    DrawCenteredLabel(n.ScreenPos + new Vector2(0f, -124f + offset), n.QuestMarkText, n.QuestMarkColor, 20, 48f);
            }

            // 3. 怪物血条与名牌
            foreach (var m in Layer.Monsters.Values)
            {
                if (!m.InView) continue;
                float barY = m.IsBoss ? -116f : -78f;
                float nameY = m.IsBoss ? -124f : -86f;
                var sp = m.ScreenPos;
                DrawRect(new Rect2(sp.X - 21f, sp.Y + barY, 42f, 4f), ColHpBg, true);
                if (m.HpRatio > 0.001f)
                    DrawRect(new Rect2(sp.X - 21f, sp.Y + barY, 42f * m.HpRatio, 4f), m.HpColor, true);
                DrawCenteredLabel(sp + new Vector2(0f, nameY), m.DisplayName, m.NameColor, 11, 180f);
            }

            // 4. 玩家血条与名牌
            foreach (var p in Layer.Players.Values)
            {
                if (!p.InView) continue;
                var sp = p.ScreenPos;
                DrawRect(new Rect2(sp.X - 22f, sp.Y - 92f, 44f, 4f), ColHpBg, true);
                if (p.HpRatio > 0.001f)
                    DrawRect(new Rect2(sp.X - 22f, sp.Y - 92f, 44f * p.HpRatio, 4f), p.IsLocal ? ColLocalHp : ColOtherPlayerHp, true);
                DrawCenteredLabel(sp + new Vector2(0f, -100f), p.DisplayName, p.NameColor, 11, 180f);
            }
        }

        private void DrawCenteredLabel(Vector2 centerBottom, string text, Color color, int fontSize, float width)
        {
            if (string.IsNullOrEmpty(text)) return;
            var pos = new Vector2(centerBottom.X - width * 0.5f, centerBottom.Y);
            if (text.IndexOf('\n') < 0)
            {
                DrawStringOutline(_font!, pos, text, HorizontalAlignment.Center, width, fontSize, 3, Colors.Black);
                DrawString(_font!, pos, text, HorizontalAlignment.Center, width, fontSize, color);
                return;
            }
            var lines = text.Split('\n');
            float lineH = fontSize + 3f;
            float startY = pos.Y - (lines.Length - 1) * lineH;
            for (int i = 0; i < lines.Length; i++)
            {
                var lp = new Vector2(pos.X, startY + i * lineH);
                DrawStringOutline(_font!, lp, lines[i], HorizontalAlignment.Center, width, fontSize, 3, Colors.Black);
                DrawString(_font!, lp, lines[i], HorizontalAlignment.Center, width, fontSize, color);
            }
        }
    }

    private readonly Node2D _sortableLayer;
    private readonly EntityShadowBatchNode _shadowBatch;
    private readonly EntityOverlayBatchNode _overlayBatch;
    private readonly HashSet<string> _seenIds = new(StringComparer.Ordinal);
    private readonly List<string> _removeIds = new(32);
    private readonly Dictionary<string, QuestStatus> _questStatusMap = new(StringComparer.Ordinal);
    private Texture2D? _questDoneTex, _questAvailTex, _questBountyTex;
    private bool _questTexLoaded;
    private bool _batchesDirty = true;
    private double _lastLootBobRedrawSec, _lastNowSec;
    private float _npcAnimAccum;

    public Dictionary<string, PlayerVisual> Players { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, MonsterVisual> Monsters { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, NpcVisual> Npcs { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, LootVisual> Loots { get; } = new(StringComparer.Ordinal);
    private readonly Dictionary<uint, PlayerVisual> _playersByNetId = new();
    private readonly Dictionary<uint, MonsterVisual> _monstersByNetId = new();

    public IsoEntityLayer(Node2D mapRendererRoot, Node2D sortableLayer)
    {
        _sortableLayer = sortableLayer;
        _shadowBatch = new EntityShadowBatchNode { Name = "EntityShadowBatchNode", Layer = this, ZIndex = 15 };
        _overlayBatch = new EntityOverlayBatchNode { Name = "EntityOverlayBatchNode", Layer = this, ZIndex = 35 };
        mapRendererRoot.AddChild(_shadowBatch);
        mapRendererRoot.AddChild(_overlayBatch);
    }

    public void ClearAll()
    {
        foreach (var p in Players.Values) p.Root.QueueFree();
        foreach (var m in Monsters.Values) m.Root.QueueFree();
        foreach (var n in Npcs.Values) n.Root.QueueFree();
        Players.Clear();
        Monsters.Clear();
        Npcs.Clear();
        Loots.Clear();
        _playersByNetId.Clear();
        _monstersByNetId.Clear();
        _batchesDirty = true;
        _shadowBatch.QueueRedraw();
        _overlayBatch.QueueRedraw();
    }

    public void BuildNpcs(string mapId)
    {
        foreach (var n in Npcs.Values) n.Root.QueueFree();
        Npcs.Clear();

        foreach (var npc in GameDataCatalog.Shared.GetNpcsForMap(mapId))
        {
            var scr = IsoMapRenderer.ToIso(npc.X, npc.Z);
            var root = new Node2D { Name = $"npc_{npc.Id}", Position = scr };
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

            var qIcon = new Sprite2D { Position = new Vector2(0, -132), Visible = false, Scale = Vector2.One * 0.65f };
            root.AddChild(qIcon);

            _sortableLayer.AddChild(root);
            Npcs[npc.Id] = new NpcVisual
            {
                Def = npc,
                Root = root,
                Sprite = sp,
                QuestIcon = qIcon,
                ScreenPos = scr,
                DisplayName = $"{npc.Name}\n[{npc.Title}]",
            };
        }
        _batchesDirty = true;
    }

    public void UpdateNpcQuestMarks(PlayerSelfSnapshot self)
    {
        var cat = GameDataCatalog.Shared;
        if (!_questTexLoaded)
        {
            _questTexLoaded = true;
            _questDoneTex = IsoAssetRegistry.Shared.GetTexture("res://assets/iso/effects/quest_done_icon.png");
            _questAvailTex = IsoAssetRegistry.Shared.GetTexture("res://assets/iso/effects/quest_ready_icon.png");
            _questBountyTex = IsoAssetRegistry.Shared.GetTexture("res://assets/iso/effects/green_quest_ready_icon.png")
                ?? _questAvailTex;
        }

        var quests = self.Quests;
        _questStatusMap.Clear();
        for (int i = 0; i < quests.Count; i++)
            _questStatusMap[quests[i].QuestId] = quests[i].Status;

        foreach (var nv in Npcs.Values)
        {
            bool hasReady = false, hasMainAvail = false, hasBounty = false;
            for (int i = 0; i < quests.Count; i++)
            {
                var q = quests[i];
                if (q.Status == QuestStatus.Ready && cat.Quests.TryGetValue(q.QuestId, out var qd) && qd.TurnInFor(q, self.Faction) == nv.Def.Id)
                {
                    hasReady = true;
                    break;
                }
            }
            if (!hasReady)
            {
                foreach (var qd in cat.Quests.Values)
                {
                    if (qd.GiverNpcId != nv.Def.Id) continue;
                    if (_questStatusMap.TryGetValue(qd.Id, out var existing))
                    {
                        if (existing is QuestStatus.Active or QuestStatus.Ready) continue;
                        if (existing == QuestStatus.Completed && !qd.Repeatable) continue;
                    }
                    if (self.Level < qd.MinLevel || self.JobTier < qd.RequiredJobTier) continue;
                    if (!string.IsNullOrEmpty(qd.PrereqQuestId)
                        && (!_questStatusMap.TryGetValue(qd.PrereqQuestId, out var preSt) || preSt != QuestStatus.Completed))
                        continue;

                    if (qd.Category == "bounty") hasBounty = true;
                    else { hasMainAvail = true; break; }
                }
            }

            int state = hasReady ? 3 : hasMainAvail ? 2 : hasBounty ? 1 : 0;
            if (state == nv.LastQuestState) continue;
            nv.LastQuestState = state;
            _batchesDirty = true;

            if (hasReady && _questDoneTex is not null)
            {
                nv.QuestIcon.Texture = _questDoneTex;
                nv.QuestIcon.Visible = true;
                nv.QuestMarkText = "";
            }
            else if (hasMainAvail && _questAvailTex is not null)
            {
                nv.QuestIcon.Texture = _questAvailTex;
                nv.QuestIcon.Visible = true;
                nv.QuestMarkText = "";
            }
            else if (hasBounty && _questBountyTex is not null)
            {
                nv.QuestIcon.Texture = _questBountyTex;
                nv.QuestIcon.Visible = true;
                nv.QuestMarkText = "";
            }
            else
            {
                nv.QuestIcon.Visible = false;
                nv.QuestMarkText = hasReady ? "?" : (hasMainAvail || hasBounty) ? "!" : "";
                nv.QuestMarkColor = hasReady ? ColQuestReady : hasBounty ? Color.FromHtml("#4ade80") : ColQuestAvail;
            }
        }
    }

    public void SyncSnapshot(
        string localCharId,
        List<ZonePlayerEntityDto> players,
        List<ZoneMonsterEntityDto> monsters,
        List<ZoneLootEntityDto> loots)
    {
        _seenIds.Clear();
        foreach (var dto in players)
        {
            _seenIds.Add(dto.CharId);
            bool isLocal = dto.CharId == localCharId;
            if (!Players.TryGetValue(dto.CharId, out var vis))
            {
                vis = CreatePlayerVisual(dto, isLocal);
                Players[dto.CharId] = vis;
                if (dto.NetId != 0) _playersByNetId[dto.NetId] = vis;
            }
            else if (vis.NetId != dto.NetId)
            {
                if (vis.NetId != 0) _playersByNetId.Remove(vis.NetId);
                vis.NetId = dto.NetId;
                if (dto.NetId != 0) _playersByNetId[dto.NetId] = vis;
            }
            vis.TargetX = dto.X;
            vis.TargetZ = dto.Z;
            if (!isLocal) vis.Yaw = dto.Yaw;
            vis.Sect = dto.Sect; vis.Gender = dto.Gender; vis.Faction = dto.Faction;
            vis.JobTier = dto.JobTier; vis.CloakDye = dto.CloakDye; vis.HideCloak = dto.HideCloak;
            vis.CloakId = dto.CloakId; vis.WeaponItemId = dto.WeaponItemId; vis.WeaponEnhance = dto.WeaponEnhance;
            vis.StallTitle = dto.StallTitle;
            vis.IsDead = dto.IsDead; vis.IsQinggong = dto.IsQinggong; vis.IsMeditating = dto.IsMeditating; vis.IsRage = dto.IsRage;
            vis.DisplayName = !string.IsNullOrEmpty(dto.StallTitle) ? $"[摊] {dto.StallTitle}\n{dto.Name}"
                : !string.IsNullOrEmpty(dto.GuildName) ? $"<{dto.GuildName}> {dto.Name}"
                : dto.Name;
            if (dto.Faction != vis.LastFaction)
            {
                vis.LastFaction = dto.Faction;
                vis.NameColor = dto.Faction == "righteous" ? ColRighteousName
                    : dto.Faction == "evil" ? ColEvilName
                    : WuxiaTheme.TextLight;
            }
            vis.HpRatio = Math.Clamp(dto.Hp / (float)Math.Max(1, dto.MaxHp), 0f, 1f);
        }
        _removeIds.Clear();
        foreach (var id in Players.Keys)
            if (!_seenIds.Contains(id)) _removeIds.Add(id);
        for (int i = 0; i < _removeIds.Count; i++)
        {
            var id = _removeIds[i];
            var rv = Players[id];
            if (rv.NetId != 0) _playersByNetId.Remove(rv.NetId);
            rv.Root.QueueFree();
            Players.Remove(id);
        }

        _seenIds.Clear();
        foreach (var dto in monsters)
        {
            _seenIds.Add(dto.Id);
            if (!Monsters.TryGetValue(dto.Id, out var vis))
            {
                vis = CreateMonsterVisual(dto);
                Monsters[dto.Id] = vis;
                if (dto.NetId != 0) _monstersByNetId[dto.NetId] = vis;
            }
            else if (vis.NetId != dto.NetId)
            {
                if (vis.NetId != 0) _monstersByNetId.Remove(vis.NetId);
                vis.NetId = dto.NetId;
                if (dto.NetId != 0) _monstersByNetId[dto.NetId] = vis;
            }
            if ((dto.X - vis.TargetX) * (dto.X - vis.TargetX) + (dto.Z - vis.TargetZ) * (dto.Z - vis.TargetZ) > 0.0009)
                vis.MovingUntilSec = _lastNowSec + 0.22;
            vis.TargetX = dto.X; vis.TargetZ = dto.Z;
            vis.Yaw = dto.Yaw; vis.Hp = dto.Hp; vis.MaxHp = dto.MaxHp;
            vis.State = dto.State.ToWireName();
            vis.HpRatio = Math.Clamp(dto.Hp / (float)Math.Max(1, dto.MaxHp), 0f, 1f);
        }
        _removeIds.Clear();
        foreach (var id in Monsters.Keys)
            if (!_seenIds.Contains(id)) _removeIds.Add(id);
        for (int i = 0; i < _removeIds.Count; i++)
        {
            var id = _removeIds[i];
            var rv = Monsters[id];
            if (rv.NetId != 0) _monstersByNetId.Remove(rv.NetId);
            rv.Root.QueueFree();
            Monsters.Remove(id);
        }

        _seenIds.Clear();
        foreach (var dto in loots)
        {
            _seenIds.Add(dto.Id);
            if (!Loots.ContainsKey(dto.Id))
            {
                var rKey = dto.Rarity.ToWireName();
                Loots[dto.Id] = new LootVisual
                {
                    Id = dto.Id,
                    X = dto.X,
                    Z = dto.Z,
                    ScreenPos = IsoMapRenderer.ToIso(dto.X, dto.Z),
                    Rarity = rKey,
                    Label = dto.Label,
                    Color = WuxiaTheme.RarityLightColor(rKey),
                };
            }
        }
        _removeIds.Clear();
        foreach (var id in Loots.Keys)
            if (!_seenIds.Contains(id)) _removeIds.Add(id);
        for (int i = 0; i < _removeIds.Count; i++)
            Loots.Remove(_removeIds[i]);
        _batchesDirty = true;
    }

    private PlayerVisual CreatePlayerVisual(ZonePlayerEntityDto dto, bool isLocal)
    {
        var scr = IsoMapRenderer.ToIso(dto.X, dto.Z);
        var root = new Node2D { Name = $"p_{dto.CharId}", Position = scr };
        var cloakSp = new Sprite2D { Centered = true, Visible = false, ZIndex = -1 };
        var bodySp = new Sprite2D { Centered = true, ZIndex = 0 };
        var weaponSp = new Sprite2D { Centered = true, Visible = false, ZIndex = 2 };
        root.AddChild(cloakSp);
        root.AddChild(bodySp);
        root.AddChild(weaponSp);

        _sortableLayer.AddChild(root);
        return new PlayerVisual
        {
            NetId = dto.NetId,
            CharId = dto.CharId,
            IsLocal = isLocal,
            Root = root,
            BodySprite = bodySp,
            WeaponSprite = weaponSp,
            CloakSprite = cloakSp,
            X = dto.X, Z = dto.Z, TargetX = dto.X, TargetZ = dto.Z, Yaw = dto.Yaw,
            ScreenPos = scr,
            DisplayName = dto.Name,
            StallTitle = dto.StallTitle,
        };
    }

    private MonsterVisual CreateMonsterVisual(ZoneMonsterEntityDto dto)
    {
        var scr = IsoMapRenderer.ToIso(dto.X, dto.Z);
        var root = new Node2D { Name = dto.Id, Position = scr };
        var sp = new Sprite2D { Centered = true };
        root.AddChild(sp);

        _sortableLayer.AddChild(root);
        return new MonsterVisual
        {
            NetId = dto.NetId,
            Id = dto.Id,
            TemplateId = dto.TemplateId,
            Root = root,
            Sprite = sp,
            X = dto.X, Z = dto.Z, TargetX = dto.X, TargetZ = dto.Z, Yaw = dto.Yaw,
            ScreenPos = scr,
            Scale = dto.Scale, Hp = dto.Hp, MaxHp = dto.MaxHp, Level = dto.Level,
            HpRatio = Math.Clamp(dto.Hp / (float)Math.Max(1, dto.MaxHp), 0f, 1f),
            HpColor = dto.IsBoss ? ColBossHp : dto.IsAggressive ? ColAggroHp : ColPassiveHp,
            NameColor = dto.IsBoss ? WuxiaTheme.GoldSoft : Colors.White,
            BaseName = dto.Name.TrimStart('★', ' '),
            DisplayName = dto.IsBoss ? $"★ Lv.{dto.Level} {dto.Name.TrimStart('★', ' ')}" : $"Lv.{dto.Level} {dto.Name}",
            IsBoss = dto.IsBoss, IsAggressive = dto.IsAggressive, State = dto.State.ToWireName(),
        };
    }

    public void ApplyDelta(InkSnow.Shared.Protocol.ZoneDeltaPacket delta, string localCharId, out double? serverMeX, out double? serverMeZ)
    {
        serverMeX = null;
        serverMeZ = null;
        for (int i = 0; i < delta.Players.Count; i++)
        {
            var d = delta.Players[i];
            if (!_playersByNetId.TryGetValue(d.NetId, out var vis)) continue;
            vis.TargetX = d.X100 * 0.01;
            vis.TargetZ = d.Z100 * 0.01;
            if (!vis.IsLocal) vis.Yaw = d.Yaw100 * 0.01f;
            vis.IsDead = (d.Flags & 1) != 0;
            vis.IsRage = (d.Flags & 2) != 0;
            vis.IsQinggong = (d.Flags & 4) != 0;
            vis.IsMeditating = (d.Flags & 8) != 0;
            if (vis.CharId == localCharId)
            {
                serverMeX = vis.TargetX;
                serverMeZ = vis.TargetZ;
            }
        }
        for (int i = 0; i < delta.Monsters.Count; i++)
        {
            var d = delta.Monsters[i];
            if (!_monstersByNetId.TryGetValue(d.NetId, out var vis)) continue;
            double nextTx = d.X100 * 0.01;
            double nextTz = d.Z100 * 0.01;
            if ((nextTx - vis.TargetX) * (nextTx - vis.TargetX) + (nextTz - vis.TargetZ) * (nextTz - vis.TargetZ) > 0.0009)
                vis.MovingUntilSec = _lastNowSec + 0.22;
            vis.TargetX = nextTx;
            vis.TargetZ = nextTz;
            vis.Yaw = d.Yaw100 * 0.01f;
            vis.Hp = d.Hp;
            var st = (MonsterState)((d.Flags >> 4) & 0x03);
            vis.State = st.ToWireName();
            vis.HpRatio = Math.Clamp(vis.Hp / (float)Math.Max(1, vis.MaxHp), 0f, 1f);
        }
        if (delta.Players.Count > 0 || delta.Monsters.Count > 0)
            _batchesDirty = true;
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

    public void TriggerPlayerSlash(string charId, double nowSec, double? targetX = null, double? targetZ = null)
    {
        if (!Players.TryGetValue(charId, out var vis)) return;
        if (targetX.HasValue && targetZ.HasValue)
        {
            double dx = targetX.Value - vis.X, dz = targetZ.Value - vis.Z;
            if (dx * dx + dz * dz > 0.01) vis.Yaw = (float)Math.Atan2(dx, dz);
        }
        if (nowSec - vis.LastSlashStartedSec >= 0.22)
        {
            vis.LastSlashStartedSec = nowSec;
            vis.AnimTime = 0;
        }
        vis.SlashUntilSec = Math.Max(vis.SlashUntilSec, nowSec + 0.52);
    }

    public void TriggerMonsterAttack(string monsterId, double nowSec, double? targetX = null, double? targetZ = null)
    {
        if (!Monsters.TryGetValue(monsterId, out var m) || m.State == "dead") return;
        if (targetX.HasValue && targetZ.HasValue)
        {
            double dx = targetX.Value - m.X, dz = targetZ.Value - m.Z;
            if (dx * dx + dz * dz > 0.01) m.Yaw = (float)Math.Atan2(dx, dz);
        }
        m.AttackStartedSec = nowSec;
        m.AttackUntilSec = nowSec + 0.52;
        m.AnimTime = 0;
    }

    public void Update(float dt, double nowSec, Rect2 viewRect, IReadOnlyList<(double X, double Z, double W, double D)>? bridges = null, int selfLevel = 1)
    {
        _lastNowSec = nowSec;
        var paddedView = viewRect.Grow(220f);
        bool shadowDirty = _batchesDirty;
        bool overlayDirty = _batchesDirty;
        _batchesDirty = false;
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
            var prevScr = vis.ScreenPos;
            var scr = IsoMapRenderer.ToIso(vis.X, vis.Z);
            if ((scr - prevScr).LengthSquared() > 0.04f)
            {
                shadowDirty = true;
                overlayDirty = true;
            }
            vis.ScreenPos = scr;
            vis.Root.Position = scr;

            if (!vis.IsLocal)
            {
                bool inView = paddedView.HasPoint(scr);
                if (inView != vis.InView)
                {
                    shadowDirty = true;
                    overlayDirty = true;
                }
                vis.InView = inView;
                if (vis.Root.Visible != inView) vis.Root.Visible = inView;
                if (!inView) continue;
            }
            else
            {
                if (!vis.InView) { shadowDirty = true; overlayDirty = true; }
                vis.InView = true;
            }

            float bridgeLift = ComputeBridgeArchLiftPx(vis.X, vis.Z, bridges);
            string state = vis.IsDead ? "fall" : nowSec < vis.SlashUntilSec ? "slash" : moving ? "run" : vis.IsMeditating ? "sit" : "idle";
            if (state != vis.LastSpriteState)
            {
                vis.LastSpriteState = state;
                vis.AnimTime = 0;
            }
            int dir = IsoProjection.WorldYawToIsoDir(vis.Yaw);
            var bodySheet = IsoAssetRegistry.Shared.GetCharacterSheet(vis.Sect, vis.Gender, vis.JobTier, vis.Faction);
            if (bodySheet is not null)
            {
                float fps = bodySheet.States.TryGetValue(state, out var st) ? st.Fps : 5f;
                vis.AnimTime += dt * fps * (vis.IsQinggong && state == "run" ? 1.25 : 1.0);
                var tex = bodySheet.GetStateFrame(dir, state, vis.AnimTime);
                if (!ReferenceEquals(tex, vis.LastBodyTex))
                {
                    vis.LastBodyTex = tex;
                    vis.BodySprite.Texture = tex;
                }
                float standingPx = bodySheet.StandingHeightPx > 0 ? bodySheet.StandingHeightPx : bodySheet.FrameHeight * 0.48f;
                var scaleVec = Vector2.One * (TargetPlayerHeightPx / Math.Max(1f, standingPx));
                if (scaleVec != vis.LastBodyScale)
                {
                    vis.LastBodyScale = scaleVec;
                    vis.BodySprite.Scale = scaleVec;
                }
                var offsetVec = new Vector2(0, (0.5f - bodySheet.AnchorY) * bodySheet.FrameHeight);
                if (offsetVec != vis.LastBodyOffset)
                {
                    vis.LastBodyOffset = offsetVec;
                    vis.BodySprite.Offset = offsetVec;
                }
                float qgLift = vis.IsQinggong ? -6f - MathF.Sin((float)nowSec * 10f) * 2.5f : 0f;
                var bodyPos = new Vector2(0, qgLift - bridgeLift);
                if (vis.BodySprite.Position != bodyPos) vis.BodySprite.Position = bodyPos;
                var filter = bodySheet.PixelArt ? CanvasItem.TextureFilterEnum.Nearest : CanvasItem.TextureFilterEnum.Linear;
                if (filter != vis.LastBodyFilter)
                {
                    vis.LastBodyFilter = filter;
                    vis.BodySprite.TextureFilter = filter;
                }

                if (bodySheet.SplitWeapon)
                {
                    var wpSheet = IsoAssetRegistry.Shared.GetWeaponSheet(vis.WeaponItemId, vis.Sect, vis.Faction);
                    var wpTex = wpSheet?.GetStateFrame(dir, state, vis.AnimTime);
                    bool wpVis = wpTex is not null;
                    if (vis.WeaponSprite.Visible != wpVis) vis.WeaponSprite.Visible = wpVis;
                    if (wpTex is not null && wpSheet is not null)
                    {
                        if (!ReferenceEquals(wpTex, vis.LastWeaponTex))
                        {
                            vis.LastWeaponTex = wpTex;
                            vis.WeaponSprite.Texture = wpTex;
                        }
                        vis.WeaponSprite.Scale = vis.BodySprite.Scale * (bodySheet.FrameHeight / Math.Max(1f, wpSheet.FrameHeight));
                        vis.WeaponSprite.Offset = new Vector2(0, (0.5f - wpSheet.AnchorY) * wpSheet.FrameHeight);
                        if (vis.WeaponSprite.Position != vis.BodySprite.Position) vis.WeaponSprite.Position = vis.BodySprite.Position;
                    }
                }
                else if (vis.WeaponSprite.Visible) vis.WeaponSprite.Visible = false;

                if (!string.IsNullOrEmpty(vis.CloakId) && !vis.HideCloak && !vis.IsDead)
                {
                    int cloakZ = dir is 3 or 4 or 5 ? 1 : -1;
                    if (cloakZ != vis.LastCloakZ)
                    {
                        vis.LastCloakZ = cloakZ;
                        vis.CloakSprite.ZIndex = cloakZ;
                    }

                    var clkSheet = IsoAssetRegistry.Shared.GetCloakSheet(vis.CloakId, vis.Faction);
                    var clkTex = clkSheet?.GetStateFrame(dir, state, vis.AnimTime);
                    bool clkVis = clkTex is not null;
                    if (vis.CloakSprite.Visible != clkVis) vis.CloakSprite.Visible = clkVis;
                    if (clkTex is not null && clkSheet is not null)
                    {
                        if (!ReferenceEquals(clkTex, vis.LastCloakTex))
                        {
                            vis.LastCloakTex = clkTex;
                            vis.CloakSprite.Texture = clkTex;
                        }
                        vis.CloakSprite.Scale = vis.BodySprite.Scale * (bodySheet.FrameHeight / Math.Max(1f, clkSheet.FrameHeight));
                        vis.CloakSprite.Offset = new Vector2(0, (0.5f - clkSheet.AnchorY) * clkSheet.FrameHeight);
                        if (vis.CloakSprite.Position != vis.BodySprite.Position) vis.CloakSprite.Position = vis.BodySprite.Position;
                        var mod = GameDataCatalog.Shared.CloakDyes.TryGetValue(vis.CloakDye, out var cd) && vis.CloakDye != "default"
                            ? Colors.White.Lerp(Color.FromHtml(cd.Hex), 0.55f)
                            : Colors.White;
                        if (mod != vis.LastCloakModulate)
                        {
                            vis.LastCloakModulate = mod;
                            vis.CloakSprite.Modulate = mod;
                        }
                    }
                }
                else if (vis.CloakSprite.Visible) vis.CloakSprite.Visible = false;
            }
        }

        foreach (var m in Monsters.Values)
        {
            double dx = m.TargetX - m.X, dz = m.TargetZ - m.Z;
            double dist = Math.Sqrt(dx * dx + dz * dz);
            bool moving = (dist > 0.03 || nowSec < m.MovingUntilSec) && m.State != "dead";
            if (dist > 0.015 && m.State != "dead")
            {
                double step = Math.Min(dist, dist * (1.0 - Math.Exp(-11.0 * dt)));
                m.X += dx / dist * step;
                m.Z += dz / dist * step;
                if (dist > 0.04) m.Yaw = (float)Math.Atan2(dx, dz);
            }
            else { m.X = m.TargetX; m.Z = m.TargetZ; }

            var prevScr = m.ScreenPos;
            var scr = IsoMapRenderer.ToIso(m.X, m.Z);
            if ((scr - prevScr).LengthSquared() > 0.04f)
            {
                shadowDirty = true;
                overlayDirty = true;
            }
            m.ScreenPos = scr;
            m.Root.Position = scr;
            bool inView = paddedView.HasPoint(scr);
            if (inView != m.InView)
            {
                shadowDirty = true;
                overlayDirty = true;
            }
            m.InView = inView;
            if (m.Root.Visible != inView) m.Root.Visible = inView;
            if (!inView) continue;

            float bridgeLift = ComputeBridgeArchLiftPx(m.X, m.Z, bridges);
            var sheet = IsoAssetRegistry.Shared.GetMonsterSheet(m.TemplateId);
            if (sheet is not null)
            {
                string stKey = m.State == "dead" ? "death" : nowSec < m.AttackUntilSec ? "attack" : moving ? "run" : "idle";
                if (stKey != m.LastSpriteState)
                {
                    m.LastSpriteState = stKey;
                    m.AnimTime = 0;
                }
                float fps = sheet.States.TryGetValue(stKey, out var sp) ? sp.Fps : 5f;
                m.AnimTime += dt * fps;
                int dir = IsoProjection.WorldYawToIsoDir(m.Yaw);
                var tex = sheet.GetStateFrame(dir, stKey, m.AnimTime);
                if (!ReferenceEquals(tex, m.LastTex))
                {
                    m.LastTex = tex;
                    m.Sprite.Texture = tex;
                }
                float sc = (m.IsBoss ? 1.35f : 0.9f) * m.Scale * (120f / Math.Max(1f, sheet.StandingHeightPx));
                var scaleVec = Vector2.One * sc;
                if (scaleVec != m.LastScale)
                {
                    m.LastScale = scaleVec;
                    m.Sprite.Scale = scaleVec;
                }
                var offsetVec = new Vector2(0, (0.5f - sheet.AnchorY) * sheet.FrameHeight);
                if (offsetVec != m.LastOffset)
                {
                    m.LastOffset = offsetVec;
                    m.Sprite.Offset = offsetVec;
                }
                var mPos = new Vector2(0, -bridgeLift);
                if (m.Sprite.Position != mPos) m.Sprite.Position = mPos;
            }
            else if (IsoAssetRegistry.Shared.MonsterDefs.TryGetValue(m.TemplateId, out var md))
            {
                var tex = IsoAssetRegistry.Shared.GetTexture(md.ImagePath);
                if (!ReferenceEquals(tex, m.LastTex))
                {
                    m.LastTex = tex;
                    m.Sprite.Texture = tex;
                }
                var scaleVec = Vector2.One * (m.IsBoss ? 1.35f : 0.95f) * m.Scale;
                if (scaleVec != m.LastScale)
                {
                    m.LastScale = scaleVec;
                    m.Sprite.Scale = scaleVec;
                }
                float bob = moving ? MathF.Abs(MathF.Sin((float)nowSec * 9f + m.NetId)) * -4f : 0f;
                Vector2 lungeVec = Vector2.Zero;
                if (nowSec < m.AttackUntilSec)
                {
                    float p = Math.Clamp((float)((nowSec - m.AttackStartedSec) / 0.52), 0f, 1f);
                    float lunge = MathF.Sin(p * MathF.PI) * 14f;
                    var isoDir = IsoMapRenderer.ToIso(Math.Sin(m.Yaw), Math.Cos(m.Yaw));
                    if (isoDir.LengthSquared() > 1e-4f)
                        lungeVec = isoDir.Normalized() * lunge;
                }
                m.Sprite.Position = lungeVec + new Vector2(0, bob - bridgeLift);
            }
            bool hitFlash = nowSec < m.HitFlashUntilSec;
            if (m.LastThreatSelfLv != selfLevel)
            {
                m.LastThreatSelfLv = selfLevel;
                overlayDirty = true;
                if (m.IsBoss)
                {
                    m.DisplayName = $"★ Lv.{m.Level} {m.BaseName}";
                    m.NameColor = WuxiaTheme.GoldSoft;
                }
                else if (m.Level - selfLevel > GameConstants.ZeroRewardLevelDelta)
                {
                    m.DisplayName = $"[险] Lv.{m.Level} {m.BaseName}";
                    m.NameColor = Color.FromHtml("#ff6b6b");
                }
                else if (m.Level - selfLevel >= GameConstants.UnderlevelSuppressionStartDelta)
                {
                    m.DisplayName = $"Lv.{m.Level} {m.BaseName}";
                    m.NameColor = Color.FromHtml("#fb923c");
                }
                else if (selfLevel - m.Level > GameConstants.ZeroRewardLevelDelta)
                {
                    m.DisplayName = $"Lv.{m.Level} {m.BaseName}";
                    m.NameColor = Color.FromHtml("#9ca3af");
                }
                else
                {
                    m.DisplayName = $"Lv.{m.Level} {m.BaseName}";
                    m.NameColor = Colors.White;
                }
            }
            if (m.State != m.LastAnimState)
            {
                m.StateChangedAtSec = nowSec;
                m.LastAnimState = m.State;
                overlayDirty = true;
                if (m.IsBoss) shadowDirty = true;
            }
            float desiredAlpha;
            if (m.State == "dead")
            {
                double elapsed = nowSec - m.StateChangedAtSec;
                desiredAlpha = elapsed < 0.9 ? 0.85f : Math.Clamp(0.85f - (float)((elapsed - 0.9) / 0.6) * 0.75f, 0.10f, 0.85f);
            }
            else if (nowSec - m.StateChangedAtSec < 0.45)
            {
                desiredAlpha = Math.Clamp((float)((nowSec - m.StateChangedAtSec) / 0.45), 0.15f, 1f);
            }
            else
            {
                desiredAlpha = 1f;
            }
            if (hitFlash != m.LastHitFlash || MathF.Abs(desiredAlpha - m.LastDeadAlpha) > 0.01f)
            {
                m.LastHitFlash = hitFlash;
                m.LastDeadAlpha = desiredAlpha;
                var baseCol = hitFlash ? ColHitFlash : Colors.White;
                m.Sprite.Modulate = new Color(baseCol.R, baseCol.G, baseCol.B, desiredAlpha);
            }
        }

        _npcAnimAccum += dt;
        bool updateNpcAnim = _npcAnimAccum >= 1f / 15f;
        if (updateNpcAnim) _npcAnimAccum = 0f;
        foreach (var npc in Npcs.Values)
        {
            bool inView = paddedView.HasPoint(npc.ScreenPos);
            if (inView != npc.InView)
            {
                shadowDirty = true;
                overlayDirty = true;
            }
            npc.InView = inView;
            if (npc.Root.Visible != inView) npc.Root.Visible = inView;
            if (!inView || !updateNpcAnim) continue;
            npc.Sprite.Scale = new Vector2(npc.Sprite.Scale.X, Math.Abs(npc.Sprite.Scale.X) * (1f + MathF.Sin((float)nowSec * 2.4f + (float)npc.Def.X * 0.2f) * 0.015f));
            if (npc.QuestIcon.Visible)
                npc.QuestIcon.Position = new Vector2(0, -132f + MathF.Sin((float)nowSec * 3.5f) * 3f);
        }

        bool anyLootInView = false;
        foreach (var l in Loots.Values)
        {
            bool inView = paddedView.HasPoint(l.ScreenPos);
            if (inView != l.InView) overlayDirty = true;
            l.InView = inView;
            if (inView) anyLootInView = true;
        }
        if (anyLootInView && nowSec - _lastLootBobRedrawSec >= 0.05)
        {
            _lastLootBobRedrawSec = nowSec;
            overlayDirty = true;
        }

        _overlayBatch.NowSec = nowSec;
        if (shadowDirty) _shadowBatch.QueueRedraw();
        if (overlayDirty) _overlayBatch.QueueRedraw();
    }

    public (string Kind, string Id)? PickAt(Vector2 worldIsoPos, IReadOnlyList<IsoGameObjectSpec>? waypoints = null)
    {
        foreach (var l in Loots.Values)
            if (l.InView && l.ScreenPos.DistanceTo(worldIsoPos) <= 28f) return ("loot", l.Id);
        foreach (var n in Npcs.Values)
            if (n.InView && (n.ScreenPos + new Vector2(0, -40)).DistanceTo(worldIsoPos) <= 44f) return ("npc", n.Def.Id);
        foreach (var m in Monsters.Values)
            if (m.InView && m.State != "dead" && m.Hp > 0 && (m.ScreenPos + new Vector2(0, -34)).DistanceTo(worldIsoPos) <= (m.IsBoss ? 64f : 42f))
                return ("monster", m.Id);
        foreach (var p in Players.Values)
        {
            if (!p.IsLocal && p.InView && (p.ScreenPos + new Vector2(0, -42)).DistanceTo(worldIsoPos) <= 38f)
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
}
