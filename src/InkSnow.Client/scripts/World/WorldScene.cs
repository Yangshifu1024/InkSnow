using Godot;
using InkSnow.Client.Net;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;
using LiteNetLib;

namespace InkSnow.Client.World;

public sealed partial class WorldScene : Node2D
{
    public event Action<string?, string?>? OnTargetChanged; // (kind, id)
    public event Action<float, float, int>? OnHudMetrics; // (x, z, fps)
    public event Action<string>? OnWaypointInteract;
    public event Action<string, string>? OnClientNotice; // (level, msg)

    private sealed record PursueRequest(string TargetType, string TargetId, string SkillId, double Range);

    private readonly GameClientSession _session;
    public IsoMapRenderer MapRenderer { get; private set; } = null!;
    public IsoEntityLayer EntityLayer { get; private set; } = null!;
    public IsoVfxLayer VfxLayer { get; private set; } = null!;
    public Camera2D Camera { get; private set; } = null!;

    public (string Kind, string Id)? SelectedTarget { get; private set; }
    public List<IsoWorldPoint> Waypoints { get; } = [];
    public int FpsCapMode { get; private set; } = 120; // 120, 0 (native), 60
    public bool IsPursuingOrAutoAttacking => _pursueRequest is not null || _autoAttackTarget is not null;

    private const double AutoAttackSwingIntervalSec = 0.65;

    private double _camX, _camZ, _zoom = 0.72, _targetZoom = 0.72;
    private double _localX, _localZ, _serverX, _serverZ;
    private bool _hasInitPos, _wasMoving, _lastSentMoving, _activeStopReconcile;
    private bool _isRightGroundHeld;
    private double _lastHoldPickSec, _lastHoverPickSec;
    private float _lastSentDx, _lastSentDz;
    private double _stoppedAtSec, _lastMoveSentSec, _hudEmitAccum;
    private double _fpsAccum;
    private int _fpsFrames, _measuredFps = 60;
    private int _moveSeq;
    private string? _pendingNpcId, _pendingLootId, _pendingWaypointId;
    private double _onArriveStopDist = 0.6;
    private PursueRequest? _pursueRequest;
    private string? _autoAttackTarget;
    private double _lastAutoSwingSec;
    private readonly Dictionary<string, double> _pendingSkillCdUntil = new(StringComparer.Ordinal);
    private double _nowSec;

    public WorldScene(GameClientSession session)
    {
        _session = session;
    }

    public override void _Ready()
    {
        Engine.MaxFps = FpsCapMode;
        MapRenderer = new IsoMapRenderer { Name = "MapRenderer" };
        AddChild(MapRenderer);
        EntityLayer = new IsoEntityLayer(MapRenderer.WorldSortableLayer);
        VfxLayer = new IsoVfxLayer(MapRenderer.VfxLayer);

        Camera = new Camera2D { PositionSmoothingEnabled = false, Zoom = Vector2.One * (float)_zoom };
        AddChild(Camera);
        Camera.MakeCurrent();

        _session.OnCombatEvent += HandleCombatEvent;
        _session.OnMapTransfer += HandleMapTransfer;
        LoadMap(_session.CurrentMapId);
    }

    public override void _Notification(int what)
    {
        if (what == NotificationApplicationFocusOut)
            _isRightGroundHeld = false;
    }

    public void LoadMap(string mapId)
    {
        Waypoints.Clear();
        SelectedTarget = null;
        _hasInitPos = false;
        _pendingNpcId = null;
        _pendingLootId = null;
        _pendingWaypointId = null;
        _pursueRequest = null;
        _autoAttackTarget = null;
        _isRightGroundHeld = false;
        _pendingSkillCdUntil.Clear();
        EntityLayer.ClearAll();
        MapRenderer.LoadMap(mapId);
        EntityLayer.BuildNpcs(mapId);
        if (GameDataCatalog.Shared.Maps.TryGetValue(mapId, out var cfg))
        {
            _localX = _camX = _serverX = cfg.SpawnPoint.X;
            _localZ = _camZ = _serverZ = cfg.SpawnPoint.Z;
            Camera.Position = IsoMapRenderer.ToIso(_camX, _camZ);
        }
    }

    public (double X, double Z) GetSelfPosition() => (_localX, _localZ);

