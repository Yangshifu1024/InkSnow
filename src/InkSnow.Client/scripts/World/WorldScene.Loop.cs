using Godot;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;
using LiteNetLib;

namespace InkSnow.Client.World;

public sealed partial class WorldScene
{
    private string? SelectNextAutoAttackSkill(PlayerSelfSnapshot self)
    {
        var cat = GameDataCatalog.Shared;
        long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        // 同时校验服务端权威冷却与本地预判冷却（_pendingSkillCdUntil），防止弱网往返期间自动连击重复发包
        foreach (var skId in self.Hotbar.Slots)
        {
            if (string.IsNullOrEmpty(skId) || !cat.Skills.TryGetValue(skId, out var sk)) continue;
            if (sk.IsToggle || sk.IsBurst || self.Level < sk.UnlockLevel || self.JobTier < sk.RequiredJobTier) continue;
            if (self.Mp < sk.MpCost) continue;
            if (self.Cooldowns.TryGetValue(skId, out var cdEnd) && cdEnd > nowMs + 40) continue;
            if (_pendingSkillCdUntil.TryGetValue(skId, out var pEnd) && pEnd > _nowSec) continue;
            return skId;
        }
        return cat.SkillOrderBySect.TryGetValue(self.Sect, out var ord) ? ord.FirstOrDefault() : SkillIds.DefaultBasicAttack;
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
            if (!ReferenceEquals(snap, _lastSyncedSnapshot))
            {
                _lastSyncedSnapshot = snap;
                EntityLayer.SyncSnapshot(self.Id, snap.Players, snap.Monsters, snap.Loots);

                ZonePlayerEntityDto? serverMe = null;
                for (int i = 0; i < snap.Players.Count; i++)
                {
                    if (snap.Players[i].CharId == self.Id) { serverMe = snap.Players[i]; break; }
                }
                if (serverMe is not null)
                {
                    double dSq = (serverMe.X - _serverX) * (serverMe.X - _serverX) + (serverMe.Z - _serverZ) * (serverMe.Z - _serverZ);
                    if (dSq > 0.0025) _lastServerPosChangeSec = _nowSec;
                    _serverX = serverMe.X;
                    _serverZ = serverMe.Z;
                }
                else
                {
                    double dSq = (self.X - _serverX) * (self.X - _serverX) + (self.Z - _serverZ) * (self.Z - _serverZ);
                    if (dSq > 0.0025) _lastServerPosChangeSec = _nowSec;
                    _serverX = self.X;
                    _serverZ = self.Z;
                }
                // 偏差超过阈值（传送/拉回/卡顿恢复）时直接瞬移对齐，否则交给停步对账平滑纠偏
                if (!_hasInitPos || IsoProjection.Distance2D(_localX, _localZ, _serverX, _serverZ) > GameConstants.ClientSnapThresholdMeters)
                {
                    _hasInitPos = true;
                    _localX = _camX = _serverX;
                    _localZ = _camZ = _serverZ;
                }
            }
            if (!ReferenceEquals(self, _lastSyncedSelfForQuests))
            {
                _lastSyncedSelfForQuests = self;
                EntityLayer.UpdateNpcQuestMarks(self);
            }
            if (self.AutoSettings.Enabled && !string.IsNullOrEmpty(self.AutoTargetMonsterId)
                && EntityLayer.Monsters.ContainsKey(self.AutoTargetMonsterId)
                && SelectedTarget != ("monster", self.AutoTargetMonsterId))
            {
                SelectedTarget = ("monster", self.AutoTargetMonsterId);
                OnTargetChanged?.Invoke("monster", self.AutoTargetMonsterId);
            }
        }

        double moveSpeed = self?.Stats.MoveSpeed ?? GameConstants.BaseMoveSpeed;
        float inputSx = 0, inputSy = 0;
        bool hasModifier = Input.IsKeyPressed(Key.Ctrl) || Input.IsKeyPressed(Key.Meta) || Input.IsKeyPressed(Key.Alt);
        if (!hasModifier)
        {
            if (Input.IsKeyPressed(Key.A) || Input.IsKeyPressed(Key.Left)) inputSx -= 1;
            if (Input.IsKeyPressed(Key.D) || Input.IsKeyPressed(Key.Right)) inputSx += 1;
            if (Input.IsKeyPressed(Key.W) || Input.IsKeyPressed(Key.Up)) inputSy -= 1;
            if (Input.IsKeyPressed(Key.S) || Input.IsKeyPressed(Key.Down)) inputSy += 1;
        }

        double mdx = 0, mdz = 0;
        double customStep = -1;
        bool isTyping = GetViewport().GuiGetFocusOwner() is LineEdit or TextEdit;
        bool canAct = self is not null && self.Hp > 0 && self.Stall is null;

