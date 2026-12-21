using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Math;

namespace InkSnow.Server.Systems;

public static partial class CombatAndAiSystem
{
    private static bool HasNearbyPlayer(double x, double z, double maxDistSq, Dictionary<string, PlayerRuntime> players)
    {
        foreach (var p in players.Values)
        {
            double dx = p.X - x;
            double dz = p.Z - z;
            if (dx * dx + dz * dz <= maxDistSq) return true;
        }
        return false;
    }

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
        long tickCount = 0,
        Dictionary<string, LootRuntime>? loots = null,
        SpatialGrid<LootRuntime>? lootGrid = null)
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
                    if (m.Hp < m.MaxHp)
                        m.Hp = System.Math.Min(m.MaxHp, m.Hp + (int)System.Math.Max(1, System.Math.Ceiling(m.MaxHp * 0.25 * dt)));
                    m.MovedOrChangedThisTick = true;
                    monsterGrid.Update(m.Id, m, m.X, m.Z);
                }
                continue;
            }

            if (m.State == "idle" && target is null && players.Count > 0)
            {
                if ((tickCount + m.NetId * 7L) % 60 == 0
                    && HasNearbyPlayer(m.X, m.Z, 110.0 * 110.0, players)
                    && Random.Shared.NextDouble() < 0.65)
                {
                    var rng = Random.Shared;
                    var wx = m.SpawnX + (rng.NextDouble() * 2.0 - 1.0) * 6.5;
                    var wz = m.SpawnZ + (rng.NextDouble() * 2.0 - 1.0) * 6.5;
                    var safe = MapCollision.ResolveMapMovement(mapId, m.X, m.Z, wx, wz);
                    m.WanderX = safe.X;
                    m.WanderZ = safe.Z;
                }
                var wdx = m.WanderX - m.X;
                var wdz = m.WanderZ - m.Z;
                var wdSq = wdx * wdx + wdz * wdz;
                if (wdSq > 0.25)
                {
                    var wd = System.Math.Sqrt(wdSq);
                    var step = System.Math.Min(wd, m.Template.MoveSpeed * 0.45 * dt);
                    var dx = wdx / wd;
                    var dz = wdz / wd;
                    var moved = MapCollision.ResolveMapMovement(mapId, m.X, m.Z, m.X + dx * step, m.Z + dz * step);
                    if (IsoProjection.Distance2D(m.X, m.Z, moved.X, moved.Z) < step * 0.2)
                    {
                        m.WanderX = m.X;
                        m.WanderZ = m.Z;
                    }
                    else
                    {
                        m.X = moved.X;
                        m.Z = moved.Z;
                        m.Yaw = (float)System.Math.Atan2(dx, dz);
                        m.MovedOrChangedThisTick = true;
                        monsterGrid.Update(m.Id, m, m.X, m.Z);
                    }
                }
                else if (wdSq > 0)
                {
                    m.WanderX = m.X;
                    m.WanderZ = m.Z;
                }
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
                        double hitChance = System.Math.Clamp(0.88 + supp.MonsterHitBonus - target.Stats.Dodge * 0.0025, 0.20, 0.95);
                        if (Random.Shared.NextDouble() > hitChance)
                        {
                            events.Add(new CombatEventDto
                            {
                                Id = NextEventId(), MapId = mapId, Kind = CombatEventKind.Damage,
                                SourceId = m.Id, TargetId = target.CharId,
                                X = (float)target.X, Z = (float)target.Z, Amount = 0, IsMiss = true,
                            });
                            TriggerYihuaOnDodge(target);
                            if (nowMs < target.DodgeCounterEndsAtMs && m.State != "dead" && m.Hp > 0)
                            {
                                var counterDmg = (int)System.Math.Max(1, System.Math.Round((target.Stats.AtkMin + target.Stats.AtkMax) * 0.62 - m.Template.Def * 0.35));
                                m.Hp = System.Math.Max(0, m.Hp - counterDmg);
                                m.DamageByChar[target.CharId] = m.DamageByChar.GetValueOrDefault(target.CharId) + counterDmg;
                                m.MovedOrChangedThisTick = true;
                                events.Add(new CombatEventDto
                                {
                                    Id = NextEventId(), MapId = mapId, Kind = CombatEventKind.Damage,
                                    SourceId = target.CharId, TargetId = m.Id,
                                    X = (float)m.X, Z = (float)m.Z, Amount = counterDmg,
                                });
                                if (m.Hp <= 0 && loots is not null && lootGrid is not null)
                                    HandleMonsterKilled(m, target, players, loots, lootGrid, nowMs, events);
                            }
                        }
                        else
                        {
                            var raw = System.Math.Max(1.0, m.Template.Atk * supp.MonsterDamageMult - target.Stats.Def * 0.45);
                            var dmg = (int)System.Math.Max(1, System.Math.Round(raw * (1.0 - target.Stats.DamageReduction)));
                            ApplyDamageToPlayer(target, dmg, nowMs);
                            events.Add(new CombatEventDto
                            {
                                Id = NextEventId(), MapId = mapId, Kind = CombatEventKind.Damage,
                                SourceId = m.Id, TargetId = target.CharId,
                                X = (float)target.X, Z = (float)target.Z, Amount = dmg,
                            });
                            if (!target.IsDead && target.Stats.ReflectChance > 0 && Random.Shared.NextDouble() < target.Stats.ReflectChance && m.Hp > 0)
                            {
                                var reflDmg = (int)System.Math.Max(1, System.Math.Round(dmg * 0.35));
                                m.Hp = System.Math.Max(0, m.Hp - reflDmg);
                                m.DamageByChar[target.CharId] = m.DamageByChar.GetValueOrDefault(target.CharId) + reflDmg;
                                m.MovedOrChangedThisTick = true;
                                events.Add(new CombatEventDto
                                {
                                    Id = NextEventId(), MapId = mapId, Kind = CombatEventKind.Damage,
                                    SourceId = target.CharId, TargetId = m.Id,
                                    X = (float)m.X, Z = (float)m.Z, Amount = reflDmg,
                                });
                                if (m.Hp <= 0 && loots is not null && lootGrid is not null)
                                    HandleMonsterKilled(m, target, players, loots, lootGrid, nowMs, events);
                            }
                        }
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
        SpatialGrid<PlayerRuntime> playerGrid,
        SpatialGrid<MonsterRuntime> monsterGrid,
        SpatialGrid<LootRuntime> lootGrid,
        List<CombatEventDto> events)
    {
        var cfg = p.Record.AutoSettings;
        if (!cfg.Enabled && !p.WaitingForRecall) return;
        if (p.IsDead || p.Stall is not null || MapCollision.IsInsideSafeZone(p.MapId, p.X, p.Z))
        {
            p.WaitingForRecall = false;
            return;
        }
        var cat = GameDataCatalog.Shared;
        bool Available(string id) => cat.Items[id].LevelReq <= p.Record.Row.Level &&
            p.Record.Items.Exists(i => i.ItemId == id && !i.Locked && i.EquippedSlot is null && i.Quantity > 0);
        var hpId = cat.HpPotionIds.FirstOrDefault(Available);
        if (cfg.Enabled && nowMs - p.LastPotionAtMs >= GameConstants.AutoPotionCooldownMs)
        {
            if (p.Record.Row.Hp * 100.0 / System.Math.Max(1, p.Stats.MaxHp) <= cfg.HpPotionPct)
            {
                if (hpId is not null && UseConsumable(p, hpId, nowMs)) p.LastPotionAtMs = nowMs;
            }
            else if (p.Record.Row.Mp * 100.0 / System.Math.Max(1, p.Stats.MaxMp) <= cfg.MpPotionPct)
            {
                var mpId = cat.MpPotionIds.FirstOrDefault(Available);
                if (mpId is not null && UseConsumable(p, mpId, nowMs)) p.LastPotionAtMs = nowMs;
            }
        }

        if (cfg.ReturnWhenLowHp && hpId is null && p.Record.Row.Hp * 100.0 / System.Math.Max(1, p.Stats.MaxHp) <= cfg.ReturnHpPct)
        {
            if (!p.WaitingForRecall)
            {
                cfg.Enabled = false;
                p.AutoTargetMonsterId = null;
                p.WaitingForRecall = true;
                p.SelfDirty = true;
                p.SendNotice("info", "气血危急且无可用药品，已停挂，脱战后回城。移动可取消。");
            }
            if (nowMs >= p.CombatEndsAtMs && nowMs >= p.RecallCooldownEndsAtMs && p.RecallEndsAtMs == 0)
            {
                p.WaitingForRecall = false;
                p.RecallStartedAtMs = nowMs;
                p.RecallEndsAtMs = nowMs + GameConstants.RecallSkillCastMs;
                p.SelfDirty = true;
            }
            return;
        }
        p.WaitingForRecall = false;
        if (!cfg.Enabled) return;

        // Auto rage burst
        if (cfg.UseBurst && !p.IsRageActive && p.Record.Row.Rage >= GameConstants.MaxRage)
        {
            p.Record.Row.Rage = 0;
            p.IsRageActive = true;
            p.RageEndsAtMs = nowMs + (long)((GameConstants.RageBaseDurationSec + p.Stats.RageDurationBonusSec) * 1000);
            p.RecomputeStats(nowMs);
            p.SelfDirty = true;
        }

        // Auto pickup with category/rarity filter + post-pickup auto sell/salvage
        if (cfg.AutoPickup)
        {
            var nearbyLoots = GetLootQueryBuf();
            lootGrid.QueryRadius(p.X, p.Z, 8.0, nearbyLoots);
            for (int i = 0; i < nearbyLoots.Count; i++)
            {
                var loot = nearbyLoots[i];
                if (loot.OwnerCharId is not null && loot.OwnerCharId != p.CharId && nowMs < loot.ProtectedUntilMs) continue;
                if (!ShouldAutoPickup(cfg, loot)) continue;
                if (PickupLoot(p, loot, loots, lootGrid, nowMs))
                {
                    if (loot.Kind == LootKind.Item) TryAutoProcessBag(p, cfg);
                    break;
                }
            }
        }

        // Pick or pursue target monster (skip over-leveled dangerous monsters)
        MonsterRuntime? target = null;
        if (!string.IsNullOrEmpty(p.AutoTargetMonsterId) && monsters.TryGetValue(p.AutoTargetMonsterId, out var cur) && cur.State != "dead")
        {
            target = cur;
        }
        else
        {
            int bestPriority = -1;
            double bestSq = cfg.Radius * cfg.Radius;
            var nearbyMonsters = GetMonsterQueryBuf();
            monsterGrid.QueryRadius(p.X, p.Z, cfg.Radius, nearbyMonsters);
            for (int i = 0; i < nearbyMonsters.Count; i++)
            {
                var m = nearbyMonsters[i];
                if (m.State == "dead" || m.Hp <= 0) continue;
                if (m.Template.Level - p.Record.Row.Level > GameConstants.ZeroRewardLevelDelta) continue;
                var dx = p.X - m.X;
                var dz = p.Z - m.Z;
                var dSq = dx * dx + dz * dz;
                if (dSq > cfg.Radius * cfg.Radius) continue;
                var priority = QuestSystem.HuntPriority(p, m.Template.Id);
                if (priority == 0 && GameFormulas.IsZeroRewardDelta(p.Record.Row.Level, m.Template.Level)) continue;
                if (priority > bestPriority || (priority == bestPriority && dSq < bestSq))
                {
                    bestSq = dSq;
                    bestPriority = priority;
                    target = m;
                }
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
            double movedDist = IsoProjection.Distance2D(p.X, p.Z, moved.X, moved.Z);
            if (movedDist < step * 0.25)
            {
                var sideL = MapCollision.ResolveMapMovement(p.MapId, p.X, p.Z, p.X - dz * step, p.Z + dx * step);
                var sideR = MapCollision.ResolveMapMovement(p.MapId, p.X, p.Z, p.X + dz * step, p.Z - dx * step);
                double dL = IsoProjection.Distance2D(p.X, p.Z, sideL.X, sideL.Z);
                double dR = IsoProjection.Distance2D(p.X, p.Z, sideR.X, sideR.Z);
                if (dL >= step * 0.25 || dR >= step * 0.25)
                {
                    bool pickL = dL >= dR;
                    moved = pickL ? sideL : sideR;
                    double sdx = pickL ? -dz : dz;
                    double sdz = pickL ? dx : -dx;
                    dx = sdx;
                    dz = sdz;
                    movedDist = System.Math.Max(dL, dR);
                }
            }
            if (movedDist < step * 0.25)
            {
                p.AutoStuckTicks++;
                if (p.AutoStuckTicks > 25)
                {
                    p.AutoTargetMonsterId = null;
                    p.AutoStuckTicks = 0;
                }
            }
            else
            {
                p.AutoStuckTicks = 0;
                p.X = moved.X; p.Z = moved.Z;
                p.Yaw = (float)System.Math.Atan2(dx, dz);
                playerGrid.Update(p.CharId, p, p.X, p.Z);
                p.MovedOrChangedThisTick = true;
            }
        }
        else if (nowMs - p.LastAutoAttackAtMs >= GameConstants.AutoAttackIntervalMs)
        {
            p.AutoStuckTicks = 0;
            p.Yaw = (float)System.Math.Atan2(target.X - p.X, target.Z - p.Z);
            p.LastAutoAttackAtMs = nowMs;
            HandleAttack(p, "monster", target.Id, chosenSkill, players, monsters, loots, monsterGrid, lootGrid, nowMs, playerGrid, out var atkEvents);
            events.AddRange(atkEvents);
        }
    }

    public static bool UseConsumable(PlayerRuntime p, string itemId, long nowMs)
    {
        if (!GameDataCatalog.Shared.Items.TryGetValue(itemId, out var tpl)) return false;
        if (p.IsDead || p.Record.Row.Level < tpl.LevelReq) return false;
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
    public static bool PickupLoot(PlayerRuntime p, LootRuntime loot, Dictionary<string, LootRuntime> loots, SpatialGrid<LootRuntime> lootGrid, long nowMs, bool sendNotice = true)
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
                if (sendNotice) p.SendNotice("error", "背包已满，无法拾取");
                return false;
            }
        }
        if (loot.Kind == LootKind.Item) QuestSystem.SyncNonKillObjectives(p);
        loots.Remove(loot.Id);
        lootGrid.Remove(loot.Id);
        p.SelfDirty = true;
        if (sendNotice) p.SendNotice("info", $"拾取：{loot.Label}");
        return true;
    }

    public static int PickupAllNearbyLoot(PlayerRuntime p, Dictionary<string, LootRuntime> loots, SpatialGrid<LootRuntime> lootGrid, long nowMs, double radius = 8.0)
    {
        if (p.IsDead || p.Stall is not null) return 0;
        var nearby = GetLootQueryBuf();
        lootGrid.QueryRadius(p.X, p.Z, radius, nearby);
        double maxDistSq = radius * radius;
        var candidates = new List<LootRuntime>();
        for (int i = 0; i < nearby.Count; i++)
        {
            var l = nearby[i];
            double dx = l.X - p.X, dz = l.Z - p.Z;
            if (dx * dx + dz * dz <= maxDistSq) candidates.Add(l);
        }
        if (candidates.Count == 0) return 0;

        // 优先拾取碎银（即使背包满也可入账），再按距离由近及远
        candidates.Sort((a, b) =>
        {
            bool ag = a.Kind == LootKind.Gold;
            bool bg = b.Kind == LootKind.Gold;
            if (ag != bg) return ag ? -1 : 1;
            double da = (a.X - p.X) * (a.X - p.X) + (a.Z - p.Z) * (a.Z - p.Z);
            double db = (b.X - p.X) * (b.X - p.X) + (b.Z - p.Z) * (b.Z - p.Z);
            return da.CompareTo(db);
        });

        int pickedCount = 0;
        int protectedSkipped = 0;
        long totalGold = 0;
        bool bagFull = false;
        var pickedLabels = new List<string>();

        for (int i = 0; i < candidates.Count; i++)
        {
            var loot = candidates[i];
            if (loot.OwnerCharId is not null && loot.OwnerCharId != p.CharId && nowMs < loot.ProtectedUntilMs)
            {
                protectedSkipped++;
                continue;
            }
            if (loot.Kind == LootKind.Item && bagFull) continue;

            bool isGold = loot.Kind == LootKind.Gold;
            long goldAmt = loot.GoldAmount;
            string label = loot.Label;
            if (PickupLoot(p, loot, loots, lootGrid, nowMs, sendNotice: false))
            {
                pickedCount++;
                if (isGold) totalGold += goldAmt;
                else pickedLabels.Add(label);
            }
            else if (!isGold)
            {
                bagFull = true;
            }
        }

        if (pickedCount == 1)
        {
            p.SendNotice("info", $"拾取：{(totalGold > 0 ? $"{totalGold} 碎银" : pickedLabels[0])}");
        }
        else if (pickedCount > 1)
        {
            var parts = new List<string>(4);
            if (totalGold > 0) parts.Add($"{totalGold} 碎银");
            int takeItems = System.Math.Min(3, pickedLabels.Count);
            for (int i = 0; i < takeItems; i++) parts.Add(pickedLabels[i]);
            var suffix = pickedLabels.Count > takeItems ? " 等" : "";
            p.SendNotice("info", $"一键拾取 {pickedCount} 件：{string.Join("、", parts)}{suffix}");
        }

        if (bagFull)
            p.SendNotice("error", "背包已满，部分物品未能拾取");
        else if (pickedCount == 0 && protectedSkipped > 0)
            p.SendNotice("info", "附近掉落物正处于他人归属保护期");

        return pickedCount;
    }

    private static bool ShouldAutoPickup(AutoSettings cfg, LootRuntime loot)
    {
        if (loot.Kind == LootKind.Gold || string.IsNullOrEmpty(loot.ItemId)) return true;
        if (!GameDataCatalog.Shared.Items.TryGetValue(loot.ItemId, out var tpl)) return true;
        if (tpl.Category == ItemCategory.Material) return cfg.PickupMaterials;
        if (tpl.Category == ItemCategory.Consumable) return cfg.PickupPotions;
        if (tpl.Category.IsEquipment())
        {
            return loot.Rarity switch
            {
                ItemRarity.Common => cfg.PickupCommon,
                ItemRarity.Uncommon => cfg.PickupUncommon,
                ItemRarity.Rare => cfg.PickupRare,
                ItemRarity.Epic => cfg.PickupEpic,
                ItemRarity.Legendary => cfg.PickupLegendary,
                _ => true,
            };
        }
        return true;
    }

    private static void TryAutoProcessBag(PlayerRuntime p, AutoSettings cfg)
    {
        if (!cfg.AutoSellCommon && !cfg.AutoSalvageCommon && !cfg.AutoSalvageUncommon) return;
        var cat = GameDataCatalog.Shared;
        var items = p.Record.Items;
        for (int i = items.Count - 1; i >= 0; i--)
        {
            var it = items[i];
            if (it.EquippedSlot is not null || !it.SlotType.IsEquipment() || it.Locked || it.EnhanceLevel > 0) continue;
            if (cfg.AutoSellCommon && it.Rarity == ItemRarity.Common)
            {
                p.Record.Row.Gold += GameFormulas.ComputeItemUnitSellPrice(it) * it.Quantity;
                items.RemoveAt(i);
                p.SelfDirty = true;
                continue;
            }
            bool shouldSalvage = (cfg.AutoSalvageCommon && it.Rarity == ItemRarity.Common)
                || (cfg.AutoSalvageUncommon && it.Rarity <= ItemRarity.Uncommon);
            if (!shouldSalvage) continue;
            if (cfg.AutoSalvageOtherSect && cat.Items.TryGetValue(it.ItemId, out var tpl))
            {
                bool isOtherSect = !string.IsNullOrEmpty(tpl.SectReq) && !string.Equals(tpl.SectReq, p.Record.Row.Sect, StringComparison.Ordinal);
                bool isOtherArmor = !string.IsNullOrEmpty(tpl.ArmorClassReq) && cat.Sects.TryGetValue(p.Record.Row.Sect, out var sc)
                    && !string.Equals(sc.ArmorClass, tpl.ArmorClassReq, StringComparison.Ordinal);
                if (!isOtherSect && !isOtherArmor) continue;
            }
            var y = GameFormulas.ComputeSalvageYield(it);
            items.RemoveAt(i);
            if (y.Fragments > 0) InventoryHelper.AddItem(items, ItemIds.EnhanceFragment, y.Fragments);
            if (y.RerollStones > 0) InventoryHelper.AddItem(items, ItemIds.RerollStone, y.RerollStones);
            if (y.RefinedIron > 0) InventoryHelper.AddItem(items, ItemIds.RefinedIron, y.RefinedIron);
            if (y.ColdCrystal > 0) InventoryHelper.AddItem(items, ItemIds.ColdCrystal, y.ColdCrystal);
            p.Record.Row.Gold += y.Silver;
            p.SelfDirty = true;
        }
    }
}
