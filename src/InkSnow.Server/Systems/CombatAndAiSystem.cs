using InkSnow.Server.Persistence;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Math;

namespace InkSnow.Server.Systems;

public static class CombatAndAiSystem
{
    public static void SpawnMonstersForMap(
        string mapId,
        int paragonTier,
        Dictionary<string, MonsterRuntime> monsters,
        SpatialGrid<MonsterRuntime> grid)
    {
        monsters.Clear();
        grid.Clear();
        var cat = GameDataCatalog.Shared;
        var mapCfg = cat.Maps.GetValueOrDefault(mapId);
        bool allPassive = mapCfg?.AllMonstersPassive ?? false;

        int seq = 1;
        foreach (var zone in cat.GetSpawnZonesForMap(mapId))
        {
            if (!cat.Monsters.TryGetValue(zone.MonsterId, out var baseTpl)) continue;
            var tpl = paragonTier > 0 ? GameFormulas.ScaleMonsterForParagonTier(baseTpl, paragonTier) : baseTpl;
            var count = System.Math.Max(1, zone.Count);
            var rng = new Random(zone.Id.GetHashCode(StringComparison.Ordinal));
            for (int i = 0; i < count; i++)
            {
                var sx = zone.XMin + rng.NextDouble() * (zone.XMax - zone.XMin);
                var sz = zone.ZMin + rng.NextDouble() * (zone.ZMax - zone.ZMin);
                var safe = MapCollision.ResolveMapMovement(mapId, sx, sz, sx, sz);
                var m = new MonsterRuntime
                {
                    Id = $"m_{mapId}_{seq++}",
                    Template = tpl,
                    MapId = mapId,
                    SpawnX = safe.X,
                    SpawnZ = safe.Z,
                    X = safe.X,
                    Z = safe.Z,
                    WanderX = safe.X,
                    WanderZ = safe.Z,
                    Hp = tpl.MaxHp,
                    IsAggressive = !allPassive && tpl.AggroRange > 0,
                };
                monsters[m.Id] = m;
                grid.Update(m.Id, m, m.X, m.Z);
            }
        }
    }