    public string? GetNearestLootId(double maxDist = 8.0)
    {
        string? bestId = null;
        double bestDist = maxDist;
        foreach (var l in EntityLayer.Loots.Values)
        {
            double d = IsoProjection.Distance2D(_localX, _localZ, l.X, l.Z);
            if (d <= bestDist) { bestDist = d; bestId = l.Id; }
        }
        return bestId;
    }

    public int CycleFpsCap()
    {
        FpsCapMode = FpsCapMode == 120 ? 0 : FpsCapMode == 0 ? 60 : 120;
        Engine.MaxFps = FpsCapMode;
        return FpsCapMode;
    }

    public void MoveToWorld(double wx, double wz, bool keepTarget = true)
    {
        var self = _session.Self.Value;
        if (self is not null && (self.Hp <= 0 || self.Stall is not null)) return;
        _pendingNpcId = null;
        _pendingLootId = null;
        _pendingWaypointId = null;
        _pursueRequest = null;
        _autoAttackTarget = null;
        _onArriveStopDist = 0.6;
        if (!keepTarget)
        {
            SelectedTarget = null;
            OnTargetChanged?.Invoke(null, null);
        }
        var clamped = MapCollision.ClampToMap(MapRenderer.CurrentMapId, wx, wz, 2);
        if (MapRenderer.NavGrid is not null)
        {
            var path = MapRenderer.NavGrid.FindPath(_localX, _localZ, clamped.X, clamped.Z);
            Waypoints.Clear();
            if (path.Count > 0) Waypoints.AddRange(path);
            else Waypoints.Add(clamped);
        }
        else
        {
            Waypoints.Clear();
            Waypoints.Add(clamped);
        }
        MapRenderer.SpawnClickRipple(clamped.X, clamped.Z);
    }

    public void NavigateToNpc(string npcId)
    {
        if (!GameDataCatalog.Shared.NpcsById.TryGetValue(npcId, out var npc)) return;
        if (IsoProjection.Distance2D(_localX, _localZ, npc.X, npc.Z) <= 5.2)
        {
            _session.Send(PacketType.InteractNpc, new StringIdPacket { Id = npcId });
            return;
        }
        MoveToWorld(npc.X, npc.Z);
        _pendingNpcId = npcId;
        _onArriveStopDist = 3.2;
    }

    public void PickupNearestLoot()
    {
        var lootId = GetNearestLootId(8.0);
        _session.Send(PacketType.PickupLoot, new StringIdPacket { Id = lootId ?? "" });
    }

    public void InteractOrBasicAttack()
    {
        if (SelectedTarget is { Kind: "npc" } st)
        {
            NavigateToNpc(st.Id);
            return;
        }
        var self = _session.Self.Value;
        var basicId = self is not null && GameDataCatalog.Shared.SkillOrderBySect.TryGetValue(self.Sect, out var ord)
            ? ord.FirstOrDefault()
            : "blade_putong_zhanji";
        if (!string.IsNullOrEmpty(basicId)) CastSkill(basicId);
    }

    public void CancelMovementForRecall()
    {
        Waypoints.Clear();
        _pursueRequest = null;
        _autoAttackTarget = null;
        _pendingNpcId = null;
        _pendingLootId = null;
        _pendingWaypointId = null;
    }

    public void ClearTargetAndActions()
    {
        SelectedTarget = null;
        _pursueRequest = null;
        _autoAttackTarget = null;
        _pendingLootId = null;
        _pendingNpcId = null;
        _pendingWaypointId = null;
        OnTargetChanged?.Invoke(null, null);
    }

    public void CycleTabTarget(double maxDist = 45.0)
    {
        var candidates = EntityLayer.Monsters.Values
            .Where(m => m.State != "dead" && m.Hp > 0)
            .Select(m => (m.Id, Dist: IsoProjection.Distance2D(_localX, _localZ, m.X, m.Z)))
            .Where(x => x.Dist <= maxDist)
            .OrderBy(x => x.Dist)
            .ThenBy(x => x.Id, StringComparer.Ordinal)
            .ToList();
        if (candidates.Count == 0) return;

        string? curId = SelectedTarget is { Kind: "monster" } st ? st.Id : null;
        string nextId = candidates[0].Id;
        if (curId is not null)
        {
            int idx = candidates.FindIndex(c => c.Id == curId);
            if (idx >= 0) nextId = candidates[(idx + 1) % candidates.Count].Id;
        }
        SelectedTarget = ("monster", nextId);
        OnTargetChanged?.Invoke("monster", nextId);
    }

