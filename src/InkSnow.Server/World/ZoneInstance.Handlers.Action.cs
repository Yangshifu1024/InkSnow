using InkSnow.Server.Systems;
using InkSnow.Shared.Data;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;

namespace InkSnow.Server.World;

public sealed partial class ZoneInstance
{
    private bool TryHandleActionPacket(PlayerRuntime p, PacketEnvelope env, long nowMs)
    {
        switch (env.Type)
        {
            case PacketType.MoveInput:
            {
                var m = env.DecodePayload<MoveInputPacket>();
                if (m is null || p.IsDead || p.Stall is not null) return true;
                if (System.Math.Abs(m.Dx) < 0.01f && System.Math.Abs(m.Dz) < 0.01f)
                {
                    p.HasPendingMove = false;
                    p.MoveDx = 0; p.MoveDz = 0; p.Yaw = m.Yaw;
                }
                else
                {
                    var len = System.MathF.Sqrt(m.Dx * m.Dx + m.Dz * m.Dz);
                    p.HasPendingMove = true;
                    p.MoveDx = m.Dx / System.Math.Max(0.001f, len);
                    p.MoveDz = m.Dz / System.Math.Max(0.001f, len);
                    p.MoveYaw = m.Yaw;
                    p.Yaw = m.Yaw;
                    p.MoveUpdatedAtMs = nowMs;
                    p.IsMeditating = false;
                    p.IsDancing = false;
                    p.RecallEndsAtMs = 0;
                    p.WaitingForRecall = false;
                    if (p.Record.AutoSettings.Enabled)
                    {
                        p.Record.AutoSettings.Enabled = false;
                        p.AutoTargetMonsterId = null;
                        p.SelfDirty = true;
                        p.SendNotice("info", "手动移动已停止自动挂机");
                    }
                }
                return true;
            }
            case PacketType.AttackRequest:
            {
                var atk = env.DecodePayload<AttackRequestPacket>();
                if (atk is null) return true;
                CombatAndAiSystem.HandleAttack(p, atk.TargetType, atk.TargetId, atk.SkillId, _players, _monsters, _loots, _monsterGrid, _lootGrid, nowMs, _playerGrid, out var events);
                BroadcastCombatEvents(events);
                return true;
            }
            case PacketType.ToggleQinggong:
            {
                var b = env.DecodePayload<BoolTogglePacket>();
                var want = b?.Enabled ?? !p.IsQinggongActive;
                if (want && p.Record.Row.JobTier < 2)
                {
                    p.SendNotice("error", "需完成二转方可运起门派轻功");
                    return true;
                }
                p.IsQinggongActive = want;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                return true;
            }
            case PacketType.ToggleMeditate:
            {
                if (p.IsDead) return true;
                var b = env.DecodePayload<BoolTogglePacket>();
                p.IsMeditating = b?.Enabled ?? !p.IsMeditating;
                if (p.IsMeditating) { p.HasPendingMove = false; p.IsDancing = false; }
                p.SelfDirty = true;
                return true;
            }
            case PacketType.ToggleDance:
            {
                if (p.IsDead) return true;
                var b = env.DecodePayload<BoolTogglePacket>();
                p.IsDancing = b?.Enabled ?? !p.IsDancing;
                if (p.IsDancing) { p.HasPendingMove = false; p.IsMeditating = false; }
                p.SelfDirty = true;
                return true;
            }
            case PacketType.TriggerBurst:
            {
                if (p.IsDead || p.Record.Row.Rage < GameConstants.MaxRage) { p.SendNotice("error", "怒气未满（需 100）"); return true; }
                p.Record.Row.Rage = 0;
                p.IsRageActive = true;
                p.RageEndsAtMs = nowMs + (long)((GameConstants.RageBaseDurationSec + p.Stats.RageDurationBonusSec) * 1000);
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                p.SendNotice("info", "气血沸腾，怒气爆发！");
                return true;
            }
            case PacketType.StartRecall:
            {
                if (p.IsDead) return true;
                // 回城强制要求脱战且受冷却约束，避免野外遇险时瞬间脱身
                if (nowMs < p.RecallCooldownEndsAtMs) { p.SendNotice("error", "回城调息冷却中"); return true; }
                if (nowMs < p.CombatEndsAtMs) { p.SendNotice("error", "战斗状态无法回城，请先脱战"); return true; }
                p.RecallStartedAtMs = nowMs;
                p.RecallEndsAtMs = nowMs + GameConstants.RecallSkillCastMs;
                p.HasPendingMove = false;
                p.SelfDirty = true;
                return true;
            }
            case PacketType.Respawn:
            {
                if (!p.IsDead) return true;
                var cfg = GameDataCatalog.Shared.Maps[GameConstants.DefaultMapId];
                p.IsDead = false;
                p.RecomputeStats(nowMs, false);
                p.Record.Row.Hp = p.Stats.MaxHp;
                p.Record.Row.Mp = p.Stats.MaxMp;
                if (p.MapId != cfg.Id)
                {
                    _manager.TransferPlayer(p, cfg.Id, (float)cfg.SpawnPoint.X, (float)cfg.SpawnPoint.Z, 0);
                }
                else
                {
                    p.X = cfg.SpawnPoint.X;
                    p.Z = cfg.SpawnPoint.Z;
                    _playerGrid.Update(p.CharId, p, p.X, p.Z);
                    p.MovedOrChangedThisTick = true;
                    _aoiRosterDirty = true;
                }
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                return true;
            }
            case PacketType.TogglePkMode:
            {
                var want = env.DecodePayload<BoolTogglePacket>()?.Enabled ?? (p.Record.Row.PkMode == 0);
                // 开启 PK 后强制 10 分钟冷却才允许切回和平，防止偷袭完立刻关 PK 逃避反击
                if (!want && p.Record.Row.PkMode == 1 && nowMs - p.Record.Row.PkEnabledAt < GameConstants.PkCooldownMs)
                {
                    p.SendNotice("error", "开启 PK 后需等待 10 分钟方可关闭");
                    return true;
                }
                p.Record.Row.PkMode = want ? 1 : 0;
                if (want) p.Record.Row.PkEnabledAt = nowMs;
                p.SelfDirty = true;
                p.SendNotice("info", want ? "已开启自由切磋 PK 模式" : "已关闭 PK 模式");
                return true;
            }
            case PacketType.PickupLoot:
            {
                if (p.IsDead || p.Stall is not null) return true;
                var id = env.DecodePayload<StringIdPacket>()?.Id;
                if (string.IsNullOrEmpty(id))
                {
                    if (CombatAndAiSystem.PickupAllNearbyLoot(p, _loots, _lootGrid, nowMs, 8.0) > 0)
                        _aoiRosterDirty = true;
                }
                else if (_loots.TryGetValue(id, out var loot) && IsoProjection.Distance2D(p.X, p.Z, loot.X, loot.Z) <= 8.0)
                {
                    if (CombatAndAiSystem.PickupLoot(p, loot, _loots, _lootGrid, nowMs))
                        _aoiRosterDirty = true;
                }
                return true;
            }
            default:
                return false;
        }
    }
}
