using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;
using MemoryPack;
using Xunit;

namespace InkSnow.Shared.Tests;

public class SharedCoreTests
{
    [Fact]
    public void ShopCapacityIncludesPartialStacksButNotWornGear()
    {
        var potion = GameDataCatalog.Shared.Items["hp_potion_small"];
        var blade = GameDataCatalog.Shared.Items["wood_blade"];
        var bag = Enumerable.Range(0, GameConstants.MaxInventorySlots - 1)
            .Select(_ => new ItemInstance { ItemId = blade.Id, SlotType = blade.Category }).ToList();
        bag.Add(new ItemInstance { ItemId = blade.Id, SlotType = blade.Category, EquippedSlot = ItemCategory.Weapon });
        Assert.Equal(1, GameFormulas.AvailableItemSpace(bag, blade));
        Assert.Equal(potion.MaxStack, GameFormulas.AvailableItemSpace(bag, potion));
        bag.Add(new ItemInstance { ItemId = potion.Id, SlotType = potion.Category, Quantity = potion.MaxStack - 2 });
        Assert.Equal(0, GameFormulas.AvailableItemSpace(bag, blade));
        Assert.Equal(2, GameFormulas.AvailableItemSpace(bag, potion));
    }

    [Fact]
    public void BatchSalePreviewExcludesProtectedItems()
    {
        ItemInstance Gear() => new() { ItemId = "wood_blade", SlotType = ItemCategory.Weapon, Rarity = ItemRarity.Common };
        var regular = Gear();
        var worn = Gear();
        worn.EquippedSlot = ItemCategory.Weapon;
        var locked = Gear();
        locked.Locked = true;
        var enhanced = Gear();
        enhanced.EnhanceLevel = 1;
        var uncommon = Gear();
        uncommon.Rarity = ItemRarity.Uncommon;
        var affixed = Gear();
        affixed.LegendaryAffixId = "bonus";
        var herb = new ItemInstance { ItemId = "mp_potion_small", SlotType = ItemCategory.Consumable };
        var bag = new[] { worn, locked, enhanced, uncommon, affixed, herb, regular };
        Assert.Same(regular, Assert.Single(bag, GameFormulas.IsJunk));
    }

    [Theory]
    [InlineData(1, 8, 1.0)]
    [InlineData(6, 1, 0.7)]
    [InlineData(7, 1, 0.0)]
    public void RewardThresholdIsDirectional(int player, int monster, double multiplier)
    {
        Assert.Equal(multiplier == 0, GameFormulas.IsZeroRewardDelta(player, monster));
        Assert.Equal(multiplier, GameFormulas.LevelDeltaExpMultiplier(player, monster));
    }

    [Theory]
    [InlineData("spear_wp_lv10", "righteous", "spear_wp_t1_righteous")]
    [InlineData("bow_wp_lv1", "none", "bow_wp_t0")]
    [InlineData("blade_wp_lv10", "evil", "blade_wp_lv10_evil")]
    [InlineData("cloak_lv10", "evil", "cloak_t1_evil")]
    [InlineData("medic_ar_lv4", "none", "medic_ar_lv4")]
    public void EquipmentIconsUseTheMatchingSectTierAndSide(string item, string faction, string expected) =>
        Assert.Equal(expected, IconPaths.ItemKey(item, faction));

    [Fact]
    public void StarterEquipmentHpAndBossSupplyStayInRange()
    {
        var cat = GameDataCatalog.Shared;
        var rng = new Random(17);
        var types = Enum.GetValues<AffixType>().Where(type => type != AffixType.Hp).ToHashSet();
        var jade = cat.Items["jade_pendant"];
        for (int i = 0; i < 100; i++)
        {
            var affix = GameFormulas.RollSingleAffix(jade.Category, jade.LevelReq, types, rng);
            Assert.Equal(AffixType.Hp, affix.Type);
            Assert.InRange(affix.Value, 1, 90);
        }
        var bull = cat.Monsters["mad_bull"];
        Assert.Equal(0, bull.AggroRange);
        Assert.Equal(1, bull.Drops.Single(d => d.ItemId == "bull_horn").Chance);
        Assert.Equal(30, bull.RespawnSec);
        Assert.All(cat.SpawnZones.Where(z => z.MonsterId == bull.Id), z => Assert.InRange(z.Count, 1, 5));
    }