    public void CastSkill(string skillId)
    {
        var self = _session.Self.Value;
        if (self is null || self.Hp <= 0 || self.Stall is not null) return;
        if (!GameDataCatalog.Shared.Skills.TryGetValue(skillId, out var sk)) return;

        bool isSelfAoeOrBuff = GameDataCatalog.Shared.SelfCenteredAoeSkillIds.Contains(skillId)
            || (sk.HealSelfPct ?? 0) > 0
            || (sk.ShieldMaxHpPct ?? 0) > 0;

        string targetType = "monster";
        string targetId = "";
        if (SelectedTarget is { Kind: "monster" } sm && EntityLayer.Monsters.TryGetValue(sm.Id, out var mon) && mon.State != "dead" && mon.Hp > 0)
        {
            targetType = "monster";
            targetId = mon.Id;
        }
        else if (SelectedTarget is { Kind: "player" } sp)
        {
            var (allowed, reason) = CheckCanAttackPlayer(sp.Id);
            if (!allowed && !isSelfAoeOrBuff)
            {
                OnClientNotice?.Invoke("error", reason);
                return;
            }
            if (allowed) { targetType = "player"; targetId = sp.Id; }
        }

        if (isSelfAoeOrBuff)
        {
            SendAttackNow(targetType, targetId, skillId);
            return;
        }

        if (string.IsNullOrEmpty(targetId))
        {
            var nearest = EntityLayer.Monsters.Values
                .Where(m => m.State != "dead" && m.Hp > 0)
                .Select(m => (m.Id, Dist: IsoProjection.Distance2D(_localX, _localZ, m.X, m.Z)))
                .Where(x => x.Dist <= 45.0)
                .OrderBy(x => x.Dist)
                .FirstOrDefault();
            if (string.IsNullOrEmpty(nearest.Id))
            {
                OnClientNotice?.Invoke("info", "附近暂无可攻击目标");
                return;
            }
            SelectedTarget = ("monster", nearest.Id);
            targetType = "monster";
            targetId = nearest.Id;
            OnTargetChanged?.Invoke("monster", nearest.Id);
        }

        Waypoints.Clear();
        _pendingNpcId = null;
        _pendingLootId = null;
        _pendingWaypointId = null;
        _pursueRequest = new PursueRequest(targetType, targetId, skillId, Math.Max(2.5, sk.Range));
    }

    public void TriggerWorldClickForTest(MouseButton button, Vector2 worldIso)
    {
        HandleWorldMouseDown(button, worldIso);
        if (button == MouseButton.Right) _isRightGroundHeld = false;
    }

    private (bool Allowed, string Reason) CheckCanAttackPlayer(string targetCharId)
    {
        var self = _session.Self.Value;
        if (self is null) return (false, "角色未就绪");
        if (!EntityLayer.Players.TryGetValue(targetCharId, out var tp)) return (false, "目标已离开");
        if (GameDataCatalog.Shared.Maps.TryGetValue(MapRenderer.CurrentMapId, out var cfg))
        {
            if (!cfg.PkAllowed) return (false, "当前区域禁止 PK");
            if (IsoProjection.Distance2D(_localX, _localZ, cfg.SafeZone.X, cfg.SafeZone.Z) <= cfg.SafeZone.Radius ||
                IsoProjection.Distance2D(tp.X, tp.Z, cfg.SafeZone.X, cfg.SafeZone.Z) <= cfg.SafeZone.Radius)
                return (false, "安全区内禁止 PK");
        }
        if (self.JobTier < 1 || tp.JobTier < 1) return (false, "需双方完成一转分宗方可切磋");
        if (self.Faction == tp.Faction) return (false, "同盟侠客无法互相攻击");
        if (self.Party?.Members.Any(m => m.CharacterId == targetCharId) == true) return (false, "同队成员无法互相攻击");
        if (!self.PkMode) return (false, "请先开启 PK 模式");
        return (true, "");
    }

