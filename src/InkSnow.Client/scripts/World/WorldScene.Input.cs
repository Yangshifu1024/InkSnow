using Godot;
using InkSnow.Shared.Data;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.World;

public sealed partial class WorldScene
{
    private DisplayServer.CursorShape _lastCursorShape = DisplayServer.CursorShape.Arrow;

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
        if (self is not null)
        {
            double? tx = null, tz = null;
            if (targetType == "monster" && EntityLayer.Monsters.TryGetValue(targetId, out var tm)) { tx = tm.X; tz = tm.Z; }
            else if (targetType == "player" && EntityLayer.Players.TryGetValue(targetId, out var tp)) { tx = tp.X; tz = tp.Z; }
            EntityLayer.TriggerPlayerSlash(self.Id, _nowSec, tx, tz);
        }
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
            // 交互约定（复刻旧版手感）：左键仅用于粘性选中 NPC/怪物/玩家/摊位，点击地面不清空当前目标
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
                    var basicId = self is not null && GameDataCatalog.Shared.SkillOrderBySect.TryGetValue(self.Sect, out var o) ? o[0] : SkillIds.DefaultBasicAttack;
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
                HandleWorldMouseDown(mb.ButtonIndex, GetCanvasTransform().AffineInverse() * mb.Position);
        }
        else if (@event is InputEventMouseMotion)
        {
            // 右键长按按节流间隔重算 A* 路径，既保持丝滑跟手又避免每帧重算寻路造成抖动
            if (_isRightGroundHeld)
            {
                if (_lastCursorShape != DisplayServer.CursorShape.Arrow)
                {
                    _lastCursorShape = DisplayServer.CursorShape.Arrow;
                    DisplayServer.CursorSetShape(DisplayServer.CursorShape.Arrow);
                }
                if (_nowSec - _lastHoldPickSec >= GameConstants.RightHoldRepathIntervalSec)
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
                    "npc" => DisplayServer.CursorShape.Help,
                    "loot" => DisplayServer.CursorShape.Drag,
                    "waypoint" => DisplayServer.CursorShape.Move,
                    "stall" => DisplayServer.CursorShape.CanDrop,
                    _ => DisplayServer.CursorShape.Arrow,
                };
                if (shape != _lastCursorShape)
                {
                    _lastCursorShape = shape;
                    DisplayServer.CursorSetShape(shape);
                }
            }
        }
    }
}