        if (!isTyping && (Math.Abs(inputSx) > 0.01f || Math.Abs(inputSy) > 0.01f))
        {
            HuntOnArrival = false;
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
            StepPursue(req, moveSpeed, dt, ref mdx, ref mdz, ref customStep);
        }
        else if (Waypoints.Count > 0 && canAct)
        {
            StepWaypoints(ref mdx, ref mdz);
        }
        else if (_autoAttackTarget is not null && canAct)
        {
            StepAutoAttack(self!, moveSpeed, dt, ref mdx, ref mdz, ref customStep);
        }

        bool isMovingLocal = Math.Abs(mdx) > 0.01 || Math.Abs(mdz) > 0.01;
        if (_wasMoving && !isMovingLocal) _stoppedAtSec = _nowSec;
        _wasMoving = isMovingLocal;

        if (self is not null)
        {
            SyncLocalMovementAndNetwork(self, isMovingLocal, mdx, mdz, customStep, moveSpeed, dt);
        }

        // 移动与挂机走不同通道。等停步指令发出并经过移动超时窗口，再发送挂机指令。
        if (HuntOnArrival && Waypoints.Count == 0 && !isMovingLocal && canAct &&
            (_nowSec - _lastMoveSentSec) * 1000 > GameConstants.MoveInputTimeoutMs)
        {
            HuntOnArrival = false;
            _session.Send(PacketType.ToggleAutoHunt, new BoolTogglePacket { Enabled = true });
        }

        // Smooth sub-pixel camera follow
        var camNext = LocalReconciliation.StepIsoCameraFollow(_camX, _camZ, _localX, _localZ, _zoom, dt, isMovingLocal || _isAutoMoving || _activeStopReconcile);
        _camX = camNext.X; _camZ = camNext.Z;
        if (Math.Abs(_targetZoom - _zoom) > 0.0005) _zoom += (_targetZoom - _zoom) * (1.0 - Math.Exp(-12.0 * dt));
        else _zoom = _targetZoom;

        var camIso = IsoMapRenderer.ToIso(_camX, _camZ);
        Camera.Position = camIso;
        Camera.Zoom = Vector2.One * (float)_zoom;

        var vpSize = GetViewportRect().Size / (float)_zoom;
        var viewRect = new Rect2(camIso - vpSize * 0.5f, vpSize);
        MapRenderer.UpdateViewportCulling(viewRect);

        var localIso = IsoMapRenderer.ToIso(_localX, _localZ);
        EntityLayer.Update(dt, _nowSec, viewRect, MapRenderer.Bridges, self?.Level ?? 1);
        VfxLayer.Update(dt);
        MapRenderer.StepAnimations(dt, (float)_nowSec, localIso);
        MapRenderer.UpdateNavPath(Waypoints.Count > 0 ? localIso : null, Waypoints, (float)_nowSec);
        UpdateTargetRing();