    private void SendAttackNow(string targetType, string targetId, string skillId)
    {
        var self = _session.Self.Value;
        if (self is not null && EntityLayer.Players.TryGetValue(self.Id, out var lp))
            lp.SlashUntilSec = _nowSec + 0.45;
        if (GameDataCatalog.Shared.Skills.TryGetValue(skillId, out var sk))
            _pendingSkillCdUntil[skillId] = _nowSec + Math.Max(0.6, sk.CooldownSec + 0.06);
        _session.Send(PacketType.AttackRequest, new AttackRequestPacket
        {
            TargetType = targetType,
            TargetId = targetId,
            SkillId = skillId,
        });
    }

    private void HandleWorldMouseDown(MouseButton button, Vector2 worldIso)
    {
        var picked = EntityLayer.PickAt(worldIso, MapRenderer.CurrentMapData?.GameObjects);
        if (button == MouseButton.Left)
        {
            // Legacy rule: Left click ONLY selects NPC / alive monster / player / stall. Ground is no-op (sticky target).
            if (picked is { } hit && hit.Kind is "npc" or "monster" or "player" or "stall")
            {
                var normKind = hit.Kind == "stall" ? "player" : hit.Kind;
                SelectedTarget = (normKind, hit.Id);
                OnTargetChanged?.Invoke(normKind, hit.Id);
            }
            return;
        }

        if (button == MouseButton.Right)
        {
            if (picked is null)
            {
                _isRightGroundHeld = true;
                _lastHoldPickSec = _nowSec;
                var w = IsoProjection.IsoScreenToWorld(worldIso.X, worldIso.Y);
                MoveToWorld(w.X, w.Z);
                return;
            }
            var hit = picked.Value;
            switch (hit.Kind)
            {
                case "npc":
                    SelectedTarget = ("npc", hit.Id);
                    OnTargetChanged?.Invoke("npc", hit.Id);
                    NavigateToNpc(hit.Id);
                    break;
                case "loot":
                    if (EntityLayer.Loots.TryGetValue(hit.Id, out var loot))
                    {
                        if (IsoProjection.Distance2D(_localX, _localZ, loot.X, loot.Z) <= 4.5)
                            _session.Send(PacketType.PickupLoot, new StringIdPacket { Id = hit.Id });
                        else
                        {
                            MoveToWorld(loot.X, loot.Z);
                            _pendingLootId = hit.Id;
                            _onArriveStopDist = 2.0;
                        }
                    }
                    break;
                case "waypoint":
                    var wp = MapRenderer.CurrentMapData?.GameObjects.FirstOrDefault(g => g.Id == hit.Id);
                    if (wp is not null)
                    {
                        if (IsoProjection.Distance2D(_localX, _localZ, wp.X, wp.Z) <= 5.2)
                            OnWaypointInteract?.Invoke(wp.Id);
                        else
                        {
                            MoveToWorld(wp.X, wp.Z);
                            _pendingWaypointId = wp.Id;
                            _onArriveStopDist = 3.8;
                            MapRenderer.SpawnClickRipple(wp.X, wp.Z, Color.FromHtml("#38bdf8"));
                        }
                    }
                    break;
                case "stall":
                    SelectedTarget = ("player", hit.Id);
                    OnTargetChanged?.Invoke("player", hit.Id);
                    _session.Send(PacketType.InspectStall, new StringIdPacket { Id = hit.Id });
                    break;
                case "monster":
                    if (EntityLayer.Monsters.TryGetValue(hit.Id, out var m) && m.State != "dead" && m.Hp > 0)
                    {
                        SelectedTarget = ("monster", hit.Id);
                        OnTargetChanged?.Invoke("monster", hit.Id);
                        bool switched = _autoAttackTarget != hit.Id;
                        Waypoints.Clear();
                        _pendingNpcId = null;
                        _pendingLootId = null;
                        _pendingWaypointId = null;
                        _pursueRequest = null;
                        _autoAttackTarget = hit.Id;
                        if (switched) _lastAutoSwingSec = 0;
                    }
                    else
                    {
                        var w = IsoProjection.IsoScreenToWorld(worldIso.X, worldIso.Y);
                        MoveToWorld(w.X, w.Z);
                    }
                    break;
                case "player":
                    SelectedTarget = ("player", hit.Id);
                    OnTargetChanged?.Invoke("player", hit.Id);
                    var (allowed, reason) = CheckCanAttackPlayer(hit.Id);
                    if (!allowed)
                    {
                        OnClientNotice?.Invoke("error", reason);
                        return;
                    }
                    Waypoints.Clear();
                    _pendingNpcId = null;
                    _pendingLootId = null;
                    _pendingWaypointId = null;
                    _autoAttackTarget = null;
                    var self = _session.Self.Value;
                    var basicId = self is not null && GameDataCatalog.Shared.SkillOrderBySect.TryGetValue(self.Sect, out var o) ? o[0] : "blade_putong_zhanji";
                    double range = GameDataCatalog.Shared.Skills.TryGetValue(basicId, out var bsk) ? bsk.Range : 3.2;
                    _pursueRequest = new PursueRequest("player", hit.Id, basicId, range);
                    break;
            }
        }
    }