    [Fact]
    public void WestGateAndStarterDestinationsAreReachableWithMovementCollision()
    {
        const string map = GameConstants.DefaultMapId;
        var cat = GameDataCatalog.Shared;
        var grid = new IsoNavGrid(cat.IsoMaps[map]);
        foreach (var zone in cat.GetSpawnZonesForMap(map))
        {
            var goalX = (zone.XMin + zone.XMax) / 2;
            var goalZ = (zone.ZMin + zone.ZMax) / 2;
            double x = -172, z = 15;
            var path = grid.FindPath(x, z, goalX, goalZ);
            Assert.NotEmpty(path);
            foreach (var point in path)
            {
                for (int i = 0; i < 1500; i++)
                {
                    var d = IsoProjection.Distance2D(x, z, point.X, point.Z);
                    if (d <= 0.85) break;
                    var moved = MapCollision.ResolveMapMovement(map, x, z,
                        x + (point.X - x) * 0.55 / d, z + (point.Z - z) * 0.55 / d);
                    x = moved.X;
                    z = moved.Z;
                }
                Assert.True(IsoProjection.Distance2D(x, z, point.X, point.Z) <= 0.85, $"{zone.Id} at {point}");
            }
            Assert.True(IsoProjection.Distance2D(x, z, goalX, goalZ) < 6, zone.Id);
        }
    }

    [Fact]
    public void Catalog_LoadsAll11MapsAndCoreTables()
    {
        var cat = GameDataCatalog.Shared;
        Assert.Equal(11, cat.MapOrder.Count);
        Assert.True(cat.Items.Count > 100);
        Assert.True(cat.Monsters.Count > 20);
        Assert.True(cat.Skills.Count >= 40);
        Assert.True(cat.Qigongs.Count >= 72);
        Assert.True(cat.Quests.Count >= 10);
        Assert.Equal(6, cat.AllSectIds.Count);
        Assert.Equal(11, cat.IsoMaps.Count);
    }

    [Fact]
    public void IsoProjection_RoundTripIsAccurate()
    {
        var scr = IsoProjection.WorldToIsoScreen(42.5, -18.25);
        var back = IsoProjection.IsoScreenToWorld(scr.Sx, scr.Sy);
        Assert.InRange(System.Math.Abs(back.X - 42.5), 0, 1e-6);
        Assert.InRange(System.Math.Abs(back.Z - (-18.25)), 0, 1e-6);
        for (int dir = 0; dir < 8; dir++)
        {
            var yaw = IsoProjection.IsoDirToWorldYaw(dir);
            Assert.Equal(dir, IsoProjection.WorldYawToIsoDir(yaw));
        }
    }

    [Fact]
    public void StarterVillage_SafeZoneAndCollidersAndBridges()
    {
        Assert.True(MapCollision.IsInsideSafeZone("starter_village", 0, 0));
        var sv = GameDataCatalog.Shared.Maps["starter_village"];
        Assert.True(sv.AllMonstersPassive);
        Assert.False(sv.PkAllowed);

        // Building box should block walking straight into MoXue Hall
        var pushed = MapCollision.ResolveMapMovement("starter_village", -64, -125, -64, -110);
        Assert.True(pushed.Z < -118.0);

        // East creek outside bridge blocks; center bridge allows crossing
        var midCreek = MapCollision.GetStarterVillageCreekEdges(60);
        var blocked = MapCollision.ResolveMapMovement("starter_village", midCreek.LeftX - 4, 60, midCreek.CenterX, 60);
        Assert.True(blocked.X <= midCreek.LeftX);

        var bridgeZ = GameDataCatalog.Shared.StarterVillageBridgeZs[1];
        var bridgeEdges = MapCollision.GetStarterVillageCreekEdges(bridgeZ);
        var crossed = MapCollision.ResolveMapMovement("starter_village", bridgeEdges.LeftX - 2, bridgeZ, bridgeEdges.CenterX, bridgeZ);
        Assert.InRange(System.Math.Abs(crossed.X - bridgeEdges.CenterX), 0, 1e-4);
    }

    [Fact]
    public void Formulas_CoreInvariantsHold()
    {
        Assert.True(GameFormulas.IsLevelLockedByTier(10, 0));
        Assert.False(GameFormulas.IsLevelLockedByTier(10, 1));
        Assert.True(GameFormulas.IsLevelLockedByTier(80, 4));
        Assert.Equal(1, GameFormulas.QigongPointsPerLevel(0));
        Assert.Equal(6, GameFormulas.QigongPointsPerLevel(5));
        Assert.Equal(0.0, GameFormulas.LevelDeltaExpMultiplier(16, 10));
        Assert.Equal(0, GameFormulas.ComputeDeathExpPenalty(100));
        Assert.True(GameFormulas.ComputeDeathExpPenalty(20) > 0);
        Assert.Equal(60, GameFormulas.ScalePvpHealOrShield(100, true));
    }