    public static void HandleAttack(
        PlayerRuntime attacker,
        string targetType,
        string targetId,
        string skillId,
        Dictionary<string, PlayerRuntime> players,
        Dictionary<string, MonsterRuntime> monsters,
        Dictionary<string, LootRuntime> loots,
        SpatialGrid<MonsterRuntime> monsterGrid,
        SpatialGrid<LootRuntime> lootGrid,
        long nowMs,
        out List<CombatEventDto> events)
    {
        events = [];
        if (attacker.IsDead) return;
        var cat = GameDataCatalog.Shared;
        if (!cat.Skills.TryGetValue(skillId, out var skill))
        {
            attacker.SendNotice("error", "未知武功");
            return;
        }
        if (!GameFormulas.IsSkillUnlocked(skill, attacker.Record.Row.Level, attacker.Record.Row.JobTier))
        {
            attacker.SendNotice("error", "尚未解锁此武功");
            return;
        }
        if (attacker.Cooldowns.TryGetValue(skillId, out var cdEnd) && nowMs < cdEnd)
            return;

        var mpCost = (int)System.Math.Round(attacker.Record.Row.JobTier >= 4 && skill.MpCostTier4.HasValue ? skill.MpCostTier4.Value : skill.MpCost);
        if (attacker.Record.Row.Mp < mpCost)
        {
            attacker.SendNotice("error", "内力不足");
            return;
        }

        attacker.Record.Row.Mp -= mpCost;
        attacker.IsMeditating = false;
        attacker.IsDancing = false;
        attacker.RecallEndsAtMs = 0;
        attacker.CombatEndsAtMs = nowMs + GameConstants.OutOfCombatDelayMs;
        var effCdMs = (long)(skill.CooldownSec * 1000.0 * (1.0 - attacker.Stats.CooldownReduction));
        attacker.Cooldowns[skillId] = nowMs + System.Math.Max(250, effCdMs);
        attacker.SelfDirty = true;

        // Support / Shield / Self buffs
        if (skill.HealSelfPct is > 0 || skill.HealAllyPct is > 0 || skill.ShieldMaxHpPct is > 0)
        {
            if (skill.HealSelfPct is > 0)
            {
                var heal = (int)System.Math.Round(attacker.Stats.MaxHp * skill.HealSelfPct.Value / 100.0);
                attacker.Record.Row.Hp = System.Math.Min(attacker.Stats.MaxHp, attacker.Record.Row.Hp + heal);
                events.Add(new CombatEventDto { Id = Guid.NewGuid().ToString("N")[..8], MapId = attacker.MapId, Kind = "heal", SourceId = attacker.CharId, TargetId = attacker.CharId, SkillId = skillId, X = (float)attacker.X, Z = (float)attacker.Z, Amount = heal });
            }
            if (skill.ShieldMaxHpPct is > 0)
            {
                var shield = (int)System.Math.Round(attacker.Stats.MaxHp * skill.ShieldMaxHpPct.Value / 100.0);
                attacker.ShieldHp = System.Math.Max(attacker.ShieldHp, shield);
                attacker.ShieldEndsAtMs = nowMs + 8_000;
            }
            if (skillId == "blade_zhenyue_zhanhou") attacker.BattleShoutEndsAtMs = nowMs + 10_000;
        }
        if (skill.GuaranteedCritSec is > 0) attacker.GuaranteedCritEndsAtMs = nowMs + (long)(skill.GuaranteedCritSec.Value * 1000);
        if (skill.DodgeCounterSec is > 0) attacker.DodgeCounterEndsAtMs = nowMs + (long)(skill.DodgeCounterSec.Value * 1000);

        // Emit skill visual event
        events.Add(new CombatEventDto
        {
            Id = Guid.NewGuid().ToString("N")[..8], MapId = attacker.MapId, Kind = "skill",
            SourceId = attacker.CharId, TargetId = targetId, SkillId = skillId,
            Sect = attacker.Record.Row.Sect, Faction = attacker.Record.Row.Faction,
            X = (float)attacker.X, Z = (float)attacker.Z,
            OriginX = (float)attacker.X, OriginZ = (float)attacker.Z,
            Radius = (float)(skill.AoeRadius + attacker.Stats.AoeRadiusBonus),
        });

        bool isSelfAoe = cat.SelfCenteredAoeSkillIds.Contains(skillId);
        double aoeR = skill.AoeRadius + attacker.Stats.AoeRadiusBonus;

        if (targetType == "player" && !string.IsNullOrEmpty(targetId))
        {
            var victim = players.Values.FirstOrDefault(p => p.CharId == targetId || p.SessionId == targetId);
            if (victim is null || victim.IsDead) return;
            var (allowed, reason) = GameFormulas.CanPlayerAttackPlayer(
                attacker.MapId,
                attacker.X, attacker.Z, attacker.Record.Row.Faction, attacker.Record.Row.JobTier, attacker.Record.Row.PkMode == 1, attacker.PartyId,
                victim.X, victim.Z, victim.Record.Row.Faction, victim.Record.Row.JobTier, victim.Record.Row.PkMode == 1, victim.PartyId);
            if (!allowed) { attacker.SendNotice("error", reason ?? "当前不可攻击该玩家"); return; }
            if (IsoProjection.Distance2D(attacker.X, attacker.Z, victim.X, victim.Z) > skill.Range + 2.5) return;

            var dmg = GameFormulas.CalculateDamage(attacker.Stats, victim.Stats.Def, victim.Stats.Dodge, victim.Stats.DamageReduction, skill, isPvp: true, forceCrit: nowMs < attacker.GuaranteedCritEndsAtMs);
            ApplyDamageToPlayer(victim, dmg.Damage, nowMs);
            events.Add(new CombatEventDto
            {
                Id = Guid.NewGuid().ToString("N")[..8], MapId = attacker.MapId, Kind = "damage",
                SourceId = attacker.CharId, TargetId = victim.CharId, SkillId = skillId,
                X = (float)victim.X, Z = (float)victim.Z, Amount = dmg.Damage, IsCrit = dmg.IsCrit, IsMiss = dmg.IsMiss,
            });
            return;
        }

        // Monster targets (single or AOE)
        var targets = new List<MonsterRuntime>();
        if (isSelfAoe || skill.AoeRadius > 0)
        {
            double cx = attacker.X, cz = attacker.Z;
            if (!isSelfAoe && monsters.TryGetValue(targetId, out var primary) && primary.State != "dead")
            {
                cx = primary.X; cz = primary.Z;
            }
            foreach (var m in monsterGrid.QueryRadius(cx, cz, System.Math.Max(aoeR, 3.0) + 1.5))
            {
                if (m.State == "dead" || m.Hp <= 0) continue;
                if (IsoProjection.Distance2D(cx, cz, m.X, m.Z) <= System.Math.Max(aoeR, 2.5) + 1.2)
                    targets.Add(m);
            }
        }
        else if (monsters.TryGetValue(targetId, out var single) && single.State != "dead" && single.Hp > 0)
        {
            if (IsoProjection.Distance2D(attacker.X, attacker.Z, single.X, single.Z) <= skill.Range + 3.0)
                targets.Add(single);
        }

        foreach (var m in targets)
        {
            attacker.Yaw = (float)System.Math.Atan2(m.X - attacker.X, m.Z - attacker.Z);
            var supp = GameFormulas.ComputeUnderlevelSuppression(attacker.Record.Row.Level, m.Template.Level);
            var hits = System.Math.Max(1, skill.Hits);
            for (int h = 0; h < hits; h++)
            {
                if (m.State == "dead" || m.Hp <= 0) break;
                var dmg = GameFormulas.CalculateDamage(
                    attacker.Stats, m.Template.Def, 0, 0, skill, isPvp: false,
                    forceCrit: nowMs < attacker.GuaranteedCritEndsAtMs,
                    isBossTarget: m.Template.IsBoss,
                    hitChanceBonus: supp.PlayerHitPenalty,
                    minHitChance: supp.PlayerMinHitChance,
                    finalDamageMult: supp.PlayerDamageMult);

                m.TargetCharId = attacker.CharId;
                if (m.State == "idle") m.State = "chase";
                if (!dmg.IsMiss && dmg.Damage > 0)
                {
                    m.Hp = System.Math.Max(0, m.Hp - dmg.Damage);
                    m.DamageByChar[attacker.CharId] = m.DamageByChar.GetValueOrDefault(attacker.CharId) + dmg.Damage;
                    attacker.Record.Row.Rage = System.Math.Min(100, attacker.Record.Row.Rage + (int)System.Math.Round(6 * attacker.Stats.RageGainMult));
                    if (attacker.Stats.LifestealPct > 0)
                    {
                        attacker.Record.Row.Hp = System.Math.Min(attacker.Stats.MaxHp, attacker.Record.Row.Hp + (int)System.Math.Max(1, System.Math.Round(dmg.Damage * attacker.Stats.LifestealPct)));
                    }
                }
                events.Add(new CombatEventDto
                {
                    Id = Guid.NewGuid().ToString("N")[..8], MapId = attacker.MapId, Kind = "damage",
                    SourceId = attacker.CharId, TargetId = m.Id, SkillId = skillId,
                    X = (float)m.X, Z = (float)m.Z, Amount = dmg.Damage, IsCrit = dmg.IsCrit, IsMiss = dmg.IsMiss,
                });
                if (m.Hp <= 0)
                {
                    HandleMonsterKilled(m, attacker, players, loots, lootGrid, nowMs, events);
                    break;
                }
            }
        }
    }