    public override void _UnhandledInput(InputEvent @event)
    {
        if (@event is InputEventMouseButton mb)
        {
            if (mb.ButtonIndex == MouseButton.Right && !mb.Pressed)
            {
                _isRightGroundHeld = false;
                return;
            }
            if (!mb.Pressed) return;
            if (mb.ButtonIndex == MouseButton.WheelUp)
                _targetZoom = Math.Clamp(_targetZoom * 1.1, 0.55, 1.80);
            else if (mb.ButtonIndex == MouseButton.WheelDown)
                _targetZoom = Math.Clamp(_targetZoom / 1.1, 0.55, 1.80);
            else if (mb.ButtonIndex is MouseButton.Left or MouseButton.Right)
                HandleWorldMouseDown(mb.ButtonIndex, GetGlobalMousePosition());
        }
        else if (@event is InputEventMouseMotion)
        {
            if (_isRightGroundHeld)
            {
                if (_nowSec - _lastHoldPickSec >= 0.11)
                {
                    _lastHoldPickSec = _nowSec;
                    var iso = GetGlobalMousePosition();
                    var w = IsoProjection.IsoScreenToWorld(iso.X, iso.Y);
                    MoveToWorld(w.X, w.Z);
                }
                return;
            }
            if (_nowSec - _lastHoverPickSec >= 0.032)
            {
                _lastHoverPickSec = _nowSec;
                var picked = EntityLayer.PickAt(GetGlobalMousePosition(), MapRenderer.CurrentMapData?.GameObjects);
                var shape = picked?.Kind switch
                {
                    "monster" => DisplayServer.CursorShape.Cross,
                    "player" when picked.HasValue && CheckCanAttackPlayer(picked.Value.Id).Allowed => DisplayServer.CursorShape.Cross,
                    "npc" or "loot" or "waypoint" or "stall" => DisplayServer.CursorShape.PointingHand,
                    _ => DisplayServer.CursorShape.Arrow,
                };
                DisplayServer.CursorSetShape(shape);
            }
        }
    }

    private string? SelectNextAutoAttackSkill(PlayerSelfSnapshot self)
    {
        var cat = GameDataCatalog.Shared;
        long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (var skId in self.Hotbar.Slots)
        {
            if (string.IsNullOrEmpty(skId) || !cat.Skills.TryGetValue(skId, out var sk)) continue;
            if (sk.IsToggle || sk.IsBurst || self.Level < sk.UnlockLevel || self.JobTier < sk.RequiredJobTier) continue;
            if (self.Mp < sk.MpCost) continue;
            if (self.Cooldowns.TryGetValue(skId, out var cdEnd) && cdEnd > nowMs + 40) continue;
            if (_pendingSkillCdUntil.TryGetValue(skId, out var pEnd) && pEnd > _nowSec) continue;
            return skId;
        }
        return cat.SkillOrderBySect.TryGetValue(self.Sect, out var ord) ? ord.FirstOrDefault() : "blade_putong_zhanji";
    }

