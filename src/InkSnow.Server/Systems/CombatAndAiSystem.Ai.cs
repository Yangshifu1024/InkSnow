using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Math;

namespace InkSnow.Server.Systems;

public static partial class CombatAndAiSystem
{
    /// <summary>
    /// 怪物 AI 帧循环：安全区与超出 LeashRange 立即脱战回位并满血重置，防止把高阶怪拉回新手安全区无限卡地形。
    /// </summary>
    public static void TickMonsters(
        double dt,
        long nowMs,
        string mapId,
        Dictionary<string, MonsterRuntime> monsters,
        Dictionary<string, PlayerRuntime> players,
        SpatialGrid<MonsterRuntime> monsterGrid,
        SpatialGrid<PlayerRuntime> playerGrid,
        List<CombatEventDto> events,
        long tickCount = 0)
    {
        // 空图休眠：无玩家时仅 1Hz 维护复活，其余 19 帧零 AI 开销
        if (players.Count == 0 && tickCount % 20 != 0) return;

        var nearbyPlayers = GetPlayerQueryBuf();
        foreach (var m in monsters.Values)
        {
            if (m.State == "dead")
            {
                if ((tickCount + m.AiPhase) % 4 == 0 && nowMs >= m.RespawnAtMs)
                {
                    m.State = "idle";
                    m.Hp = m.MaxHp;
                    m.X = m.SpawnX;
                    m.Z = m.SpawnZ;
                    m.TargetCharId = null;
                    m.DamageByChar.Clear();
                    m.MovedOrChangedThisTick = true;
                    monsterGrid.Update(m.Id, m, m.X, m.Z);
                }
                continue;
            }

            // 被动空闲怪跳过每帧扫描（如青墨镇 617 只被动怪空闲时近乎零开销）
            if (m.State == "idle" && !m.IsAggressive) continue;

            PlayerRuntime? target = null;
            if (!string.IsNullOrEmpty(m.TargetCharId))
            {
                target = players.TryGetValue(m.TargetCharId, out var cand) && !cand.IsDead ? cand : null;
                if (target is null || MapCollision.IsInsideSafeZone(mapId, target.X, target.Z) ||
                    IsoProjection.Distance2D(m.SpawnX, m.SpawnZ, target.X, target.Z) > m.Template.LeashRange)
                {
                    m.TargetCharId = null;
                    m.State = "return";
                    m.MovedOrChangedThisTick = true;
                    target = null;
                }
            }
            else if (m.IsAggressive && players.Count > 0 && (tickCount + m.AiPhase) % 4 == 0)
            {
                double bestDSq = m.Template.AggroRange * m.Template.AggroRange;
                playerGrid.QueryRadius(m.X, m.Z, m.Template.AggroRange, nearbyPlayers);
                for (int i = 0; i < nearbyPlayers.Count; i++)
                {
                    var p = nearbyPlayers[i];
                    if (p.IsDead || MapCollision.IsInsideSafeZone(mapId, p.X, p.Z)) continue;
                    var dx = m.X - p.X;
                    var dz = m.Z - p.Z;
                    var dSq = dx * dx + dz * dz;
                    if (dSq < bestDSq) { bestDSq = dSq; target = p; }
                }
                if (target is not null) { m.TargetCharId = target.CharId; m.State = "chase"; m.MovedOrChangedThisTick = true; }
            }

            if (m.State == "return")
            {
                var d = IsoProjection.Distance2D(m.X, m.Z, m.SpawnX, m.SpawnZ);
                if (d < 0.8)
                {
                    m.X = m.SpawnX; m.Z = m.SpawnZ; m.Hp = m.MaxHp; m.State = "idle"; m.DamageByChar.Clear();
                    m.MovedOrChangedThisTick = true;
                }
                else
                {
                    var step = System.Math.Min(d, m.Template.MoveSpeed * 1.3 * dt);
                    var dx = (m.SpawnX - m.X) / d;
                    var dz = (m.SpawnZ - m.Z) / d;
                    m.X += dx * step; m.Z += dz * step;
                    m.Yaw = (float)System.Math.Atan2(dx, dz);
                    m.MovedOrChangedThisTick = true;
                    monsterGrid.Update(m.Id, m, m.X, m.Z);
                }
                continue;
            }

            if (m.State == "chase" && target is not null)
            {
                var d = IsoProjection.Distance2D(m.X, m.Z, target.X, target.Z);
                var dx = target.X - m.X;
                var dz = target.Z - m.Z;
                m.Yaw = (float)System.Math.Atan2(dx, dz);
                if (d <= System.Math.Max(2.2, m.Template.AttackRange))
                {
                    var cdMs = (long)(System.Math.Max(0.8, m.Template.AttackCooldownSec) * 1000);
                    if (nowMs - m.LastAttackAtMs >= cdMs)
                    {
                        m.LastAttackAtMs = nowMs;
                        var supp = GameFormulas.ComputeUnderlevelSuppression(target.Record.Row.Level, m.Template.Level);
                        var raw = System.Math.Max(1.0, m.Template.Atk * supp.MonsterDamageMult - target.Stats.Def * 0.45);
                        var dmg = (int)System.Math.Max(1, System.Math.Round(raw * (1.0 - target.Stats.DamageReduction)));
                        ApplyDamageToPlayer(target, dmg, nowMs);
                        events.Add(new CombatEventDto
                        {
                            Id = NextEventId(), MapId = mapId, Kind = CombatEventKind.Damage,
                            SourceId = m.Id, TargetId = target.CharId,
                            X = (float)target.X, Z = (float)target.Z, Amount = dmg,
                        });
                    }
                }
                else
                {
                    var step = System.Math.Min(d - 1.5, m.Template.MoveSpeed * dt);
                    var nx = m.X + (dx / d) * System.Math.Max(0, step);
                    var nz = m.Z + (dz / d) * System.Math.Max(0, step);
                    var moved = MapCollision.ResolveMapMovement(mapId, m.X, m.Z, nx, nz);
                    m.X = moved.X; m.Z = moved.Z;
                    m.MovedOrChangedThisTick = true;
                    monsterGrid.Update(m.Id, m, m.X, m.Z);
                }
            }
        }
    }

