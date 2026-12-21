using Godot;
using InkSnow.Client.Net;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.World;

/// <summary>
/// 客户端 2.5D 世界场景主控：管理地图/实体/特效层与本地预测坐标，并通过 ≤8Hz 节流事件向 HUD 推送坐标与帧率指标。
/// </summary>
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
    public int FpsCapMode { get; private set; } = 60; // 60, 120, 0 (native)
    public bool IsPursuingOrAutoAttacking => _pursueRequest is not null || _autoAttackTarget is not null;

    private const double AutoAttackSwingIntervalSec = 0.65;

    private double _camX, _camZ, _zoom = 0.95, _targetZoom = 0.95;
    private double _localX, _localZ, _serverX, _serverZ;
    private bool _hasInitPos, _wasMoving, _lastSentMoving, _activeStopReconcile, _isAutoMoving;
    private double _lastServerPosChangeSec = -10;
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
    private ZoneSnapshotPacket? _lastSyncedSnapshot;
    private PlayerSelfSnapshot? _lastSyncedSelfForQuests;
    private double _nowSec;

    public WorldScene(GameClientSession session)
    {
        _session = session;
    }

    public override void _Ready()
    {
        ApplyCurrentFramePacing();
        MapRenderer = new IsoMapRenderer { Name = "MapRenderer" };
        AddChild(MapRenderer);
        EntityLayer = new IsoEntityLayer(MapRenderer, MapRenderer.WorldSortableLayer);
        VfxLayer = new IsoVfxLayer(MapRenderer.VfxLayer);

        Camera = new Camera2D { PositionSmoothingEnabled = false, Zoom = Vector2.One * (float)_zoom };
        AddChild(Camera);
        Camera.MakeCurrent();

        _session.OnCombatEvent += HandleCombatEvent;
        _session.OnZoneDelta += HandleZoneDelta;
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
        HuntOnArrival = false;
        _pendingNpcId = null;
        _pendingLootId = null;
        _pendingWaypointId = null;
        _pursueRequest = null;
        _autoAttackTarget = null;
        _isRightGroundHeld = false;
        _pendingSkillCdUntil.Clear();
        _lastSyncedSnapshot = null;
        _lastSyncedSelfForQuests = null;
        _lastServerPosChangeSec = -10;
        _isAutoMoving = false;
        EntityLayer.ClearAll();
        VfxLayer.Clear();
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

    public static void ApplyFramePacing(int fpsCapMode)
    {
        bool hasWindow = !string.Equals(DisplayServer.GetName(), "headless", StringComparison.OrdinalIgnoreCase);
        if (fpsCapMode <= 0)
        {
            if (hasWindow) DisplayServer.WindowSetVsyncMode(DisplayServer.VSyncMode.Enabled);
            Engine.MaxFps = 0;
        }
        else
        {
            if (hasWindow) DisplayServer.WindowSetVsyncMode(DisplayServer.VSyncMode.Disabled);
            Engine.MaxFps = fpsCapMode;
        }
    }

    public void ApplyCurrentFramePacing() => ApplyFramePacing(FpsCapMode);

    public int CycleFpsCap()
    {
        FpsCapMode = FpsCapMode == 60 ? 120 : FpsCapMode == 120 ? 0 : 60;
        ApplyCurrentFramePacing();
        return FpsCapMode;
    }

    public bool HuntOnArrival { get; private set; }

    public void ToggleHunt()
    {
        if (Waypoints.Count > 0 || HuntOnArrival)
        {
            HuntOnArrival = !HuntOnArrival;
            OnClientNotice?.Invoke("info", HuntOnArrival ? "抵达后自动挂机，再点一次取消" : "已取消抵达后挂机");
            return;
        }
        _session.Send(PacketType.ToggleAutoHunt, new BoolTogglePacket { Enabled = !(_session.Self.Value?.AutoSettings.Enabled ?? false) });
    }

    public void MoveToWorld(double wx, double wz, bool keepTarget = true)
    {
        var self = _session.Self.Value;
        if (self is not null && (self.Hp <= 0 || self.Stall is not null)) return;
        HuntOnArrival = false;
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
        PlanRoute(clamped);
        MapRenderer.SpawnClickRipple(clamped.X, clamped.Z);
    }

    private double _waypointBestDistance;
    private double _lastRouteProgress;

    private void PlanRoute(IsoWorldPoint clamped)
    {
        _waypointBestDistance = double.PositiveInfinity;
        _lastRouteProgress = _nowSec;
        if (MapRenderer.NavGrid is not null)
        {
            var path = MapRenderer.NavGrid.FindPath(_localX, _localZ, clamped.X, clamped.Z);
            Waypoints.Clear();
            if (path.Count > 0)
            {
                int startIdx = 0;
                if (path.Count > 1)
                {
                    double d0 = IsoProjection.Distance2D(_localX, _localZ, path[0].X, path[0].Z);
                    double vx = path[1].X - _localX, vz = path[1].Z - _localZ;
                    double seg0x = path[0].X - _localX, seg0z = path[0].Z - _localZ;
                    if (d0 < 1.8 || (d0 < 3.0 && seg0x * vx + seg0z * vz <= 0))
                        startIdx = 1;
                }
                for (int i = startIdx; i < path.Count; i++) Waypoints.Add(path[i]);
            }
            else Waypoints.Add(clamped);
        }
        else
        {
            Waypoints.Clear();
            Waypoints.Add(clamped);
        }
    }

    public void NavigateToNpc(string npcId)
    {
        if (!GameDataCatalog.Shared.NpcsById.TryGetValue(npcId, out var npc)) return;
        if (npc.MapId != _session.CurrentMapId)
        {
            OnClientNotice?.Invoke("info", $"请先前往{GameDataCatalog.Shared.Maps[npc.MapId].Name}");
            return;
        }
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
        var self = _session.Self.Value;
        if (self is null || self.Hp <= 0 || self.Stall is not null) return;
        // 空 ID 代表向权威服发起一键全拾（8m 内所有可拾取掉落物）
        _session.Send(PacketType.PickupLoot, new StringIdPacket { Id = "" });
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
            : SkillIds.DefaultBasicAttack;
        if (!string.IsNullOrEmpty(basicId)) CastSkill(basicId);
    }

    public void CancelMovementForRecall()
    {
        Waypoints.Clear();
        _pursueRequest = null;
        _autoAttackTarget = null;
        HuntOnArrival = false;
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
        HuntOnArrival = false;
        _pendingNpcId = null;
        _pendingWaypointId = null;
        OnTargetChanged?.Invoke(null, null);
    }

    /// <summary>
    /// 施法前先做本地目标合法性预检以立即反馈提示；自身 AOE 与增益/护盾技能无需目标直接释放，其他技能自动追击至射程内。
    /// </summary>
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
        HuntOnArrival = false;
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

    private void HandleCombatEvent(CombatEventDto ev)
    {
        VfxLayer.SpawnCombatEvent(ev);
        if (ev.Kind == CombatEventKind.Damage)
        {
            if (!string.IsNullOrEmpty(ev.TargetId) && EntityLayer.Monsters.TryGetValue(ev.TargetId, out var hitMon))
                hitMon.HitFlashUntilSec = _nowSec + 0.16;
            if (!string.IsNullOrEmpty(ev.SourceId) && EntityLayer.Monsters.ContainsKey(ev.SourceId))
            {
                PlayerVisual? tp = !string.IsNullOrEmpty(ev.TargetId) && EntityLayer.Players.TryGetValue(ev.TargetId, out var pv) ? pv : null;
                EntityLayer.TriggerMonsterAttack(ev.SourceId, _nowSec, tp?.X, tp?.Z);
            }
        }
        else if (ev.Kind == CombatEventKind.Skill && !string.IsNullOrEmpty(ev.SourceId))
        {
            double? tx = null, tz = null;
            if (!string.IsNullOrEmpty(ev.TargetId))
            {
                if (EntityLayer.Monsters.TryGetValue(ev.TargetId, out var tm)) { tx = tm.X; tz = tm.Z; }
                else if (EntityLayer.Players.TryGetValue(ev.TargetId, out var tp)) { tx = tp.X; tz = tp.Z; }
            }
            EntityLayer.TriggerPlayerSlash(ev.SourceId, _nowSec, tx, tz);
        }
    }

    private void HandleZoneDelta(ZoneDeltaPacket delta)
    {
        var self = _session.Self.Value;
        if (self is null) return;
        EntityLayer.ApplyDelta(delta, self.Id, out var sx, out var sz);
        if (sx.HasValue && sz.HasValue)
        {
            double dSq = (sx.Value - _serverX) * (sx.Value - _serverX) + (sz.Value - _serverZ) * (sz.Value - _serverZ);
            if (dSq > 0.0025) _lastServerPosChangeSec = _nowSec;
            _serverX = sx.Value;
            _serverZ = sz.Value;
            if (!_hasInitPos || IsoProjection.Distance2D(_localX, _localZ, _serverX, _serverZ) > GameConstants.ClientSnapThresholdMeters)
            {
                _hasInitPos = true;
                _localX = _camX = _serverX;
                _localZ = _camZ = _serverZ;
            }
        }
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
        _session.OnZoneDelta -= HandleZoneDelta;
        _session.OnMapTransfer -= HandleMapTransfer;
    }
}