        // HUD 指标按 ~8Hz（HudMetricsEmitIntervalSec）节流推送，避免高频刷新 UI 文本和小地图罗盘拖慢渲染帧
        _hudEmitAccum += delta;
        if (_hudEmitAccum >= GameConstants.HudMetricsEmitIntervalSec)
        {
            _hudEmitAccum = 0;
            OnHudMetrics?.Invoke((float)_localX, (float)_localZ, _measuredFps);
        }
    }

    private void StepPursue(PursueRequest req, double moveSpeed, float dt, ref double mdx, ref double mdz, ref double customStep)
    {
        double? tx = null, tz = null;
        if (req.TargetType == "monster" && EntityLayer.Monsters.TryGetValue(req.TargetId, out var pm) && pm.State != "dead" && pm.Hp > 0)
        { tx = pm.X; tz = pm.Z; }
        else if (req.TargetType == "player" && EntityLayer.Players.TryGetValue(req.TargetId, out var pp))
        { tx = pp.X; tz = pp.Z; }

        if (!tx.HasValue || !tz.HasValue)
        {
            _pursueRequest = null;
            return;
        }
        if (req.TargetType == "player" && !CheckCanAttackPlayer(req.TargetId).Allowed)
        {
            OnClientNotice?.Invoke("error", CheckCanAttackPlayer(req.TargetId).Reason);
            _pursueRequest = null;
            return;
        }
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

    private void StepWaypoints(ref double mdx, ref double mdz)
    {
        // 长距离自动寻路时，以权威位置校正拐点，避免本地先越过城门后服务器仍在墙内。
        if (_hasInitPos && IsoProjection.Distance2D(_localX, _localZ, _serverX, _serverZ) > 1.6)
        {
            _localX = _serverX;
            _localZ = _serverZ;
        }
        if (HuntOnArrival && IsoProjection.Distance2D(_localX, _localZ, Waypoints[^1].X, Waypoints[^1].Z) <= 4)
        {
            Waypoints.Clear();
            return;
        }
        var wp = Waypoints[0];
        double dx = wp.X - _localX, dz = wp.Z - _localZ;
        double d = Math.Sqrt(dx * dx + dz * dz);
        double stopDist = Waypoints.Count == 1 && (_pendingNpcId is not null || _pendingLootId is not null || _pendingWaypointId is not null) ? _onArriveStopDist : 0.85;
        if (d < _waypointBestDistance - 0.25)
        {
            _waypointBestDistance = d;
            _lastRouteProgress = _nowSec;
        }
        else if (_nowSec - _lastRouteProgress > 1.2)
        {
            PlanRoute(Waypoints[^1]);
            return;
        }
        if (d <= stopDist)
        {
            _waypointBestDistance = double.PositiveInfinity;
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

    private void StepAutoAttack(PlayerSelfSnapshot self, double moveSpeed, float dt, ref double mdx, ref double mdz, ref double customStep)
    {
        if (!EntityLayer.Monsters.TryGetValue(_autoAttackTarget!, out var am) || am.State == "dead" || am.Hp <= 0)
        {
            _autoAttackTarget = null;
            return;
        }
        double dx = am.X - _localX, dz = am.Z - _localZ;
        double dist = Math.Sqrt(dx * dx + dz * dz);
        if (EntityLayer.Players.TryGetValue(self.Id, out var lp))
            lp.Yaw = (float)Math.Atan2(dx, dz);
        var nextSkId = SelectNextAutoAttackSkill(self);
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

    private void SyncLocalMovementAndNetwork(PlayerSelfSnapshot self, bool isMovingLocal, double mdx, double mdz, double customStep, double moveSpeed, float dt)
    {
        if (isMovingLocal && self.Stall is null)
        {
            _isAutoMoving = false;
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
            if (self.AutoSettings.Enabled)
            {
                double dx = _serverX - _localX, dz = _serverZ - _localZ;
                double dist = Math.Sqrt(dx * dx + dz * dz);
                if (dist > 0.015)
                {
                    double rate = dist > 4.0 ? 14.0 : 10.5;
                    double step = Math.Min(dist, dist * (1.0 - Math.Exp(-rate * dt)));
                    _localX += dx / dist * step;
                    _localZ += dz / dist * step;
                    if (dist > 0.08) lp.Yaw = (float)Math.Atan2(dx, dz);
                }
                else
                {
                    _localX = _serverX;
                    _localZ = _serverZ;
                }
                _activeStopReconcile = false;
                _isAutoMoving = dist > 0.10 || (_nowSec - _lastServerPosChangeSec) < 0.22;
                lp.X = _localX; lp.Z = _localZ;
                lp.LocalMoving = _isAutoMoving;
            }
            else
            {
                _isAutoMoving = false;
                var rec = LocalReconciliation.StepLocalPlayerReconciliation(
                    _localX, _localZ, _serverX, _serverZ, dt, false, (_nowSec - _stoppedAtSec) * 1000.0, _activeStopReconcile);
                _localX = rec.X; _localZ = rec.Z; _activeStopReconcile = rec.ActiveStopReconcile;
                lp.X = _localX; lp.Z = _localZ;
                lp.LocalMoving = false;
            }
        }

        // Clear stale NPC target when walking >NpcAutoDeselectDistanceMeters away
        if (SelectedTarget is { Kind: "npc" } ns && EntityLayer.Npcs.TryGetValue(ns.Id, out var npcV) &&
            IsoProjection.Distance2D(_localX, _localZ, npcV.Def.X, npcV.Def.Z) > GameConstants.NpcAutoDeselectDistanceMeters)
        {
            SelectedTarget = null;
            OnTargetChanged?.Invoke(null, null);
        }

        // 移动包按 20Hz（MoveSendIntervalSec）节流上报，转向显著变化时允许提前到 MoveSendDirChangeMinSec 立即同步以减少拐弯拖影
        if (isMovingLocal)
        {
            float fdx = (float)mdx, fdz = (float)mdz;
            bool dirChanged = _lastSentMoving && (fdx * _lastSentDx + fdz * _lastSentDz < GameConstants.MoveSendDirDotThreshold) && (_nowSec - _lastMoveSentSec >= GameConstants.MoveSendDirChangeMinSec);
            if (!_lastSentMoving || dirChanged || (_nowSec - _lastMoveSentSec >= GameConstants.MoveSendIntervalSec))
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
                Dx = 0, Dz = 0, Yaw = EntityLayer.Players.TryGetValue(self.Id, out var stopLp) ? stopLp.Yaw : 0f, Seq = ++_moveSeq,
            }, DeliveryMethod.Sequenced);
        }
    }

    private void UpdateTargetRing()
    {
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
    }
}