    [Fact]
    public void All11Maps_NavGridAndNpcsValid()
    {
        var cat = GameDataCatalog.Shared;
        foreach (var mapId in cat.MapOrder)
        {
            Assert.True(cat.IsoMaps.TryGetValue(mapId, out var isoData), $"Missing iso data for {mapId}");
            var grid = new IsoNavGrid(isoData);
            var cfg = cat.Maps[mapId];
            var spawnWalk = grid.FindNearestWalkableCell(
                grid.WorldToCell(cfg.SpawnPoint.X, cfg.SpawnPoint.Z).Gx,
                grid.WorldToCell(cfg.SpawnPoint.X, cfg.SpawnPoint.Z).Gz,
                6);
            Assert.NotNull(spawnWalk);
            foreach (var npc in cat.GetNpcsForMap(mapId))
            {
                var cell = grid.WorldToCell(npc.X, npc.Z);
                Assert.NotNull(grid.FindNearestWalkableCell(cell.Gx, cell.Gz, 8));
            }
        }
    }

    [Fact]
    public void MemoryPack_PacketRoundTrip()
    {
        var bytes = PacketEnvelope.Encode(PacketType.MoveInput, new MoveInputPacket
        {
            Dx = 0.5f, Dz = -0.5f, Yaw = 1.23f, Seq = 42,
        });
        var env = PacketEnvelope.Decode(bytes);
        Assert.NotNull(env);
        Assert.Equal(PacketType.MoveInput, env!.Type);
        var move = env.DecodePayload<MoveInputPacket>();
        Assert.NotNull(move);
        Assert.Equal(42, move!.Seq);
        Assert.Equal(0.5f, move.Dx);
    }

    [Fact]
    public void All6Sects_StatsAndQigongsAndLubanTables_Valid()
    {
        var tables = new InkSnow.Shared.Generated.Tables.InkSnowTables();
        Assert.True(tables.VerifyCounts());

        foreach (var sect in GameDataCatalog.Shared.AllSectIds)
        {
            var qg = GameFormulas.CreateDefaultQigongForSect(sect);
            Assert.Equal(12, qg.Count);
            var firstKey = qg.Keys.First();
            qg[firstKey] = 10;
            var stats = GameFormulas.ComputeDerivedStats(sect, 40, 3, qg, new ParagonAllocation { Might = 5, Vitality = 5 }, []);
            Assert.True(stats.MaxHp > 300);
            Assert.True(stats.AtkMax >= stats.AtkMin && stats.AtkMin > 0);
            var hb = GameFormulas.CreateDefaultHotbar(sect, 40, 3);
            Assert.Contains(hb.Slots, s => !string.IsNullOrEmpty(s));
        }
    }

    [Fact]
    public void StarterVillage_AStarPathFromSquareToBridgesAndGates()
    {
        var grid = new IsoNavGrid(GameDataCatalog.Shared.IsoMaps["starter_village"]);
        var pathNorth = grid.FindPath(0, 0, 0, -160);
        var pathEast = grid.FindPath(0, 0, 160, 0);
        Assert.NotEmpty(pathNorth);
        Assert.NotEmpty(pathEast);
        Assert.True(pathNorth.Count > 1);
        Assert.True(pathEast.Count > 1);
    }

    [Fact]
    public void Qigong_ShennongAndLegendaryBonusApplyOnlyWhenAllocated()
    {
        var baseQg = GameFormulas.CreateDefaultQigongForSect("medic");
        var baseStats = GameFormulas.ComputeDerivedStats("medic", 50, 3, baseQg, new ParagonAllocation(), []);

        // 仅穿戴绝世 +2 气功词缀装备，未加点的神农百草不应白送加成
        var legItem = new ItemInstance
        {
            Uid = "leg_1",
            ItemId = "blade_weapon_t1",
            SlotType = ItemCategory.Weapon,
            EquippedSlot = ItemCategory.Weapon,
            LegendaryAffixId = LegendaryAffixIds.XinglinShengxin,
        };
        var withLegOnly = GameFormulas.ComputeDerivedStats("medic", 50, 3, baseQg, new ParagonAllocation(), [legItem]);
        Assert.Equal(2, withLegOnly.ExtraQigongLevels);

        var boostedQg = new Dictionary<string, int>(baseQg) { ["md_shennong"] = 20 };
        var boostedStats = GameFormulas.ComputeDerivedStats("medic", 50, 3, boostedQg, new ParagonAllocation(), []);
        Assert.True(boostedStats.AtkMax > baseStats.AtkMax);
        Assert.True(boostedStats.Def > baseStats.Def);
    }
}