    private static void HandleMonsterKilled(
        MonsterRuntime m,
        PlayerRuntime killer,
        Dictionary<string, PlayerRuntime> players,
        Dictionary<string, LootRuntime> loots,
        SpatialGrid<LootRuntime> lootGrid,
        long nowMs,
        List<CombatEventDto> events)
    {
        m.State = "dead";
        m.Hp = 0;
        m.TargetCharId = null;
        m.RespawnAtMs = nowMs + (long)(System.Math.Max(4, m.Template.RespawnSec) * 1000);
        events.Add(new CombatEventDto
        {
            Id = Guid.NewGuid().ToString("N")[..8], MapId = m.MapId, Kind = "death",
            SourceId = killer.CharId, TargetId = m.Id, X = (float)m.X, Z = (float)m.Z, Label = m.Template.Name,
        });

        // Party EXP sharing within 80m
        var eligible = new List<PlayerRuntime> { killer };
        if (!string.IsNullOrEmpty(killer.PartyId))
        {
            foreach (var p in players.Values)
            {
                if (p.CharId == killer.CharId || p.PartyId != killer.PartyId || p.IsDead) continue;
                if (IsoProjection.Distance2D(p.X, p.Z, m.X, m.Z) <= GameConstants.PartyExpRadius)
                    eligible.Add(p);
            }
        }

        double poolMult = GameFormulas.PartyPoolMultiplier(eligible.Count);
        foreach (var member in eligible)
        {
            QuestSystem.OnKillMonster(member, m.Template.Id);
            if (GameFormulas.IsZeroRewardDelta(member.Record.Row.Level, m.Template.Level)) continue;
            var deltaMult = GameFormulas.LevelDeltaExpMultiplier(member.Record.Row.Level, m.Template.Level);
            var expGain = (long)System.Math.Round(m.Template.Exp * poolMult * deltaMult / eligible.Count);
            ProgressionSystem.GrantExp(member, expGain, nowMs, out var lvEvents);
            events.AddRange(lvEvents);
        }

        // Strict zero-reward rule: player.level - monster.level > ZERO_REWARD_LEVEL_DELTA => zero gold & drops
        if (GameFormulas.IsZeroRewardDelta(killer.Record.Row.Level, m.Template.Level))
        {
            m.DamageByChar.Clear();
            return;
        }

        var rng = Random.Shared;
        var goldBase = rng.Next(m.Template.GoldMin, System.Math.Max(m.Template.GoldMin, m.Template.GoldMax) + 1);
        var goldFinal = (long)System.Math.Round(goldBase * (1.0 + killer.Stats.GoldBonusPct / 100.0));
        if (goldFinal > 0)
        {
            var gLoot = new LootRuntime
            {
                Id = $"l_{Guid.NewGuid():N}"[..12],
                Kind = "gold",
                GoldAmount = goldFinal,
                Label = $"{goldFinal} 碎银",
                Quantity = (int)goldFinal,
                Rarity = "uncommon",
                X = m.X + (rng.NextDouble() - 0.5) * 2.2,
                Z = m.Z + (rng.NextDouble() - 0.5) * 2.2,
                OwnerCharId = killer.CharId,
                CreatedAtMs = nowMs,
                ProtectedUntilMs = nowMs + GameConstants.LootProtectMs,
                ExpiresAtMs = nowMs + GameConstants.LootExpireMs,
            };
            loots[gLoot.Id] = gLoot;
            lootGrid.Update(gLoot.Id, gLoot, gLoot.X, gLoot.Z);
        }

        var totalDmg = System.Math.Max(1L, m.DamageByChar.Values.Sum());
        var dropMult = 1.0 + killer.Stats.DropBonusPct / 100.0;
        foreach (var drop in m.Template.Drops)
        {
            if (rng.NextDouble() > System.Math.Min(1.0, drop.Chance * dropMult)) continue;
            var pickedId = drop.ItemPool is { Count: > 0 }
                ? drop.ItemPool[rng.Next(drop.ItemPool.Count)]
                : drop.ItemId;
            if (!GameDataCatalog.Shared.Items.TryGetValue(pickedId, out var tpl)) continue;
            var qty = rng.Next(drop.MinQty ?? 1, System.Math.Max(drop.MinQty ?? 1, drop.MaxQty ?? 1) + 1);
            var rarity = drop.RarityRoll switch
            {
                "epic_or_legendary" => rng.NextDouble() < 0.3 ? "legendary" : "epic",
                "rare_or_epic" => rng.NextDouble() < 0.35 ? "epic" : "rare",
                _ => tpl.Rarity,
            };
            var owner = killer.CharId;
            if (m.Template.IsBoss)
            {
                // Boss participation >=3% check
                var valid = m.DamageByChar.Where(kv => (double)kv.Value / totalDmg >= GameConstants.BossChestMinDamagePct).Select(kv => kv.Key).ToList();
                if (valid.Count > 0) owner = valid[rng.Next(valid.Count)];
            }
            var iLoot = new LootRuntime
            {
                Id = $"l_{Guid.NewGuid():N}"[..12],
                Kind = "item",
                ItemId = pickedId,
                Label = GameDataCatalog.Shared.GetItemDisplayName(pickedId, killer.Record.Row.Faction),
                Quantity = qty,
                Rarity = rarity,
                X = m.X + (rng.NextDouble() - 0.5) * 3.0,
                Z = m.Z + (rng.NextDouble() - 0.5) * 3.0,
                OwnerCharId = owner,
                CreatedAtMs = nowMs,
                ProtectedUntilMs = nowMs + GameConstants.LootProtectMs,
                ExpiresAtMs = nowMs + GameConstants.LootExpireMs,
            };
            loots[iLoot.Id] = iLoot;
            lootGrid.Update(iLoot.Id, iLoot, iLoot.X, iLoot.Z);
        }
        m.DamageByChar.Clear();
    }

