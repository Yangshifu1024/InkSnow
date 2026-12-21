using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Shared.Formulas;

public static partial class GameFormulas
{
    /// <summary>
    /// 派生属性汇总（单向流水线）：门派基础 → 装备与百炼淬锋/词缀 → 门派气功 → 巅峰星盘 → 轻功/怒气爆发/战吼临时态。
    /// 冷却缩减封顶 40%、减伤封顶 75%，避免叠加出无限技能或免伤极端组合。
    /// </summary>
    public static DerivedStats ComputeDerivedStats(
        string sect,
        int level,
        int jobTier,
        IReadOnlyDictionary<string, int> qigong,
        ParagonAllocation paragon,
        IEnumerable<ItemInstance> equippedItems,
        bool isRageActive = false,
        bool isQinggongActive = false,
        bool hasBattleShoutBuff = false)
    {
        var cat = GameDataCatalog.Shared;
        if (!cat.Sects.TryGetValue(sect, out var sectCfg))
            sectCfg = cat.Sects["blade"];

        var l = System.Math.Clamp(level, 1, GameConstants.MaxLevel);
        var enhItems = equippedItems.ToList();

        var (extraQigongLevels, aoeRadiusBonus) = ResolveLegendaryBonuses(enhItems);

        // 绝世气功加成仅对已投入至少 1 点的气功生效，避免白送未学习的高阶气功效果
        int Qg(string id)
        {
            if (!qigong.TryGetValue(id, out var v)) return 0;
            var b = System.Math.Clamp(v, 0, 40);
            return b > 0 ? b + extraQigongLevels : 0;
        }

        double maxHp = System.Math.Round(sectCfg.BaseHp + (l - 1) * sectCfg.HpPerLv);
        double maxMp = System.Math.Round(sectCfg.BaseMp + (l - 1) * sectCfg.MpPerLv);
        double atkMin = System.Math.Round(sectCfg.BaseAtkMin + (l - 1) * sectCfg.AtkMinPerLv);
        double atkMax = System.Math.Round(sectCfg.BaseAtkMax + (l - 1) * sectCfg.AtkMaxPerLv);
        double def = System.Math.Round(sectCfg.BaseDef + (l - 1) * sectCfg.DefPerLv, 2);
        double hit = System.Math.Round(sectCfg.BaseHit + (l - 1) * sectCfg.HitPerLv, 2);
        double dodge = System.Math.Round(sectCfg.BaseDodge + (l - 1) * sectCfg.DodgePerLv, 2);
        double critRate = sectCfg.BaseCritPct;
        double critDamage = GameConstants.BaseCritDamageMult;
        double moveSpeedBonusPct = 0;
        double damageReduction = 0;
        double dropBonusPct = 0;
        double goldBonusPct = 0;

        // 1. 武器/防具属性与词缀
        ApplyEquipmentStats(
            cat, enhItems,
            ref maxHp, ref maxMp, ref atkMin, ref atkMax, ref def, ref hit, ref dodge,
            ref critRate, ref critDamage, ref moveSpeedBonusPct, ref damageReduction,
            ref dropBonusPct, ref goldBonusPct);

        double comboChance = 0, rageGainMult = 1, rageDurationBonusSec = 0, reflectChance = 0;
        double armorPenChance = 0, skillDamageBonus = 0, lifestealPct = 0, cooldownReduction = 0;

        ApplySectQigongStats(
            sect, Qg,
            ref maxHp, ref maxMp, ref atkMin, ref atkMax, ref def, ref hit, ref dodge,
            ref critRate, ref critDamage, ref moveSpeedBonusPct, ref damageReduction,
            ref comboChance, ref rageGainMult, ref rageDurationBonusSec, ref reflectChance,
            ref armorPenChance, ref skillDamageBonus, ref lifestealPct, ref cooldownReduction);

        // 巅峰星盘
        var vit = System.Math.Max(0, paragon.Vitality);
        var might = System.Math.Max(0, paragon.Might);
        var fortune = System.Math.Max(0, paragon.Fortune);
        maxHp += vit * 45;
        def += vit * 3;
        damageReduction += System.Math.Min(0.15, vit * 0.001);
        atkMin += might * 3;
        atkMax += might * 4;
        critDamage += might * 0.003;
        goldBonusPct += fortune * 1.5;
        dropBonusPct += fortune * 0.8;

        if (isQinggongActive)
        {
            var qgBonus = jobTier >= 4 ? sectCfg.QinggongTier4Pct : sectCfg.QinggongTier2Pct;
            moveSpeedBonusPct += qgBonus > 0 ? qgBonus : 35;
            if (sect == "twinblade")
            {
                atkMin = System.Math.Round(atkMin * (1 + Qg("b2_sanhua") * 0.007));
                atkMax = System.Math.Round(atkMax * (1 + Qg("b2_sanhua") * 0.007));
            }
        }

        if (isRageActive)
        {
            var extraRageAtk = sect == SectIds.Blade ? Qg("bl_sihai_zhenyue") * 0.006 : sect == SectIds.Spear ? Qg("sp_lingtian") * 0.008 : 0;
            var rageBonus = GameConstants.RageStatBonusPct + extraRageAtk;
            atkMin = System.Math.Round(atkMin * (1 + rageBonus));
            atkMax = System.Math.Round(atkMax * (1 + rageBonus));
            def = System.Math.Round(def * (1 + GameConstants.RageStatBonusPct));
            if (sect == SectIds.Sword) { dodge += 15; cooldownReduction += 0.2; }
            else if (sect == SectIds.Spear) { critRate += Qg("sp_mori") * 0.7; comboChance = System.Math.Min(0.95, comboChance + Qg("sp_mori") * 0.007); }
            else if (sect == SectIds.Bow) { critRate += 15; }
            else if (sect == SectIds.Twinblade) { critDamage += 0.25; dodge += 15; }
            if (enhItems.Any(x => x.LegendaryAffixId == LegendaryAffixIds.XuezhanBafang))
                reflectChance = System.Math.Min(0.95, reflectChance + 0.15);
        }

        if (hasBattleShoutBuff) damageReduction += GameConstants.BattleShoutDamageReduction;
        cooldownReduction = System.Math.Min(GameConstants.MaxCooldownReduction, cooldownReduction);
        damageReduction = System.Math.Min(GameConstants.MaxDamageReduction, damageReduction);

        return new DerivedStats
        {
            MaxHp = (int)System.Math.Max(1, System.Math.Round(maxHp)),
            MaxMp = (int)System.Math.Max(1, System.Math.Round(maxMp)),
            AtkMin = (int)System.Math.Max(1, System.Math.Round(atkMin)),
            AtkMax = (int)System.Math.Max(System.Math.Round(atkMin), System.Math.Round(atkMax)),
            Def = def,
            Hit = (int)System.Math.Round(hit),
            Dodge = (int)System.Math.Round(dodge),
            CritRate = System.Math.Round(critRate, 2),
            CritDamage = System.Math.Round(critDamage, 3),
            MoveSpeed = System.Math.Round(GameConstants.BaseMoveSpeed * (1 + moveSpeedBonusPct / 100.0), 2),
            ComboChance = comboChance,
            RageGainMult = rageGainMult,
            RageDurationBonusSec = rageDurationBonusSec,
            ReflectChance = reflectChance,
            ArmorPenChance = armorPenChance,
            SkillDamageBonus = skillDamageBonus,
            LifestealPct = lifestealPct,
            DamageReduction = damageReduction,
            CooldownReduction = System.Math.Round(cooldownReduction, 3),
            GoldBonusPct = goldBonusPct,
            DropBonusPct = dropBonusPct,
            AoeRadiusBonus = aoeRadiusBonus,
            ExtraQigongLevels = extraQigongLevels,
        };
    }