    /// <summary>
    /// 服务端托管自动挂机：摆摊或倒地时暂停；药水设 1.2s 冷却防瞬时连喝，普攻设 0.8s 节奏防包风暴。
    /// </summary>
    public static void TickAutoHunt(
        PlayerRuntime p,
        double dt,
        long nowMs,
        Dictionary<string, PlayerRuntime> players,
        Dictionary<string, MonsterRuntime> monsters,
        Dictionary<string, LootRuntime> loots,
        SpatialGrid<MonsterRuntime> monsterGrid,
        SpatialGrid<LootRuntime> lootGrid,
        List<CombatEventDto> events)
    {
        if (!p.Record.AutoSettings.Enabled || p.IsDead || p.Stall is not null) return;
        var cfg = p.Record.AutoSettings;

        // Auto potions
        if (nowMs - p.LastPotionAtMs >= GameConstants.AutoPotionCooldownMs)
        {
            if (p.Record.Row.Hp * 100.0 / System.Math.Max(1, p.Stats.MaxHp) <= cfg.HpPotionPct)
            {
                var hpId = GameDataCatalog.Shared.HpPotionIds.FirstOrDefault(id => InventoryHelper.CountItem(p.Record.Items, id) > 0);
                if (hpId is not null && UseConsumable(p, hpId, nowMs)) p.LastPotionAtMs = nowMs;
            }
            else if (p.Record.Row.Mp * 100.0 / System.Math.Max(1, p.Stats.MaxMp) <= cfg.MpPotionPct)
            {
                var mpId = GameDataCatalog.Shared.MpPotionIds.FirstOrDefault(id => InventoryHelper.CountItem(p.Record.Items, id) > 0);
                if (mpId is not null && UseConsumable(p, mpId, nowMs)) p.LastPotionAtMs = nowMs;
            }
        }

        // Auto pickup
        if (cfg.AutoPickup)
        {
            var nearbyLoots = GetLootQueryBuf();
            lootGrid.QueryRadius(p.X, p.Z, 8.0, nearbyLoots);
            for (int i = 0; i < nearbyLoots.Count; i++)
            {
                var loot = nearbyLoots[i];
                if (loot.OwnerCharId is not null && loot.OwnerCharId != p.CharId && nowMs < loot.ProtectedUntilMs) continue;
                if (PickupLoot(p, loot, loots, lootGrid, nowMs)) break;
            }
        }

        // Pick or pursue target monster
        MonsterRuntime? target = null;
        if (!string.IsNullOrEmpty(p.AutoTargetMonsterId) && monsters.TryGetValue(p.AutoTargetMonsterId, out var cur) && cur.State != "dead")
        {
            target = cur;
        }
        else
        {
            double bestSq = cfg.Radius * cfg.Radius;
            var nearbyMonsters = GetMonsterQueryBuf();
            monsterGrid.QueryRadius(p.X, p.Z, cfg.Radius, nearbyMonsters);
            for (int i = 0; i < nearbyMonsters.Count; i++)
            {
                var m = nearbyMonsters[i];
                if (m.State == "dead" || m.Hp <= 0) continue;
                var dx = p.X - m.X;
                var dz = p.Z - m.Z;
                var dSq = dx * dx + dz * dz;
                if (dSq < bestSq) { bestSq = dSq; target = m; }
            }
            p.AutoTargetMonsterId = target?.Id;
        }
        if (target is null) return;

        var dist = IsoProjection.Distance2D(p.X, p.Z, target.X, target.Z);
        var basicId = GameDataCatalog.Shared.SkillOrderBySect.GetValueOrDefault(p.Record.Row.Sect)?.FirstOrDefault() ?? SkillIds.DefaultBasicAttack;
        string chosenSkill = basicId;
        if (cfg.UseSkills)
        {
            foreach (var s in p.Record.Hotbar.Slots)
            {
                if (string.IsNullOrEmpty(s) || cfg.DisabledSkillIds.Contains(s)) continue;
                if (!GameDataCatalog.Shared.Skills.TryGetValue(s, out var sk)) continue;
                if (!GameFormulas.IsSkillUnlocked(sk, p.Record.Row.Level, p.Record.Row.JobTier)) continue;
                if (p.Cooldowns.TryGetValue(s, out var cd) && nowMs < cd) continue;
                if (p.Record.Row.Mp < sk.MpCost) continue;
                chosenSkill = s;
                break;
            }
        }

        var chosenDef = GameDataCatalog.Shared.Skills[chosenSkill];
        if (dist > System.Math.Max(2.2, chosenDef.Range - 0.3))
        {
            var dx = (target.X - p.X) / dist;
            var dz = (target.Z - p.Z) / dist;
            var step = System.Math.Min(dist - 1.6, p.Stats.MoveSpeed * dt);
            var moved = MapCollision.ResolveMapMovement(p.MapId, p.X, p.Z, p.X + dx * step, p.Z + dz * step);
            p.X = moved.X; p.Z = moved.Z;
            p.Yaw = (float)System.Math.Atan2(dx, dz);
        }
        else if (nowMs - p.LastAutoAttackAtMs >= GameConstants.AutoAttackIntervalMs)
        {
            p.LastAutoAttackAtMs = nowMs;
            HandleAttack(p, "monster", target.Id, chosenSkill, players, monsters, loots, monsterGrid, lootGrid, nowMs, out var atkEvents);
            events.AddRange(atkEvents);
        }
    }