    private static double BOSS_CHEST_MIN_DAMAGE_PCT_Compat() => GameConstants.BossChestMinDamagePct;

    public static void ApplyDamageToPlayer(PlayerRuntime victim, int rawDamage, long nowMs)
    {
        if (victim.IsDead || rawDamage <= 0) return;
        victim.CombatEndsAtMs = nowMs + GameConstants.OutOfCombatDelayMs;
        victim.RecallEndsAtMs = 0; // Taking damage interrupts recall!
        victim.IsMeditating = false;

        int rem = rawDamage;
        if (nowMs < victim.ShieldEndsAtMs && victim.ShieldHp > 0)
        {
            var absorb = System.Math.Min(victim.ShieldHp, rem);
            victim.ShieldHp -= absorb;
            rem -= absorb;
        }
        if (rem > 0)
        {
            victim.Record.Row.Hp = System.Math.Max(0, victim.Record.Row.Hp - rem);
            if (victim.Record.Row.Hp == 0)
            {
                ProgressionSystem.ApplyDeathPenalty(victim);
            }
        }
        victim.SelfDirty = true;
    }

    public static void TickMonsters(
        double dt,
        long nowMs,
        string mapId,
        Dictionary<string, MonsterRuntime> monsters,
        Dictionary<string, PlayerRuntime> players,
        SpatialGrid<MonsterRuntime> monsterGrid,
        List<CombatEventDto> events)
    {
        foreach (var m in monsters.Values)
        {
            if (m.State == "dead")
            {
                if (nowMs >= m.RespawnAtMs)
                {
                    m.State = "idle";
                    m.Hp = m.MaxHp;
                    m.X = m.SpawnX;
                    m.Z = m.SpawnZ;
                    m.TargetCharId = null;
                    m.DamageByChar.Clear();
                    monsterGrid.Update(m.Id, m, m.X, m.Z);
                }
                continue;
            }

            PlayerRuntime? target = null;
            if (!string.IsNullOrEmpty(m.TargetCharId))
            {
                target = players.Values.FirstOrDefault(p => p.CharId == m.TargetCharId && !p.IsDead);
                if (target is null || MapCollision.IsInsideSafeZone(mapId, target.X, target.Z) ||
                    IsoProjection.Distance2D(m.SpawnX, m.SpawnZ, target.X, target.Z) > m.Template.LeashRange)
                {
                    m.TargetCharId = null;
                    m.State = "return";
                    target = null;
                }
            }
            else if (m.IsAggressive)
            {
                double bestD = m.Template.AggroRange;
                foreach (var p in players.Values)
                {
                    if (p.IsDead || MapCollision.IsInsideSafeZone(mapId, p.X, p.Z)) continue;
                    var d = IsoProjection.Distance2D(m.X, m.Z, p.X, p.Z);
                    if (d < bestD) { bestD = d; target = p; }
                }
                if (target is not null) { m.TargetCharId = target.CharId; m.State = "chase"; }
            }

            if (m.State == "return")
            {
                var d = IsoProjection.Distance2D(m.X, m.Z, m.SpawnX, m.SpawnZ);
                if (d < 0.8)
                {
                    m.X = m.SpawnX; m.Z = m.SpawnZ; m.Hp = m.MaxHp; m.State = "idle"; m.DamageByChar.Clear();
                }
                else
                {
                    var step = System.Math.Min(d, m.Template.MoveSpeed * 1.3 * dt);
                    var dx = (m.SpawnX - m.X) / d;
                    var dz = (m.SpawnZ - m.Z) / d;
                    m.X += dx * step; m.Z += dz * step;
                    m.Yaw = (float)System.Math.Atan2(dx, dz);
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
                            Id = Guid.NewGuid().ToString("N")[..8], MapId = mapId, Kind = "damage",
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
                    monsterGrid.Update(m.Id, m, m.X, m.Z);
                }
            }
        }
    }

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
        if (nowMs - p.LastPotionAtMs >= 1200)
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
            foreach (var loot in lootGrid.QueryRadius(p.X, p.Z, 8.0))
            {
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
            double best = cfg.Radius;
            foreach (var m in monsterGrid.QueryRadius(p.X, p.Z, cfg.Radius))
            {
                if (m.State == "dead" || m.Hp <= 0) continue;
                var d = IsoProjection.Distance2D(p.X, p.Z, m.X, m.Z);
                if (d < best) { best = d; target = m; }
            }
            p.AutoTargetMonsterId = target?.Id;
        }
        if (target is null) return;