    /// <summary>
    /// 绝世词缀提供的额外气功等级与 AOE 半径只取装备池最大值（不叠加），防止双持/多件同名绝世词缀数值膨胀。
    /// </summary>
    private static (int ExtraQigongLevels, double AoeRadiusBonus) ResolveLegendaryBonuses(List<ItemInstance> enhItems)
    {
        int extraQigongLevels = 0;
        double aoeRadiusBonus = 0;
        foreach (var inst in enhItems)
        {
            if (inst.LegendaryAffixId is LegendaryAffixIds.DaohunRusheng or LegendaryAffixIds.JianyiTongxuan or LegendaryAffixIds.QiangwangGaishi
                or LegendaryAffixIds.XinglinShengxin or LegendaryAffixIds.JianshenGuiwei or LegendaryAffixIds.AnyingZongshi)
            {
                extraQigongLevels = System.Math.Max(extraQigongLevels, 2);
            }
            if (inst.LegendaryAffixId == LegendaryAffixIds.KuanglanJuanxue)
                aoeRadiusBonus = System.Math.Max(aoeRadiusBonus, 1.5);
            else if (inst.LegendaryAffixId is LegendaryAffixIds.ChunfengShili or LegendaryAffixIds.XingluoWujin)
                aoeRadiusBonus = System.Math.Max(aoeRadiusBonus, 2.0);
        }
        return (extraQigongLevels, aoeRadiusBonus);
    }