    public static bool UseConsumable(PlayerRuntime p, string itemId, long nowMs)
    {
        if (!GameDataCatalog.Shared.Items.TryGetValue(itemId, out var tpl)) return false;
        if (tpl.HealHp is > 0 || tpl.HealMp is > 0)
        {
            if (!InventoryHelper.ConsumeItem(p.Record.Items, itemId, 1, skipLocked: true)) return false;
            if (tpl.HealHp is > 0) p.Record.Row.Hp = System.Math.Min(p.Stats.MaxHp, p.Record.Row.Hp + tpl.HealHp.Value);
            if (tpl.HealMp is > 0) p.Record.Row.Mp = System.Math.Min(p.Stats.MaxMp, p.Record.Row.Mp + tpl.HealMp.Value);
            p.SelfDirty = true;
            return true;
        }
        return false;
    }

    /// <summary>
    /// 掉落拾取受 ProtectedUntilMs 归属保护期约束，保护期内仅击杀/中奖者可拾取，过期后转为自由拾取。
    /// </summary>
    public static bool PickupLoot(PlayerRuntime p, LootRuntime loot, Dictionary<string, LootRuntime> loots, SpatialGrid<LootRuntime> lootGrid, long nowMs)
    {
        if (loot.OwnerCharId is not null && loot.OwnerCharId != p.CharId && nowMs < loot.ProtectedUntilMs) return false;
        if (loot.Kind == LootKind.Gold)
        {
            p.Record.Row.Gold += loot.GoldAmount;
        }
        else if (!string.IsNullOrEmpty(loot.ItemId))
        {
            if (!InventoryHelper.AddItem(p.Record.Items, loot.ItemId, loot.Quantity, loot.Rarity))
            {
                p.SendNotice("error", "背包已满，无法拾取");
                return false;
            }
        }
        loots.Remove(loot.Id);
        lootGrid.Remove(loot.Id);
        p.SelfDirty = true;
        p.SendNotice("info", $"拾取：{loot.Label}");
        return true;
    }
}
