using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Math;

namespace InkSnow.Server.Systems;

/// <summary>
/// 服务端权威战斗、刷怪与掉落结算系统：客户端只上报意图，伤害/暴击/掉落/死亡惩罚全部在此裁决。
/// </summary>
public static partial class CombatAndAiSystem
{
    private static long _eventSeq;
    private static string NextEventId() => Interlocked.Increment(ref _eventSeq).ToString("x");

    [ThreadStatic] private static List<PlayerRuntime>? t_playerQueryBuf;
    [ThreadStatic] private static List<MonsterRuntime>? t_monsterQueryBuf;
    [ThreadStatic] private static List<LootRuntime>? t_lootQueryBuf;

    private static List<PlayerRuntime> GetPlayerQueryBuf()
    {
        var buf = t_playerQueryBuf ??= new List<PlayerRuntime>(32);
        buf.Clear();
        return buf;
    }

    private static List<MonsterRuntime> GetMonsterQueryBuf()
    {
        var buf = t_monsterQueryBuf ??= new List<MonsterRuntime>(32);
        buf.Clear();
        return buf;
    }

    private static List<LootRuntime> GetLootQueryBuf()
    {
        var buf = t_lootQueryBuf ??= new List<LootRuntime>(32);
        buf.Clear();
        return buf;
    }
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
                // 在任务寻路落点左右各留一只，避免首领分散在边缘，默认半径内无目标。
                if (mapId == "starter_village" && i < 2)
                {
                    var offset = System.Math.Min(8.0, (zone.XMax - zone.XMin) / 4.0);
                    sx = (zone.XMin + zone.XMax) / 2.0 + (i == 0 ? -offset : offset);
                    sz = (zone.ZMin + zone.ZMax) / 2.0;
                }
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
                    // 玩法红线：新手村（AllMonstersPassive）强制被动反击，避免新人落地即被围攻
                    IsAggressive = !allPassive && tpl.AggroRange > 0,
                    AiPhase = seq & 3,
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
        out List<CombatEventDto> events) =>
        HandleAttack(attacker, targetType, targetId, skillId, players, monsters, loots, monsterGrid, lootGrid, nowMs, null, out events);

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
        SpatialGrid<PlayerRuntime>? playerGrid,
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

        var rawMpCost = attacker.Record.Row.JobTier >= 4 && skill.MpCostTier4.HasValue ? skill.MpCostTier4.Value : skill.MpCost;
        var taijiLv = attacker.GetEffectiveQigongLevel("md_taiji");
        if (taijiLv > 0) rawMpCost *= System.Math.Max(0.60, 1.0 - taijiLv * 0.01);
        var mpCost = (int)System.Math.Round(rawMpCost);
        if (attacker.Record.Row.Mp < mpCost)
        {
            attacker.SendNotice("error", "内力不足");
            return;
        }

        bool isSelfAoe = cat.SelfCenteredAoeSkillIds.Contains(skillId);
        bool isSupportSkill = skill.HealSelfPct is > 0 || skill.HealAllyPct is > 0 || skill.ShieldMaxHpPct is > 0;
        if (targetType == "monster" && !isSelfAoe && skill.AoeRadius <= 0 && !isSupportSkill)
        {
            if (!monsters.TryGetValue(targetId, out var checkTarget) || checkTarget.State == "dead" || checkTarget.Hp <= 0)
                return;
            if (IsoProjection.Distance2D(attacker.X, attacker.Z, checkTarget.X, checkTarget.Z) > skill.Range + 4.5)
            {
                attacker.SendNotice("error", "目标距离过远");
                return;
            }
        }

        attacker.Record.Row.Mp -= mpCost;
        attacker.IsMeditating = false;
        attacker.IsDancing = false;
        attacker.RecallEndsAtMs = 0;
        attacker.CombatEndsAtMs = nowMs + GameConstants.OutOfCombatDelayMs;
        var effCdMs = (long)(skill.CooldownSec * 1000.0 * (1.0 - attacker.Stats.CooldownReduction));
        var huifengLv = skill.Hotkey != "A" ? attacker.GetEffectiveQigongLevel("sw_huifeng") : 0;
        if (huifengLv > 0 && Random.Shared.NextDouble() < System.Math.Min(0.32, huifengLv * 0.008))
            effCdMs /= 2;
        attacker.Cooldowns[skillId] = nowMs + System.Math.Max(250, effCdMs);
        attacker.SelfDirty = true;

        // Support / Shield / Self buffs
        bool isPvpContext = targetType == "player" || nowMs < attacker.PvpCombatEndsAtMs;
        double xisuiMult = 1.0 + attacker.GetEffectiveQigongLevel("md_xisui") * 0.012;
        double lingdunMult = 1.0 + attacker.GetEffectiveQigongLevel("md_lingdun") * 0.015;
        if (skill.HealSelfPct is > 0 || skill.HealAllyPct is > 0 || skill.ShieldMaxHpPct is > 0)
        {
            if (skill.HealSelfPct is > 0)
            {
                var rawHeal = attacker.Stats.MaxHp * skill.HealSelfPct.Value / 100.0 * xisuiMult;
                var heal = (int)System.Math.Round(GameFormulas.ScalePvpHealOrShield(rawHeal, isPvpContext));
                attacker.Record.Row.Hp = System.Math.Min(attacker.Stats.MaxHp, attacker.Record.Row.Hp + heal);
                events.Add(new CombatEventDto { Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Heal, SourceId = attacker.CharId, TargetId = attacker.CharId, SkillId = skillId, X = (float)attacker.X, Z = (float)attacker.Z, Amount = heal });
            }
            if (skill.HealAllyPct is > 0 && !string.IsNullOrEmpty(attacker.PartyId))
            {
                foreach (var ally in players.Values)
                {
                    if (ally.CharId == attacker.CharId || ally.PartyId != attacker.PartyId || ally.IsDead) continue;
                    if (IsoProjection.Distance2D(attacker.X, attacker.Z, ally.X, ally.Z) > 20.0) continue;
                    var rawAllyHeal = ally.Stats.MaxHp * skill.HealAllyPct.Value / 100.0 * xisuiMult;
                    var allyHeal = (int)System.Math.Round(GameFormulas.ScalePvpHealOrShield(rawAllyHeal, isPvpContext || nowMs < ally.PvpCombatEndsAtMs));
                    ally.Record.Row.Hp = System.Math.Min(ally.Stats.MaxHp, ally.Record.Row.Hp + allyHeal);
                    ally.SelfDirty = true;
                    events.Add(new CombatEventDto { Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Heal, SourceId = attacker.CharId, TargetId = ally.CharId, SkillId = skillId, X = (float)ally.X, Z = (float)ally.Z, Amount = allyHeal });
                }
            }
            if (skill.ShieldMaxHpPct is > 0)
            {
                var rawShield = attacker.Stats.MaxHp * skill.ShieldMaxHpPct.Value / 100.0 * lingdunMult;
                var shield = (int)System.Math.Round(GameFormulas.ScalePvpHealOrShield(rawShield, isPvpContext));
                attacker.ShieldHp = System.Math.Max(attacker.ShieldHp, shield);
                attacker.ShieldEndsAtMs = nowMs + GameConstants.ShieldDurationMs;
            }
            if (skillId == SkillIds.BladeBattleShout)
            {
                attacker.BattleShoutEndsAtMs = nowMs + GameConstants.BattleShoutDurationMs;
                attacker.RecomputeStats(nowMs);
            }
        }
        if (skill.GuaranteedCritSec is > 0) attacker.GuaranteedCritEndsAtMs = nowMs + (long)(skill.GuaranteedCritSec.Value * 1000);
        if (skill.DodgeCounterSec is > 0) attacker.DodgeCounterEndsAtMs = nowMs + (long)(skill.DodgeCounterSec.Value * 1000);

        // 门派位移：弓手后撤与长距单体突进贴脸
        if (skill.BackstepMeters is > 0)
        {
            var bx = attacker.X - System.Math.Sin(attacker.Yaw) * skill.BackstepMeters.Value;
            var bz = attacker.Z - System.Math.Cos(attacker.Yaw) * skill.BackstepMeters.Value;
            var moved = MapCollision.ResolveMapMovement(attacker.MapId, attacker.X, attacker.Z, bx, bz);
            attacker.X = moved.X;
            attacker.Z = moved.Z;
            playerGrid?.Update(attacker.CharId, attacker, attacker.X, attacker.Z);
            attacker.MovedOrChangedThisTick = true;
        }
        else if (targetType == "monster" && skill.Range >= 6.5 && skill.AoeRadius <= 0 && !skill.IsToggle
            && monsters.TryGetValue(targetId, out var dashTarget) && dashTarget.State != "dead")
        {
            var d = IsoProjection.Distance2D(attacker.X, attacker.Z, dashTarget.X, dashTarget.Z);
            if (d > 3.0 && d <= skill.Range + 2.0)
            {
                var dx = (dashTarget.X - attacker.X) / d;
                var dz = (dashTarget.Z - attacker.Z) / d;
                var nx = dashTarget.X - dx * 1.8;
                var nz = dashTarget.Z - dz * 1.8;
                var moved = MapCollision.ResolveMapMovement(attacker.MapId, attacker.X, attacker.Z, nx, nz);
                attacker.X = moved.X;
                attacker.Z = moved.Z;
                attacker.Yaw = (float)System.Math.Atan2(dx, dz);
                playerGrid?.Update(attacker.CharId, attacker, attacker.X, attacker.Z);
                attacker.MovedOrChangedThisTick = true;
            }
        }

        // Emit skill visual event
        events.Add(new CombatEventDto
        {
            Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Skill,
            SourceId = attacker.CharId, TargetId = targetId, SkillId = skillId,
            Sect = attacker.Record.Row.Sect, Faction = attacker.Record.Row.Faction,
            X = (float)attacker.X, Z = (float)attacker.Z,
            OriginX = (float)attacker.X, OriginZ = (float)attacker.Z,
            Radius = (float)(skill.AoeRadius + attacker.Stats.AoeRadiusBonus),
        });

        double aoeR = skill.AoeRadius + attacker.Stats.AoeRadiusBonus;

        // 仅允许同一地图内且符合自愿 PK 矩阵的敌对侠客交手，避免跨队/安全区误伤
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

            attacker.PvpCombatEndsAtMs = nowMs + GameConstants.OutOfCombatDelayMs;
            victim.PvpCombatEndsAtMs = nowMs + GameConstants.OutOfCombatDelayMs;

            double pvpDist = IsoProjection.Distance2D(attacker.X, attacker.Z, victim.X, victim.Z);
            double pvpPartyMult = 1.0 + GetPartyShennongBonus(attacker, players);
            int pvpHits = skill.Hotkey == "A" && attacker.Stats.ComboChance > 0 && Random.Shared.NextDouble() < attacker.Stats.ComboChance ? 2 : 1;
            for (int h = 0; h < pvpHits; h++)
            {
                if (victim.IsDead) break;
                var (extraMult, extraCrit) = ComputeConditionalQigongAttackBonus(attacker, pvpDist);
                var dmg = GameFormulas.CalculateDamage(
                    attacker.Stats, victim.Stats.Def, victim.Stats.Dodge, victim.Stats.DamageReduction,
                    skill, isPvp: true,
                    forceCrit: nowMs < attacker.GuaranteedCritEndsAtMs || extraCrit,
                    finalDamageMult: pvpPartyMult * extraMult);
                if (!dmg.IsMiss && dmg.Damage > 0)
                {
                    var (finalDmg, finalCrit) = ApplyHitQigongProcs(attacker, dmg.Damage, dmg.IsCrit);
                    ApplyDamageToPlayer(victim, finalDmg, nowMs);
                    if (attacker.Stats.LifestealPct > 0)
                    {
                        var ls = (int)System.Math.Round(GameFormulas.ScalePvpHealOrShield(finalDmg * attacker.Stats.LifestealPct, true));
                        if (ls > 0) attacker.Record.Row.Hp = System.Math.Min(attacker.Stats.MaxHp, attacker.Record.Row.Hp + ls);
                    }
                    events.Add(new CombatEventDto
                    {
                        Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Damage,
                        SourceId = attacker.CharId, TargetId = victim.CharId, SkillId = skillId,
                        X = (float)victim.X, Z = (float)victim.Z, Amount = finalDmg, IsCrit = finalCrit, IsMiss = false,
                    });
                    // 回马一枪 / 无明暗矢 追击（PVP）
                    if (!victim.IsDead && skill.Hotkey != "A")
                    {
                        var chaseDmg = RollFollowUpQigongDamage(attacker, victim.Stats.Def, isPvp: true);
                        if (chaseDmg > 0)
                        {
                            ApplyDamageToPlayer(victim, chaseDmg, nowMs);
                            events.Add(new CombatEventDto
                            {
                                Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Damage,
                                SourceId = attacker.CharId, TargetId = victim.CharId, SkillId = skillId,
                                X = (float)victim.X, Z = (float)victim.Z, Amount = chaseDmg,
                            });
                        }
                    }
                    if (!victim.IsDead && victim.Stats.ReflectChance > 0 && Random.Shared.NextDouble() < victim.Stats.ReflectChance)
                    {
                        var refl = (int)System.Math.Max(1, System.Math.Round(finalDmg * 0.35));
                        ApplyDamageToPlayer(attacker, refl, nowMs);
                        events.Add(new CombatEventDto
                        {
                            Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Damage,
                            SourceId = victim.CharId, TargetId = attacker.CharId,
                            X = (float)attacker.X, Z = (float)attacker.Z, Amount = refl,
                        });
                    }
                }
                else
                {
                    events.Add(new CombatEventDto
                    {
                        Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Damage,
                        SourceId = attacker.CharId, TargetId = victim.CharId, SkillId = skillId,
                        X = (float)victim.X, Z = (float)victim.Z, Amount = 0, IsMiss = true,
                    });
                    TriggerYihuaOnDodge(victim);
                    if (nowMs < victim.DodgeCounterEndsAtMs)
                    {
                        var counterDmg = (int)System.Math.Max(1, System.Math.Round((victim.Stats.AtkMin + victim.Stats.AtkMax) * 0.5 * GameConstants.PvpDamageMult));
                        ApplyDamageToPlayer(attacker, counterDmg, nowMs);
                        events.Add(new CombatEventDto
                        {
                            Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Damage,
                            SourceId = victim.CharId, TargetId = attacker.CharId,
                            X = (float)attacker.X, Z = (float)attacker.Z, Amount = counterDmg,
                        });
                    }
                }
            }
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
            var queryMonsters = GetMonsterQueryBuf();
            var radius = System.Math.Max(aoeR, 3.0) + 1.5;
            var hitRadius = System.Math.Max(aoeR, 2.5) + 1.2;
            var hitRadiusSq = hitRadius * hitRadius;
            monsterGrid.QueryRadius(cx, cz, radius, queryMonsters);
            foreach (var m in queryMonsters)
            {
                if (m.State == "dead" || m.Hp <= 0) continue;
                var dx = cx - m.X;
                var dz = cz - m.Z;
                if (dx * dx + dz * dz <= hitRadiusSq)
                    targets.Add(m);
            }
        }
        else if (monsters.TryGetValue(targetId, out var single) && single.State != "dead" && single.Hp > 0)
        {
            if (IsoProjection.Distance2D(attacker.X, attacker.Z, single.X, single.Z) <= skill.Range + 4.5)
                targets.Add(single);
        }

        double pvePartyMult = 1.0 + GetPartyShennongBonus(attacker, players);
        foreach (var m in targets)
        {
            attacker.Yaw = (float)System.Math.Atan2(m.X - attacker.X, m.Z - attacker.Z);
            var supp = GameFormulas.ComputeUnderlevelSuppression(attacker.Record.Row.Level, m.Template.Level);
            double distToM = IsoProjection.Distance2D(attacker.X, attacker.Z, m.X, m.Z);
            var hits = System.Math.Max(1, skill.Hits);
            if (skill.Hotkey == "A" && attacker.Stats.ComboChance > 0 && Random.Shared.NextDouble() < attacker.Stats.ComboChance)
                hits += 1;
            for (int h = 0; h < hits; h++)
            {
                if (m.State == "dead" || m.Hp <= 0) break;
                var (extraMult, extraCrit) = ComputeConditionalQigongAttackBonus(attacker, distToM);
                var dmg = GameFormulas.CalculateDamage(
                    attacker.Stats, m.Template.Def, 0, 0, skill, isPvp: false,
                    forceCrit: nowMs < attacker.GuaranteedCritEndsAtMs || extraCrit,
                    isBossTarget: m.Template.IsBoss,
                    hitChanceBonus: supp.PlayerHitPenalty,
                    minHitChance: supp.PlayerMinHitChance,
                    finalDamageMult: supp.PlayerDamageMult * pvePartyMult * extraMult);

                m.TargetCharId = attacker.CharId;
                if (m.State == "idle") m.State = "chase";
                m.MovedOrChangedThisTick = true;
                int finalDmg = dmg.Damage;
                bool finalCrit = dmg.IsCrit;
                if (!dmg.IsMiss && dmg.Damage > 0)
                {
                    (finalDmg, finalCrit) = ApplyHitQigongProcs(attacker, dmg.Damage, dmg.IsCrit);
                    m.Hp = System.Math.Max(0, m.Hp - finalDmg);
                    m.DamageByChar[attacker.CharId] = m.DamageByChar.GetValueOrDefault(attacker.CharId) + finalDmg;
                    attacker.Record.Row.Rage = System.Math.Min(GameConstants.MaxRage, attacker.Record.Row.Rage + (int)System.Math.Round(6 * attacker.Stats.RageGainMult));
                    if (attacker.Stats.LifestealPct > 0)
                    {
                        attacker.Record.Row.Hp = System.Math.Min(attacker.Stats.MaxHp, attacker.Record.Row.Hp + (int)System.Math.Max(1, System.Math.Round(finalDmg * attacker.Stats.LifestealPct)));
                    }
                }
                events.Add(new CombatEventDto
                {
                    Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Damage,
                    SourceId = attacker.CharId, TargetId = m.Id, SkillId = skillId,
                    X = (float)m.X, Z = (float)m.Z, Amount = finalDmg, IsCrit = finalCrit, IsMiss = dmg.IsMiss,
                });
                if (m.Hp <= 0)
                {
                    HandleMonsterKilled(m, attacker, players, loots, lootGrid, nowMs, events);
                    break;
                }
                // 回马一枪 / 无明暗矢 追击（PVE）
                if (!dmg.IsMiss && skill.Hotkey != "A" && h == hits - 1)
                {
                    var chaseDmg = RollFollowUpQigongDamage(attacker, m.Template.Def, isPvp: false);
                    if (chaseDmg > 0)
                    {
                        m.Hp = System.Math.Max(0, m.Hp - chaseDmg);
                        m.DamageByChar[attacker.CharId] = m.DamageByChar.GetValueOrDefault(attacker.CharId) + chaseDmg;
                        m.MovedOrChangedThisTick = true;
                        events.Add(new CombatEventDto
                        {
                            Id = NextEventId(), MapId = attacker.MapId, Kind = CombatEventKind.Damage,
                            SourceId = attacker.CharId, TargetId = m.Id, SkillId = skillId,
                            X = (float)m.X, Z = (float)m.Z, Amount = chaseDmg,
                        });
                        if (m.Hp <= 0)
                        {
                            HandleMonsterKilled(m, attacker, players, loots, lootGrid, nowMs, events);
                            break;
                        }
                    }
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
        m.MovedOrChangedThisTick = true;
        m.RespawnAtMs = nowMs + (long)(System.Math.Max(4, m.Template.RespawnSec) * 1000);
        events.Add(new CombatEventDto
        {
            Id = NextEventId(), MapId = m.MapId, Kind = CombatEventKind.Death,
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
                Kind = LootKind.Gold,
                GoldAmount = goldFinal,
                Label = $"{goldFinal} 碎银",
                Quantity = (int)goldFinal,
                Rarity = ItemRarity.Uncommon,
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
                "epic_or_legendary" => rng.NextDouble() < 0.3 ? ItemRarity.Legendary : ItemRarity.Epic,
                "rare_or_epic" => rng.NextDouble() < 0.35 ? ItemRarity.Epic : ItemRarity.Rare,
                _ => tpl.Rarity,
            };
            var owner = killer.CharId;
            if (m.Template.IsBoss)
            {
                // Boss 宝箱归属需达到最低伤害参与占比（BossChestMinDamagePct），防止蹭一刀摸奖
                var valid = m.DamageByChar.Where(kv => (double)kv.Value / totalDmg >= GameConstants.BossChestMinDamagePct).Select(kv => kv.Key).ToList();
                if (valid.Count > 0) owner = valid[rng.Next(valid.Count)];
            }
            var iLoot = new LootRuntime
            {
                Id = $"l_{Guid.NewGuid():N}"[..12],
                Kind = LootKind.Item,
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

    /// <summary>
    /// 统一承伤入口：护盾优先吸收，且任意受击都会立即打断回城读条与打坐状态，防止脱战偷回城。
    /// </summary>
    public static void ApplyDamageToPlayer(PlayerRuntime victim, int rawDamage, long nowMs)
    {
        if (victim.IsDead || rawDamage <= 0) return;
        victim.CombatEndsAtMs = nowMs + GameConstants.OutOfCombatDelayMs;
        victim.RecallEndsAtMs = 0; // Taking damage interrupts recall!
        victim.IsMeditating = false;

        int rem = rawDamage;
        var lingjiaLv = victim.GetEffectiveQigongLevel("sp_lingjia");
        if (lingjiaLv > 0 && Random.Shared.NextDouble() < System.Math.Min(0.20, lingjiaLv * 0.005))
            rem = System.Math.Max(1, rem / 2);

        var zhuanshouLv = victim.GetEffectiveQigongLevel("sp_zhuanshou");
        if (zhuanshouLv > 0 && Random.Shared.NextDouble() < System.Math.Min(0.40, zhuanshouLv * 0.01))
        {
            victim.Record.Row.Rage = System.Math.Min(GameConstants.MaxRage, victim.Record.Row.Rage + 15);
            victim.NextHitCritDmgBonus = 0.30;
        }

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
        victim.MovedOrChangedThisTick = true;
    }

    /// <summary>移花接木（sw_yihua）：闪避后回复气血并强化下一次攻击。</summary>
    internal static void TriggerYihuaOnDodge(PlayerRuntime defender)
    {
        var yhLv = defender.GetEffectiveQigongLevel("sw_yihua");
        if (yhLv <= 0) return;
        var heal = (int)System.Math.Max(1, System.Math.Round(defender.Stats.MaxHp * yhLv * 0.0012));
        defender.Record.Row.Hp = System.Math.Min(defender.Stats.MaxHp, defender.Record.Row.Hp + heal);
        defender.NextHitDamageBonus = System.Math.Max(defender.NextHitDamageBonus, 0.15);
        defender.SelfDirty = true;
    }

    private static double GetPartyShennongBonus(PlayerRuntime p, Dictionary<string, PlayerRuntime> players)
    {
        if (string.IsNullOrEmpty(p.PartyId)) return 0;
        double best = 0;
        foreach (var ally in players.Values)
        {
            if (ally.CharId == p.CharId || ally.PartyId != p.PartyId || ally.IsDead) continue;
            if (IsoProjection.Distance2D(p.X, p.Z, ally.X, ally.Z) > 12.0) continue;
            var sn = ally.GetEffectiveQigongLevel("md_shennong");
            if (sn > 0) best = System.Math.Max(best, sn * 0.003);
        }
        return best;
    }

    private static (double ExtraMult, bool ExtraCrit) ComputeConditionalQigongAttackBonus(PlayerRuntime attacker, double dist)
    {
        double mult = 1.0;
        bool extraCrit = false;

        // 无我剑境（sw_wuwo）：气血 >= 50% 增攻暴
        var wuwoLv = attacker.GetEffectiveQigongLevel("sw_wuwo");
        if (wuwoLv > 0 && attacker.Record.Row.Hp * 2 >= attacker.Stats.MaxHp)
        {
            mult *= 1.0 + wuwoLv * 0.006;
            if (Random.Shared.NextDouble() < wuwoLv * 0.004) extraCrit = true;
        }

        // 流光贯日（bw_liuguang）：距离 >= 7m 全伤提升（最高 +28%）
        var lgLv = attacker.GetEffectiveQigongLevel("bw_liuguang");
        if (lgLv > 0 && dist >= 7.0)
            mult *= 1.0 + System.Math.Min(0.28, lgLv * 0.007);

        // 移花接木（sw_yihua）：消费闪避后下击增伤
        if (attacker.NextHitDamageBonus > 0)
        {
            mult *= 1.0 + attacker.NextHitDamageBonus;
            attacker.NextHitDamageBonus = 0;
        }

        return (mult, extraCrit);
    }

    private static (int Damage, bool IsCrit) ApplyHitQigongProcs(PlayerRuntime attacker, int rawDmg, bool isCrit)
    {
        int dmg = rawDmg;
        bool crit = isCrit;

        // 转守为攻（sp_zhuanshou）：消费受击后下击暴伤 +30%
        if (crit && attacker.NextHitCritDmgBonus > 0)
        {
            dmg = (int)System.Math.Round(dmg * (1.0 + attacker.NextHitCritDmgBonus / System.Math.Max(1.0, attacker.Stats.CritDamage)));
            attacker.NextHitCritDmgBonus = 0;
        }

        // 致命一击（bw_zhiming）：几率双倍超会心
        var zmLv = attacker.GetEffectiveQigongLevel("bw_zhiming");
        if (zmLv > 0 && Random.Shared.NextDouble() < System.Math.Min(0.30, zmLv * 0.0075))
        {
            dmg *= 2;
            crit = true;
        }

        // 致命连环（b2_lianhuan）：暴击几率回 10 内力与 1% 最大气血
        if (crit)
        {
            var lhLv = attacker.GetEffectiveQigongLevel("b2_lianhuan");
            if (lhLv > 0 && Random.Shared.NextDouble() < System.Math.Min(0.32, lhLv * 0.008))
            {
                attacker.Record.Row.Mp = System.Math.Min(attacker.Stats.MaxMp, attacker.Record.Row.Mp + 10);
                var hpGain = (int)System.Math.Max(1, System.Math.Round(attacker.Stats.MaxHp * 0.01));
                attacker.Record.Row.Hp = System.Math.Min(attacker.Stats.MaxHp, attacker.Record.Row.Hp + hpGain);
            }
        }

        return (dmg, crit);
    }

    private static int RollFollowUpQigongDamage(PlayerRuntime attacker, double targetDef, bool isPvp)
    {
        double avgAtk = (attacker.Stats.AtkMin + attacker.Stats.AtkMax) * 0.5;
        var hmLv = attacker.GetEffectiveQigongLevel("sp_huima");
        if (hmLv > 0 && Random.Shared.NextDouble() < System.Math.Min(0.40, hmLv * 0.01))
        {
            var d = System.Math.Max(1.0, avgAtk * 1.2 - targetDef * 0.45);
            return (int)System.Math.Max(1, System.Math.Round(isPvp ? d * GameConstants.PvpDamageMult : d));
        }
        var wmLv = attacker.GetEffectiveQigongLevel("bw_wuming");
        if (wmLv > 0 && Random.Shared.NextDouble() < System.Math.Min(0.40, wmLv * 0.01))
        {
            var d = System.Math.Max(1.0, avgAtk * 1.0 - targetDef * 0.45);
            return (int)System.Math.Max(1, System.Math.Round(isPvp ? d * GameConstants.PvpDamageMult : d));
        }
        return 0;
    }
}
