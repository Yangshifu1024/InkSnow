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

    private readonly GameClientSession _session;
    public IsoMapRenderer MapRenderer { get; private set; } = null!;
    public IsoEntityLayer EntityLayer { get; private set; } = null!;
    public IsoVfxLayer VfxLayer { get; private set; } = null!;
    public Camera2D Camera { get; private set; } = null!;

    public (string Kind, string Id)? SelectedTarget { get; private set; }
    public List<IsoWorldPoint> Waypoints { get; } = [];
    public int FpsCapMode { get; private set; } = 120; // 120, 0 (native), 60

    private double _camX, _camZ, _zoom = 1.05, _targetZoom = 1.05;
    private double _localX, _localZ, _serverX, _serverZ;
    private bool _hasInitPos, _wasMoving, _lastSentMoving, _activeStopReconcile;
    private float _lastSentDx, _lastSentDz;
    private double _stoppedAtSec, _lastMoveSentSec, _hudEmitAccum;
    private double _fpsAccum;
    private int _fpsFrames, _measuredFps = 60;
    private int _moveSeq;
    private string? _pendingNpcId, _pendingLootId;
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

    public void LoadMap(string mapId)
    {
        Waypoints.Clear();
        SelectedTarget = null;
        _hasInitPos = false;
        _pendingNpcId = null;
        _pendingLootId = null;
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

    public int CycleFpsCap()
    {
        FpsCapMode = FpsCapMode == 120 ? 0 : FpsCapMode == 0 ? 60 : 120;
        Engine.MaxFps = FpsCapMode;
        return FpsCapMode;
    }

    public void MoveToWorld(double wx, double wz)
    {
        _pendingNpcId = null;
        _pendingLootId = null;
        var clamped = MapCollision.ClampToMap(MapRenderer.CurrentMapId, wx, wz);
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
        MoveToWorld(npc.X, npc.Z);
        _pendingNpcId = npcId;
    }

    public void CastSkill(string skillId)
    {
        var self = _session.Self.Value;
        if (self is null) return;
        string targetType = "monster";
        string targetId = "";
        if (SelectedTarget is { } st)
        {
            if (st.Kind == "monster") { targetType = "monster"; targetId = st.Id; }
            else if (st.Kind == "player") { targetType = "player"; targetId = st.Id; }
        }
        else
        {
            var nearest = EntityLayer.Monsters.Values
                .Where(m => m.State != "dead")
                .OrderBy(m => IsoProjection.Distance2D(_localX, _localZ, m.X, m.Z))
                .FirstOrDefault();
            if (nearest is not null)
            {
                SelectedTarget = ("monster", nearest.Id);
                targetId = nearest.Id;
                OnTargetChanged?.Invoke("monster", nearest.Id);
            }
        }
        if (EntityLayer.Players.TryGetValue(self.Id, out var lp))
            lp.SlashUntilSec = _nowSec + 0.45;
        _session.Send(PacketType.AttackRequest, new AttackRequestPacket
        {
            TargetType = targetType,
            TargetId = targetId,
            SkillId = skillId,
        });
    }

    public override void _UnhandledInput(InputEvent @event)
    {
        if (@event is InputEventMouseButton mb && mb.Pressed)
        {
            if (mb.ButtonIndex == MouseButton.WheelUp)
            {
                _targetZoom = Math.Clamp(_targetZoom * 1.1, 0.55, 1.85);
            }
            else if (mb.ButtonIndex == MouseButton.WheelDown)
            {
                _targetZoom = Math.Clamp(_targetZoom / 1.1, 0.55, 1.85);
            }
            else if (mb.ButtonIndex == MouseButton.Left)
            {
                var worldIso = GetGlobalMousePosition();
                var picked = EntityLayer.PickAt(worldIso);
                if (picked is { } hit)
                {
                    SelectedTarget = hit;
                    OnTargetChanged?.Invoke(hit.Kind, hit.Id);
                    if (hit.Kind == "npc" && EntityLayer.Npcs.TryGetValue(hit.Id, out var npc))
                    {
                        if (IsoProjection.Distance2D(_localX, _localZ, npc.Def.X, npc.Def.Z) <= 6.5)
                            _session.Send(PacketType.InteractNpc, new StringIdPacket { Id = hit.Id });
                        else
                        {
                            MoveToWorld(npc.Def.X, npc.Def.Z);
                            _pendingNpcId = hit.Id;
                        }
                    }
                    else if (hit.Kind == "loot" && EntityLayer.Loots.TryGetValue(hit.Id, out var loot))
                    {
                        if (IsoProjection.Distance2D(_localX, _localZ, loot.X, loot.Z) <= 4.5)
                            _session.Send(PacketType.PickupLoot, new StringIdPacket { Id = hit.Id });
                        else
                        {
                            MoveToWorld(loot.X, loot.Z);
                            _pendingLootId = hit.Id;
                        }
                    }
                    else if (hit.Kind == "monster")
                    {
                        var basicId = _session.Self.Value is { } s && GameDataCatalog.Shared.SkillOrderBySect.TryGetValue(s.Sect, out var o) ? o[0] : "blade_putong_zhanji";
                        CastSkill(basicId);
                    }
                }
                else
                {
                    var w = IsoProjection.IsoScreenToWorld(worldIso.X, worldIso.Y);
                    MoveToWorld(w.X, w.Z);
                }
            }
        }
    }

    public override void _Process(double delta)
    {
        float dt = (float)Math.Clamp(delta, 0.001, 0.05);
        _nowSec += dt;

        // Rolling 500ms FPS counter
        _fpsFrames++;
        _fpsAccum += delta;
        if (_fpsAccum >= 0.5)
        {
            _measuredFps = Math.Max(1, (int)Math.Round(_fpsFrames / _fpsAccum));
            _fpsFrames = 0;
            _fpsAccum = 0;
        }

        // Sync snapshot from session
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
                if (!_hasInitPos)
                {
                    _hasInitPos = true;
                    _localX = _camX = _serverX;
                    _localZ = _camZ = _serverZ;
                }
                else if (IsoProjection.Distance2D(_localX, _localZ, _serverX, _serverZ) > 10.0)
                {
                    _localX = _camX = _serverX;
                    _localZ = _camZ = _serverZ;
                }
            }
        }

        // WASD / Arrow movement + Waypoint follow
        double moveSpeed = self?.Stats.MoveSpeed ?? GameConstants.BaseMoveSpeed;
        float inputSx = 0, inputSy = 0;
        if (Input.IsKeyPressed(Key.A) || Input.IsKeyPressed(Key.Left)) inputSx -= 1;
        if (Input.IsKeyPressed(Key.D) || Input.IsKeyPressed(Key.Right)) inputSx += 1;
        if (Input.IsKeyPressed(Key.W) || Input.IsKeyPressed(Key.Up)) inputSy -= 1;
        if (Input.IsKeyPressed(Key.S) || Input.IsKeyPressed(Key.Down)) inputSy += 1;

        double mdx = 0, mdz = 0;
        bool isTyping = GetViewport().GuiGetFocusOwner() is LineEdit or TextEdit;
        if (!isTyping && (Math.Abs(inputSx) > 0.01f || Math.Abs(inputSy) > 0.01f))
        {
            Waypoints.Clear();
            _pendingNpcId = null;
            _pendingLootId = null;
            var dirW = IsoProjection.IsoScreenDirToWorld(inputSx, inputSy);
            mdx = dirW.X; mdz = dirW.Z;
        }
        else if (Waypoints.Count > 0)
        {
            var wp = Waypoints[0];
            double dx = wp.X - _localX, dz = wp.Z - _localZ;
            double d = Math.Sqrt(dx * dx + dz * dz);
            double stopDist = Waypoints.Count == 1 && (_pendingNpcId is not null || _pendingLootId is not null) ? 2.8 : 0.6;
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
                }
            }
            else
            {
                mdx = dx / d;
                mdz = dz / d;
            }
        }

        bool isMovingLocal = Math.Abs(mdx) > 0.01 || Math.Abs(mdz) > 0.01;
        if (_wasMoving && !isMovingLocal) _stoppedAtSec = _nowSec;
        _wasMoving = isMovingLocal;

        if (self is not null && !self.Stats.Equals(null))
        {
            if (isMovingLocal && self.Stall is null)
            {
                var moved = MapCollision.ResolveMapMovement(MapRenderer.CurrentMapId, _localX, _localZ, _localX + mdx * moveSpeed * dt, _localZ + mdz * moveSpeed * dt);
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

        // Smooth sub-pixel camera follow (zero 1px integer rounding jitter!)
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
        EntityLayer.Update(dt, _nowSec, viewRect);
        VfxLayer.Update(dt);
        MapRenderer.StepAnimations(dt, (float)_nowSec, localIso);
        MapRenderer.UpdateNavPath(Waypoints.Count > 0 ? localIso : null, Waypoints, (float)_nowSec);

        // Selected target ring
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

        // Throttled <=8Hz HUD metrics push
        _hudEmitAccum += delta;
        if (_hudEmitAccum >= 0.14)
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
    }

    public override void _ExitTree()
    {
        _session.OnCombatEvent -= HandleCombatEvent;
        _session.OnMapTransfer -= HandleMapTransfer;
    }
}