        var dist = IsoProjection.Distance2D(p.X, p.Z, target.X, target.Z);
        var basicId = GameDataCatalog.Shared.SkillOrderBySect.GetValueOrDefault(p.Record.Row.Sect)?.FirstOrDefault() ?? "blade_putong_zhanji";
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
        else if (nowMs - p.LastAutoAttackAtMs >= 800)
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

    public static bool PickupLoot(PlayerRuntime p, LootRuntime loot, Dictionary<string, LootRuntime> loots, SpatialGrid<LootRuntime> lootGrid, long nowMs)
    {
        if (loot.OwnerCharId is not null && loot.OwnerCharId != p.CharId && nowMs < loot.ProtectedUntilMs) return false;
        if (loot.Kind == "gold")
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

    public static string ExecuteGmCommand(PlayerRuntime p, string cmdLine, long nowMs, Action<string, float, float> requestTransfer)
    {
        var parts = (cmdLine ?? "").Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Length == 0) return "请输入 GM 指令";
        var cmd = parts[0].ToLowerInvariant().TrimStart('/');
        switch (cmd)
        {
            case "level" or "lv":
                if (parts.Length >= 2 && int.TryParse(parts[1], out var lv))
                {
                    p.Record.Row.Level = System.Math.Clamp(lv, 1, GameConstants.MaxLevel);
                    if (parts.Length >= 3 && int.TryParse(parts[2], out var t))
                        p.Record.Row.JobTier = System.Math.Clamp(t, 0, 5);
                    else if (p.Record.Row.Level > 10 && p.Record.Row.JobTier == 0)
                        p.Record.Row.JobTier = GameFormulas.RequiredJobTierForLevel(p.Record.Row.Level);
                    p.Record.Row.QigongPoints = System.Math.Max(p.Record.Row.QigongPoints, GameFormulas.TotalQigongPointsForLevel(p.Record.Row.Level, p.Record.Row.JobTier));
                    p.RecomputeStats(nowMs, false);
                    p.Record.Row.Hp = p.Stats.MaxHp;
                    p.Record.Row.Mp = p.Stats.MaxMp;
                    p.SelfDirty = true;
                    return $"已调整至 Lv.{p.Record.Row.Level}（{p.Record.Row.JobTier}转）";
                }
                return "用法: /lv <1-100>";
            case "gold" or "silver":
                if (parts.Length >= 2 && long.TryParse(parts[1], out var g))
                {
                    p.Record.Row.Gold = System.Math.Max(0, p.Record.Row.Gold + g);
                    p.SelfDirty = true;
                    return $"碎银 +{g}，当前 {p.Record.Row.Gold}";
                }
                return "用法: /gold <数量>";
            case "item":
                if (parts.Length >= 2)
                {
                    var qty = parts.Length >= 3 && int.TryParse(parts[2], out var q) ? System.Math.Clamp(q, 1, 99) : 1;
                    var rarity = parts.Length >= 4 ? parts[3] : null;
                    if (!InventoryHelper.AddItem(p.Record.Items, parts[1], qty, rarity)) return "物品不存在或背包已满";
                    p.SelfDirty = true;
                    return $"已发放 {parts[1]}×{qty}";
                }
                return "用法: /item <itemId> [qty] [rarity]";
            case "tp" or "map":
                if (parts.Length >= 2 && GameDataCatalog.Shared.Maps.TryGetValue(parts[1], out var mc))
                {
                    float tx = (float)mc.SpawnPoint.X;
                    float tz = (float)mc.SpawnPoint.Z;
                    if (parts.Length >= 4 && float.TryParse(parts[2], out var px) && float.TryParse(parts[3], out var pz))
                    {
                        tx = px;
                        tz = pz;
                    }
                    requestTransfer(mc.Id, tx, tz);
                    return $"正在传送至 {mc.Name} ({tx:F0}, {tz:F0})";
                }
                return "用法: /tp <mapId> [x] [z]";
            case "heal":
                p.RecomputeStats(nowMs, false);
                p.Record.Row.Hp = p.Stats.MaxHp;
                p.Record.Row.Mp = p.Stats.MaxMp;
                p.Record.Row.Rage = 100;
                p.IsDead = false;
                p.SelfDirty = true;
                return "已满血满蓝满怒！";
            case "faction":
                if (parts.Length >= 2 && parts[1] is ("righteous" or "evil" or "none"))
                {
                    p.Record.Row.Faction = parts[1];
                    p.SelfDirty = true;
                    return $"阵营已切换为 {parts[1]}";
                }
                return "用法: /faction <righteous|evil|none>";
            case "clearcd":
                p.Cooldowns.Clear();
                p.RecallCooldownEndsAtMs = 0;
                p.SelfDirty = true;
                return "全部技能冷却已清除";
            default:
                return $"未知 GM 指令：{cmd}（支持: lv/gold/item/tp/heal/faction/clearcd）";
        }
    }
}