    public override void _Process(double delta)
    {
        float dt = (float)Math.Clamp(delta, 0.001, 0.05);
        _nowSec += dt;

        _fpsFrames++;
        _fpsAccum += delta;
        if (_fpsAccum >= 0.5)
        {
            _measuredFps = Math.Max(1, (int)Math.Round(_fpsFrames / _fpsAccum));
            _fpsFrames = 0;
            _fpsAccum = 0;
        }

        var self = _session.Self.Value;
        var snap = _session.LatestSnapshot.Value;
        if (self is not null && snap is not null)
        {
            if (snap.MapId != MapRenderer.CurrentMapId) LoadMap(snap.MapId);
            EntityLayer.SyncSnapshot(self.Id, snap.Players, snap.Monsters, snap.Loots);
            EntityLayer.UpdateNpcQuestMarks(self.Quests);

            var serverMe = snap.Players.FirstOrDefault(p => p.CharId == self.Id);
            if (serverMe is not null)
            {
                _serverX = serverMe.X;
                _serverZ = serverMe.Z;
                if (!_hasInitPos || IsoProjection.Distance2D(_localX, _localZ, _serverX, _serverZ) > 10.0)
                {
                    _hasInitPos = true;
                    _localX = _camX = _serverX;
                    _localZ = _camZ = _serverZ;
                }
            }
        }

        double moveSpeed = self?.Stats.MoveSpeed ?? GameConstants.BaseMoveSpeed;
        float inputSx = 0, inputSy = 0;
        if (Input.IsKeyPressed(Key.A) || Input.IsKeyPressed(Key.Left)) inputSx -= 1;
        if (Input.IsKeyPressed(Key.D) || Input.IsKeyPressed(Key.Right)) inputSx += 1;
        if (Input.IsKeyPressed(Key.W) || Input.IsKeyPressed(Key.Up)) inputSy -= 1;
        if (Input.IsKeyPressed(Key.S) || Input.IsKeyPressed(Key.Down)) inputSy += 1;

        double mdx = 0, mdz = 0;
        double customStep = -1;
        bool isTyping = GetViewport().GuiGetFocusOwner() is LineEdit or TextEdit;
        bool canAct = self is not null && self.Hp > 0 && self.Stall is null;

        if (!isTyping && (Math.Abs(inputSx) > 0.01f || Math.Abs(inputSy) > 0.01f))
        {
            Waypoints.Clear();
            _pendingNpcId = null;
            _pendingLootId = null;
            _pendingWaypointId = null;
            _pursueRequest = null;
            _autoAttackTarget = null;
            var dirW = IsoProjection.IsoScreenDirToWorld(inputSx, inputSy);
            mdx = dirW.X; mdz = dirW.Z;
        }
        else if (_pursueRequest is { } req && canAct)
        {
            double? tx = null, tz = null;
            if (req.TargetType == "monster" && EntityLayer.Monsters.TryGetValue(req.TargetId, out var pm) && pm.State != "dead" && pm.Hp > 0)
            { tx = pm.X; tz = pm.Z; }
            else if (req.TargetType == "player" && EntityLayer.Players.TryGetValue(req.TargetId, out var pp))
            { tx = pp.X; tz = pp.Z; }

            if (!tx.HasValue || !tz.HasValue)
            {
                _pursueRequest = null;
            }
            else if (req.TargetType == "player" && !CheckCanAttackPlayer(req.TargetId).Allowed)
            {
                OnClientNotice?.Invoke("error", CheckCanAttackPlayer(req.TargetId).Reason);
                _pursueRequest = null;
            }
            else
            {
                double dx = tx.Value - _localX, dz = tz.Value - _localZ;
                double dist = Math.Sqrt(dx * dx + dz * dz);
                if (dist <= req.Range)
                {
                    SendAttackNow(req.TargetType, req.TargetId, req.SkillId);
                    if (req.TargetType == "monster")
                    {
                        _autoAttackTarget = req.TargetId;
                        _lastAutoSwingSec = _nowSec;
                    }
                    _pursueRequest = null;
                }
                else if (dist > 0.001)
                {
                    mdx = dx / dist;
                    mdz = dz / dist;
                    customStep = Math.Min(Math.Max(0, dist - Math.Max(0.5, req.Range * 0.8)), moveSpeed * dt);
                }
            }
        }
        else if (Waypoints.Count > 0 && canAct)
        {
            var wp = Waypoints[0];
            double dx = wp.X - _localX, dz = wp.Z - _localZ;
            double d = Math.Sqrt(dx * dx + dz * dz);
            double stopDist = Waypoints.Count == 1 && (_pendingNpcId is not null || _pendingLootId is not null || _pendingWaypointId is not null) ? _onArriveStopDist : 0.45;
            if (d <= stopDist)
            {
                Waypoints.RemoveAt(0);
                if (Waypoints.Count == 0)
                {
                    if (_pendingNpcId is not null)
                    {
                        _session.Send(PacketType.InteractNpc, new StringIdPacket { Id = _pendingNpcId });
                        _pendingNpcId = null;
                    }
                    else if (_pendingLootId is not null)
                    {
                        _session.Send(PacketType.PickupLoot, new StringIdPacket { Id = _pendingLootId });
                        _pendingLootId = null;
                    }
                    else if (_pendingWaypointId is not null)
                    {
                        OnWaypointInteract?.Invoke(_pendingWaypointId);
                        _pendingWaypointId = null;
                    }
                }
            }
            else { mdx = dx / d; mdz = dz / d; }
        }
        else if (_autoAttackTarget is not null && canAct)
        {
            if (!EntityLayer.Monsters.TryGetValue(_autoAttackTarget, out var am) || am.State == "dead" || am.Hp <= 0)
            {
                _autoAttackTarget = null;
            }
            else
            {
                double dx = am.X - _localX, dz = am.Z - _localZ;
                double dist = Math.Sqrt(dx * dx + dz * dz);
                if (EntityLayer.Players.TryGetValue(self!.Id, out var lp))
                    lp.Yaw = (float)Math.Atan2(dx, dz);
                var nextSkId = SelectNextAutoAttackSkill(self!);
                double atkRange = !string.IsNullOrEmpty(nextSkId) && GameDataCatalog.Shared.Skills.TryGetValue(nextSkId, out var ask) ? ask.Range : 3.2;
                double chaseRange = Math.Max(1.8, atkRange - 0.25);
                if (dist > chaseRange && dist > 0.001)
                {
                    mdx = dx / dist;
                    mdz = dz / dist;
                    customStep = Math.Min(Math.Max(0, dist - Math.Max(1.5, atkRange - 0.4)), moveSpeed * dt);
                }
                if (dist <= atkRange && !string.IsNullOrEmpty(nextSkId) && _nowSec - _lastAutoSwingSec >= AutoAttackSwingIntervalSec)
                {
                    _lastAutoSwingSec = _nowSec;
                    SendAttackNow("monster", am.Id, nextSkId);
                }
            }
        }

        bool isMovingLocal = Math.Abs(mdx) > 0.01 || Math.Abs(mdz) > 0.01;
        if (_wasMoving && !isMovingLocal) _stoppedAtSec = _nowSec;
        _wasMoving = isMovingLocal;

        if (self is not null)
        {
            if (isMovingLocal && self.Stall is null)
            {
                double step = customStep >= 0 ? customStep : moveSpeed * dt;
                var moved = MapCollision.ResolveMapMovement(MapRenderer.CurrentMapId, _localX, _localZ, _localX + mdx * step, _localZ + mdz * step);
                _localX = moved.X;
                _localZ = moved.Z;
                if (EntityLayer.Players.TryGetValue(self.Id, out var lp))
                {
                    lp.X = _localX; lp.Z = _localZ;
                    lp.Yaw = (float)Math.Atan2(mdx, mdz);
                    lp.LocalMoving = true;
                }
            }
            else if (EntityLayer.Players.TryGetValue(self.Id, out var lp))
            {
                var rec = LocalReconciliation.StepLocalPlayerReconciliation(
                    _localX, _localZ, _serverX, _serverZ, dt, false, (_nowSec - _stoppedAtSec) * 1000.0, _activeStopReconcile);
                _localX = rec.X; _localZ = rec.Z; _activeStopReconcile = rec.ActiveStopReconcile;
                lp.X = _localX; lp.Z = _localZ;
                lp.LocalMoving = false;
            }

            // Clear stale NPC target when walking >25m away
            if (SelectedTarget is { Kind: "npc" } ns && EntityLayer.Npcs.TryGetValue(ns.Id, out var npcV) &&
                IsoProjection.Distance2D(_localX, _localZ, npcV.Def.X, npcV.Def.Z) > 25.0)
            {
                SelectedTarget = null;
                OnTargetChanged?.Invoke(null, null);
            }

            // 20Hz UDP MoveInput sync
            if (isMovingLocal)
            {
                float fdx = (float)mdx, fdz = (float)mdz;
                bool dirChanged = _lastSentMoving && (fdx * _lastSentDx + fdz * _lastSentDz < 0.96f) && (_nowSec - _lastMoveSentSec >= 0.02);
                if (!_lastSentMoving || dirChanged || (_nowSec - _lastMoveSentSec >= 0.05))
                {
                    _lastMoveSentSec = _nowSec;
                    _lastSentMoving = true; _lastSentDx = fdx; _lastSentDz = fdz;
                    _session.Send(PacketType.MoveInput, new MoveInputPacket
                    {
                        Dx = fdx, Dz = fdz, Yaw = (float)Math.Atan2(mdx, mdz), Seq = ++_moveSeq,
                    }, DeliveryMethod.Sequenced);
                }
            }
            else if (_lastSentMoving)
            {
                _lastMoveSentSec = _nowSec;
                _lastSentMoving = false; _lastSentDx = 0; _lastSentDz = 0;
                _session.Send(PacketType.MoveInput, new MoveInputPacket
                {
                    Dx = 0, Dz = 0, Yaw = 0, Seq = ++_moveSeq,
                }, DeliveryMethod.Sequenced);
            }
        }

        // Smooth sub-pixel camera follow
        var camNext = LocalReconciliation.StepIsoCameraFollow(_camX, _camZ, _localX, _localZ, _zoom, dt, isMovingLocal || _activeStopReconcile);
        _camX = camNext.X; _camZ = camNext.Z;
        if (Math.Abs(_targetZoom - _zoom) > 0.0005) _zoom += (_targetZoom - _zoom) * (1.0 - Math.Exp(-12.0 * dt));
        else _zoom = _targetZoom;

        var camIso = IsoMapRenderer.ToIso(_camX, _camZ);
        Camera.Position = camIso;
        Camera.Zoom = Vector2.One * (float)_zoom;

        var vpSize = GetViewportRect().Size / (float)_zoom;
        var viewRect = new Rect2(camIso - vpSize * 0.5f, vpSize);

        var localIso = IsoMapRenderer.ToIso(_localX, _localZ);
        EntityLayer.Update(dt, _nowSec, viewRect, MapRenderer.Bridges);
        VfxLayer.Update(dt);
        MapRenderer.StepAnimations(dt, (float)_nowSec, localIso);
        MapRenderer.UpdateNavPath(Waypoints.Count > 0 ? localIso : null, Waypoints, (float)_nowSec);

        if (SelectedTarget is { } st)
        {
            if (st.Kind == "monster" && EntityLayer.Monsters.TryGetValue(st.Id, out var m) && m.State != "dead")
                MapRenderer.UpdateTargetRing(m.X, m.Z, m.IsBoss ? 44f : 26f, m.IsBoss ? Color.FromHtml("#fbbf24") : m.IsAggressive ? Color.FromHtml("#ef4444") : Color.FromHtml("#facc15"), (float)_nowSec);
            else if (st.Kind == "npc" && EntityLayer.Npcs.TryGetValue(st.Id, out var n))
                MapRenderer.UpdateTargetRing(n.Def.X, n.Def.Z, 26f, Color.FromHtml("#fde047"), (float)_nowSec);
            else if (st.Kind == "player" && EntityLayer.Players.TryGetValue(st.Id, out var p))
                MapRenderer.UpdateTargetRing(p.X, p.Z, 26f, Color.FromHtml("#38bdf8"), (float)_nowSec);
            else MapRenderer.UpdateTargetRing(null, null, 24f, Colors.Yellow, (float)_nowSec);
        }
        else MapRenderer.UpdateTargetRing(null, null, 24f, Colors.Yellow, (float)_nowSec);

        _hudEmitAccum += delta;
        if (_hudEmitAccum >= 0.12)
        {
            _hudEmitAccum = 0;
            OnHudMetrics?.Invoke((float)_localX, (float)_localZ, _measuredFps);
        }
    }

    private void HandleCombatEvent(CombatEventDto ev)
    {
        VfxLayer.SpawnCombatEvent(ev);
        if (ev.Kind == "damage" && !string.IsNullOrEmpty(ev.TargetId) && EntityLayer.Monsters.TryGetValue(ev.TargetId, out var m))
            m.HitFlashUntilSec = _nowSec + 0.16;
    }

    private void HandleMapTransfer(MapTransferPacket mt)
    {
        LoadMap(mt.TargetMapId);
        _localX = _camX = _serverX = mt.X;
        _localZ = _camZ = _serverZ = mt.Z;
        _hasInitPos = true;
        Camera.Position = IsoMapRenderer.ToIso(_camX, _camZ);
    }

    public override void _ExitTree()
    {
        _session.OnCombatEvent -= HandleCombatEvent;
        _session.OnMapTransfer -= HandleMapTransfer;
    }
}