    /// <summary>
    /// 装备与词缀加成按“先累加固定值、再统一乘以武器/防具 +10/+15 阶梯乘区”结算，使高阶淬锋对后期词缀同样保值。
    /// </summary>
    private static void ApplyEquipmentStats(
        GameDataCatalog cat,
        List<ItemInstance> enhItems,
        ref double maxHp, ref double maxMp, ref double atkMin, ref double atkMax,
        ref double def, ref double hit, ref double dodge, ref double critRate, ref double critDamage,
        ref double moveSpeedBonusPct, ref double damageReduction,
        ref double dropBonusPct, ref double goldBonusPct)
    {
        double weaponAtkPctBonus = 0;
        double armorDefPctBonus = 0;
        double armorHpPctBonus = 0;
        double weaponAtkMultEnd = 1;
        double armorScaleMultEnd = 1;

        foreach (var inst in enhItems)
        {
            if (!cat.Items.TryGetValue(inst.ItemId, out var tpl)) continue;
            var enh = tpl.Enhanceable ? System.Math.Clamp(inst.EnhanceLevel, 0, GameConstants.MaxEnhanceLevel) : 0;
            var scaleAtkDef = 1.0 + GameConstants.EnhanceAtkDefScalePerLevel * enh;
            var scaleHpMp = 1.0 + GameConstants.EnhanceHpMpScalePerLevel * enh;

            if (tpl.Category == ItemCategory.Weapon)
            {
                atkMin += System.Math.Round((tpl.AtkMin ?? 0) * scaleAtkDef) + 2 * enh;
                atkMax += System.Math.Round((tpl.AtkMax ?? 0) * scaleAtkDef) + 3 * enh;
                hit += (tpl.HitBonus ?? 0) + enh;
                if (enh >= 7) critRate += 2;
                if (enh >= 10) weaponAtkPctBonus += 5;
                if (enh >= 12) critDamage += 0.12;
                if (enh >= 15) weaponAtkMultEnd = 1.12;
            }
            else
            {
                atkMin += System.Math.Round((tpl.AtkMin ?? 0) * scaleAtkDef);
                atkMax += System.Math.Round((tpl.AtkMax ?? 0) * scaleAtkDef);
                def += System.Math.Round((tpl.Def ?? 0) * scaleAtkDef) + System.Math.Round(1.5 * enh);
                maxHp += System.Math.Round((tpl.HpBonus ?? 0) * scaleHpMp);
                maxMp += System.Math.Round((tpl.MpBonus ?? 0) * scaleHpMp);
                hit += (tpl.HitBonus ?? 0) + (tpl.Enhanceable ? enh : 0);
                if (tpl.Enhanceable)
                {
                    if (enh >= 7) armorHpPctBonus += 4;
                    if (enh >= 10) { damageReduction += 0.03; armorDefPctBonus += 5; }
                    if (enh >= 15) armorScaleMultEnd = 1.10;
                }
            }
            dodge += tpl.DodgeBonus ?? 0;
            critRate += tpl.CritRateBonus ?? 0;
            moveSpeedBonusPct += tpl.MoveSpeedPct ?? 0;
            damageReduction += (tpl.DamageReductionPct ?? 0) / 100.0;

            foreach (var affix in inst.Affixes)
            {
                switch (affix.Type)
                {
                    case AffixType.Atk: atkMin += System.Math.Round(affix.Value * 0.8); atkMax += System.Math.Round(affix.Value); break;
                    case AffixType.CritRate: critRate += affix.Value; break;
                    case AffixType.CritDmg: critDamage += affix.Value / 100.0; break;
                    case AffixType.Hit: hit += affix.Value; break;
                    case AffixType.Hp: maxHp += affix.Value; break;
                    case AffixType.Def: def += affix.Value; break;
                    case AffixType.Dodge: dodge += affix.Value; break;
                    case AffixType.MoveSpeed: moveSpeedBonusPct += affix.Value; break;
                    case AffixType.DropBonus: dropBonusPct += affix.Value; goldBonusPct += affix.Value; break;
                }
            }
        }

        atkMin = System.Math.Round(atkMin * (1 + weaponAtkPctBonus / 100.0) * weaponAtkMultEnd);
        atkMax = System.Math.Round(atkMax * (1 + weaponAtkPctBonus / 100.0) * weaponAtkMultEnd);
        def = System.Math.Round(def * (1 + armorDefPctBonus / 100.0) * armorScaleMultEnd);
        maxHp = System.Math.Round(maxHp * (1 + armorHpPctBonus / 100.0) * armorScaleMultEnd);
    }

    private static void ApplySectQigongStats(
        string sect, Func<string, int> qg,
        ref double maxHp, ref double maxMp, ref double atkMin, ref double atkMax,
        ref double def, ref double hit, ref double dodge, ref double critRate, ref double critDamage,
        ref double moveSpeedBonusPct, ref double damageReduction,
        ref double comboChance, ref double rageGainMult, ref double rageDurationBonusSec,
        ref double reflectChance, ref double armorPenChance, ref double skillDamageBonus,
        ref double lifestealPct, ref double cooldownReduction)
    {
        switch (sect)
        {
            case "blade":
                atkMin += qg("bl_liba_qianjun") * 2;
                atkMax += qg("bl_liba_qianjun") * 3;
                critRate += qg("bl_xueren_ningshen") * 0.8;
                hit += qg("bl_xueren_ningshen") * 2;
                comboChance = System.Math.Min(0.8, qg("bl_dielang_liandao") * 0.012);
                rageGainMult = 1 + qg("bl_ranxue_kuangchao") * 0.03;
                rageDurationBonusSec = qg("bl_ranxue_kuangchao");
                maxHp += qg("bl_houtu_tiequ") * 25;
                def += qg("bl_houtu_tiequ") * 2;
                reflectChance = System.Math.Min(0.8, qg("bl_jieli_dali") * 0.008);
                moveSpeedBonusPct += qg("bl_jixing_daoyi") * 0.5;
                armorPenChance = System.Math.Min(0.8, qg("bl_pojia_guanhong") * 0.009);
                skillDamageBonus = qg("bl_zhenwu_jueji") * 0.012;
                lifestealPct = qg("bl_shixue_daomang") * 0.0015;
                critDamage += qg("bl_anying_juesha") * 0.025;
                damageReduction += qg("bl_sihai_zhenyue") * 0.004;
                break;
            case "sword":
                atkMin += System.Math.Round(qg("sw_changhong") * 1.8);
                atkMax += System.Math.Round(qg("sw_changhong") * 2.8);
                dodge += qg("sw_baibian") * 2.2;
                comboChance = System.Math.Min(0.8, qg("sw_lianhuan") * 0.015);
                hit += qg("sw_qingming") * 3;
                critRate += qg("sw_qingming") * 0.7;
                maxHp += qg("sw_taixu") * 18;
                def += qg("sw_taixu") * 1.5;
                moveSpeedBonusPct += qg("sw_zhuifeng") * 0.6;
                def += System.Math.Round(dodge * (qg("sw_hushen") * 0.008));
                skillDamageBonus = qg("sw_benlei") * 0.013;
                armorPenChance = System.Math.Min(0.8, qg("sw_pokong") * 0.01);
                critDamage += qg("sw_pokong") * 0.018;
                break;
            case "spear":
                maxHp += qg("sp_jinzhong") * 22;
                def += qg("sp_jinzhong") * 2;
                atkMin += System.Math.Round(qg("sp_henglian") * 2.5);
                atkMax += System.Math.Round(qg("sp_henglian") * 3.2);
                skillDamageBonus = qg("sp_qiankun") * 0.012;
                rageGainMult = 1 + qg("sp_kuangfeng") * 0.035;
                rageDurationBonusSec = qg("sp_kuangfeng") * 1.2;
                moveSpeedBonusPct += qg("sp_benlei") * 0.5;
                armorPenChance = System.Math.Min(0.8, qg("sp_chuanyun") * 0.011);
                critDamage += qg("sp_zhenye") * 0.025;
                break;
            case "medic":
                maxHp += qg("md_tixue") * 30;
                maxMp += qg("md_yunqi") * 25;
                atkMin += System.Math.Round(qg("md_dianxue") * 2.2);
                atkMax += System.Math.Round(qg("md_dianxue") * 3.0);
                skillDamageBonus = qg("md_changgong") * 0.013;
                moveSpeedBonusPct += qg("md_chunfeng") * 0.5;
                cooldownReduction += qg("md_chunfeng") * 0.005;
                critRate += qg("md_xixing") * 0.7;
                armorPenChance = System.Math.Min(0.8, qg("md_xuanyin") * 0.01);
                critDamage += qg("md_xuanyin") * 0.02;
                maxHp = System.Math.Round(maxHp * (1 + qg("md_tianren") * 0.004));
                var sn = qg("md_shennong");
                if (sn > 0)
                {
                    var mult = 1.0 + sn * 0.003;
                    atkMin = System.Math.Round(atkMin * mult);
                    atkMax = System.Math.Round(atkMax * mult);
                    def = System.Math.Round(def * mult, 2);
                }
                break;
            case "bow":
                hit += qg("bw_baibu") * 3;
                atkMin += System.Math.Round(qg("bw_lieying") * 2.2);
                atkMax += System.Math.Round(qg("bw_lieying") * 3.1);
                critRate += qg("bw_ningshen") * 0.9;
                comboChance = System.Math.Min(0.8, qg("bw_wanjian") * 0.013);
                maxHp += qg("bw_linghou") * 18;
                dodge += qg("bw_linghou") * 1.5;
                skillDamageBonus = qg("bw_zhengben") * 0.012;
                moveSpeedBonusPct += qg("bw_fengchi") * 0.6;
                armorPenChance = System.Math.Min(0.8, qg("bw_ruijian") * 0.01);
                critDamage += qg("bw_tianyu") * 0.026;
                break;
            case "twinblade":
                atkMin += System.Math.Round(qg("b2_jingke") * 2.1);
                atkMax += System.Math.Round(qg("b2_jingke") * 3.0);
                critRate += qg("b2_xinshen") * 1.0;
                comboChance = System.Math.Min(0.8, qg("b2_kuaidao") * 0.016);
                dodge += qg("b2_suixing") * 2.2;
                maxHp += qg("b2_suixing") * 16;
                hit += qg("b2_jingzhun") * 3;
                critDamage += qg("b2_jingzhun") * 0.008;
                skillDamageBonus = qg("b2_xushi") * 0.012 + qg("b2_wuying") * 0.012;
                moveSpeedBonusPct += qg("b2_canying") * 0.65;
                armorPenChance = System.Math.Min(0.8, qg("b2_pozhan") * 0.011);
                critDamage += qg("b2_shunying") * 0.028;
                break;
        }
    }
}
