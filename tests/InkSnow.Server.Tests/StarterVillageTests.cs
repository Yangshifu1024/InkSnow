using InkSnow.Server.Persistence;
using InkSnow.Server.Systems;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;
using Xunit;

namespace InkSnow.Server.Tests;

public sealed class StarterVillageTests : IDisposable
{
    private readonly GameRepository _repo = new("Sqlite", ":memory:");
    private static GameDataCatalog Data => GameDataCatalog.Shared;
    public void Dispose() => _repo.Dispose();

    private PlayerRuntime Create(string sect = "blade")
    {
        var account = _repo.CreateAccount("qingmo", "test", "salt");
        var row = _repo.CreateCharacter(account.Id, "晴川", sect, "male");
        var player = new PlayerRuntime
        {
            Record = _repo.LoadCharacterById(row.Id)!, AccountId = account.Id, SessionId = "test",
            SendRaw = (_, _) => { }, DisconnectAsync = (_, _) => Task.CompletedTask
        };
        player.RecomputeStats(0, false);
        return player;
    }

    [Fact]
    public void StarterHuntDestinationsHaveTargetsWithinDefaultRadius()
    {
        const string map = "starter_village";
        var monsters = new Dictionary<string, MonsterRuntime>();
        CombatAndAiSystem.SpawnMonstersForMap(map, 0, monsters, new SpatialGrid<MonsterRuntime>());
        // 留出寻路终点偏差和怪物游走距离，击败一只后仍能索敌。
        var radius = new AutoSettings().Radius - 16;
        foreach (var zone in Data.GetSpawnZonesForMap(map))
        {
            var x = (zone.XMin + zone.XMax) / 2.0;
            var z = (zone.ZMin + zone.ZMax) / 2.0;
            int nearby = monsters.Values.Count(m => m.Template.Id == zone.MonsterId &&
                Math.Pow(m.X - x, 2) + Math.Pow(m.Z - z, 2) <= radius * radius);
            Assert.True(nearby >= Math.Min(2, zone.Count), zone.Id);
        }
    }

    [Theory]
    [InlineData("blade", "righteous")]
    [InlineData("bow", "evil")]
    [InlineData("medic", "righteous")]
    [InlineData("sword", "evil")]
    [InlineData("spear", "righteous")]
    [InlineData("twinblade", "evil")]
    public void CompleteStarterRouteWithOnlyObjectiveKills(string sect, string faction)
    {
        var p = Create(sect);
        var r = p.Record;
        void Accept(string id)
        {
            var result = QuestSystem.AcceptQuest(p, id);
            Assert.True(result.Ok, $"{id} at level {r.Row.Level}: {result.Error}");
        }
        void Finish(string id)
        {
            var def = Data.Quests[id];
            var result = QuestSystem.CompleteQuest(p, id, 1, out _);
            Assert.True(result.Ok, $"{id}: {result.Error}");
            foreach (var reward in def.RewardItems)
            {
                var item = Data.Items[reward.ForSect(sect)];
                Assert.True(InventoryHelper.CountItem(r.Items, item.Id) >= reward.Count);
                if (item.Category.IsEquipment()) Assert.Null(GameFormulas.GetUnusableReason(item, sect, r.Row.Level));
            }
            Assert.False(QuestSystem.CompleteQuest(p, id, 1, out _).Ok);
        }
        void Hunt(string id, int count)
        {
            var monster = Data.Monsters[id];
            for (int i = 0; i < count; i++)
            {
                QuestSystem.OnKillMonster(p, id);
                var exp = (long)Math.Round(monster.Exp * GameFormulas.LevelDeltaExpMultiplier(r.Row.Level, monster.Level));
                ProgressionSystem.GrantExp(p, exp, 1, out _);
            }
        }
        void Enhance()
        {
            var weapon = r.Items.Single(i => i.EquippedSlot == ItemCategory.Weapon);
            ForgeSystem.EnhanceItem(p, _repo, weapon.Uid, null, null, 1, new Random(1));
        }

        Assert.Equal(1, r.Row.Level);
        Assert.Equal("hp_potion_small", r.Hotbar.HpPotionItemId);
        Assert.Equal("mp_potion_small", r.Hotbar.MpPotionItemId);
        Accept("Q1");
        Assert.DoesNotContain(QuestSystem.GetAvailableAndActiveForNpc(p, "qian_manguan"), q => q.QuestId == "Q1");
        QuestSystem.OnTalkNpc(p, "qian_manguan");
        Assert.DoesNotContain(QuestSystem.GetAvailableAndActiveForNpc(p, "shen_qingya"), q => q.QuestId == "Q1");
        Finish("Q1");
        Assert.Equal(15, InventoryHelper.CountItem(r.Items, "hp_potion_small"));
        Accept("Q2");
        Hunt("toad", 8);
        Finish("Q2");
        Accept("Q3");
        Hunt("wild_cat", 10);
        Finish("Q3");
        Accept("Q4");
        Enhance();
        Enhance();
        Assert.Equal(1, r.Quests.Single(q => q.QuestId == "Q4").Progress["0"]);
        Finish("Q4");
        Accept("Q3b");
        QuestSystem.OnTalkNpc(p, "qian_manguan");
        Hunt("fox", 6);
        Finish("Q3b");
        Accept("Q5");
        Hunt("fox", 10);
        Hunt("boar", 8);
        Finish("Q5");
        Accept("Q5b");
        QuestSystem.OnTalkNpc(p, "qian_manguan");
        Finish("Q5b");
        Accept("Q6");
        Accept("B0");
        r.Row.MapId = "taoxi_road";
        QuestSystem.OnKillMonster(p, "taoxi_leopard");
        Assert.Empty(r.Quests.Single(q => q.QuestId == "B0").Progress);
        r.Row.MapId = GameConstants.DefaultMapId;
        Assert.True(QuestSystem.HuntPriority(p, "grey_wolf") > QuestSystem.HuntPriority(p, "toad"));
        Hunt("grey_wolf", 14);
        Hunt("mad_bull", 1);
        Finish("B0");
        Assert.Contains(QuestSystem.GetAvailableAndActiveForNpc(p, "shen_qingya"),
            q => q.QuestId == "B0" && q.Status == QuestStatus.Available && q.Progress.Count == 0);
        Accept("B0");
        Assert.Empty(r.Quests.Single(q => q.QuestId == "B0").Progress);
        Finish("Q6");
        Assert.Equal(10, r.Row.Level);
        Accept("T1");
        Assert.True(ProgressionSystem.ChooseFaction(p, faction).Ok);
        Assert.Equal(0, r.Row.JobTier);
        Assert.Equal(FactionIds.None, r.Row.Faction);
        Hunt("mad_bull", 1);
        var trial = r.Quests.Single(q => q.QuestId == "T1");
        Assert.Equal(QuestStatus.Active, trial.Status);
        void PickUp()
        {
            var loot = new LootRuntime { Id = "horn", ItemId = "bull_horn", Kind = LootKind.Item };
            Assert.True(CombatAndAiSystem.PickupLoot(p, loot, new() { [loot.Id] = loot }, new(), 1));
            Assert.Equal(QuestStatus.Ready, trial.Status);
            Assert.Equal(1, trial.Progress["2"]);
        }
        PickUp();
        Assert.True(ShopAndDyeSystem.SellItem(p, _repo, r.Items.Single(i => i.ItemId == "bull_horn").Uid, 1).Ok);
        Assert.Equal(QuestStatus.Active, trial.Status);
        Assert.Equal(0, trial.Progress["2"]);
        PickUp();
        var envoy = faction == "evil" ? "lie_qianshan" : "gu_qingchuan";
        Assert.Contains(QuestSystem.GetAvailableAndActiveForNpc(p, envoy), q => q.QuestId == "T1");
        Finish("T1");
        _repo.SaveCharacterFull(r);
        var saved = _repo.LoadCharacterById(p.CharId)!;
        Assert.Equal(1, saved.Row.JobTier);
        Assert.Equal(faction, saved.Row.Faction);
        Assert.Equal(0, InventoryHelper.CountItem(saved.Items, "bull_horn"));
        Assert.Contains(saved.Hotbar.Slots, id => id != null && Data.Skills[id].RequiredJobTier == 1);
    }

    [Fact]
    public void FactionChoiceSurvivesReconnectButNotAbandonment()
    {
        var p = Create("bow");
        p.Record.Row.Level = 10;
        Assert.True(QuestSystem.AcceptQuest(p, "T1").Ok);
        Assert.False(ProgressionSystem.ChooseFaction(p, "unknown").Ok);
        Assert.True(ProgressionSystem.ChooseFaction(p, "evil").Ok);
        _repo.SaveCharacterFull(p.Record);
        var saved = _repo.LoadCharacterById(p.CharId)!;
        Assert.Equal(0, saved.Row.JobTier);
        Assert.Equal(FactionIds.None, saved.Row.Faction);
        Assert.Equal("lie_qianshan", Data.Quests["T1"].TurnInFor(saved.Quests.Single(), saved.Row.Faction));
        Assert.True(QuestSystem.AbandonQuest(p, "T1"));
        Assert.False(ProgressionSystem.CanChooseFaction(p));
        Assert.True(QuestSystem.AcceptQuest(p, "T1").Ok);
        Assert.Equal(0, p.Record.Quests.Single().Progress["0"]);
    }

    [Fact]
    public void FullBagRetainsQuestAndMaterialsUntilAllRewardsFit()
    {
        var p = Create();
        var r = p.Record;
        r.Row.Level = 10;
        Assert.True(QuestSystem.AcceptQuest(p, "T1").Ok);
        Assert.True(ProgressionSystem.ChooseFaction(p, "evil").Ok);
        QuestSystem.OnKillMonster(p, "mad_bull");
        Assert.True(InventoryHelper.AddItem(r.Items, "bull_horn"));
        while (InventoryHelper.UsedBagSlots(r.Items) < GameConstants.MaxInventorySlots)
            Assert.True(InventoryHelper.AddItem(r.Items, "leather_gloves"));
        var gold = r.Row.Gold;
        Assert.False(QuestSystem.CompleteQuest(p, "T1", 2, out _).Ok);
        Assert.Equal(1, InventoryHelper.CountItem(r.Items, "bull_horn"));
        Assert.Equal(0, InventoryHelper.CountItem(r.Items, "blade_wp_lv10"));
        Assert.Equal(gold, r.Row.Gold);
        Assert.Equal(0, r.Row.JobTier);
        Assert.Equal(QuestStatus.Ready, r.Quests.Single().Status);
        Assert.False(InventoryHelper.AddItem(r.Items, "hp_potion_small", 999));
        Assert.Equal(10, InventoryHelper.CountItem(r.Items, "hp_potion_small"));
        Assert.True(InventoryHelper.ConsumeItem(r.Items, "leather_gloves", 1));
        Assert.True(QuestSystem.CompleteQuest(p, "T1", 2, out _).Ok);
        Assert.Equal(1, InventoryHelper.CountItem(r.Items, "blade_wp_lv10"));
    }

    [Fact]
    public async Task QuestPacketsRequireTheCorrectNearbyNpc()
    {
        var p = Create();
        await using var manager = new ZoneManager(_repo, new(), new());
        var zone = manager.GetOrCreateZone(GameConstants.DefaultMapId);
        zone.AddPlayer(p);
        void Send(PacketType type, string id) => zone.HandlePacket(p.CharId,
            PacketEnvelope.Decode(PacketEnvelope.Encode(type, new StringIdPacket { Id = id }))!);
        void Approach(string id) => zone.Enqueue(() =>
        {
            var npc = Data.NpcsById[id];
            p.X = npc.X;
            p.Z = npc.Z;
        });
        async Task Flush()
        {
            var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
            zone.Enqueue(done.SetResult);
            await done.Task.WaitAsync(TimeSpan.FromSeconds(3));
        }

        Send(PacketType.InteractNpc, "shen_qingya");
        Send(PacketType.AcceptQuest, "Q1");
        await Flush();
        Assert.Empty(p.Record.Quests);
        Approach("shen_qingya");
        Send(PacketType.InteractNpc, "shen_qingya");
        Send(PacketType.AcceptQuest, "Q1");
        Send(PacketType.InteractNpc, "qian_manguan");
        await Flush();
        Assert.Equal(QuestStatus.Active, p.Record.Quests.Single().Status);
        Approach("qian_manguan");
        Send(PacketType.InteractNpc, "qian_manguan");
        Approach("shen_qingya");
        Send(PacketType.InteractNpc, "shen_qingya");
        Send(PacketType.CompleteQuest, "Q1");
        await Flush();
        Assert.Equal(QuestStatus.Ready, p.Record.Quests.Single().Status);
        Approach("qian_manguan");
        Send(PacketType.InteractNpc, "qian_manguan");
        Send(PacketType.CompleteQuest, "Q1");
        await Flush();
        Assert.Equal(QuestStatus.Completed, p.Record.Quests.Single().Status);
    }

    [Fact]
    public void HuntPrefersQuestTargetAndSkipsTrivialMobs()
    {
        var p = Create();
        p.X = 0;
        p.Z = 220;
        p.Record.Row.Level = 7;
        p.Record.AutoSettings.Enabled = true;
        var grid = new SpatialGrid<MonsterRuntime>();
        var monsters = new Dictionary<string, MonsterRuntime>();
        void Place(string id, double distance)
        {
            var m = new MonsterRuntime { Id = id, Template = Data.Monsters[id], MapId = p.MapId,
                Hp = 100, X = distance, Z = p.Z };
            monsters.Add(id, m);
            grid.Update(id, m, m.X, m.Z);
        }
        void Tick() => CombatAndAiSystem.TickAutoHunt(p, 0.05, 2000, new(), monsters, new(), new(), grid, new(), new());
        Place("toad", 5);
        Tick();
        Assert.Null(p.AutoTargetMonsterId);
        Place("grey_wolf", 10);
        Place("wild_cat", 20);
        Assert.True(QuestSystem.AcceptQuest(p, "Q3").Ok);
        Tick();
        Assert.Equal("wild_cat", p.AutoTargetMonsterId);
    }

    [Fact]
    public void MerchantRequiresDialogueMapDistanceAndStock()
    {
        var p = Create();
        bool Buy(string id, string item = "hp_potion_small") => ShopAndDyeSystem.BuyFromNpc(p, _repo, id, item, 1).Ok;
        var shop = Data.NpcsById["qian_manguan"];
        p.DialogueNpcId = shop.Id;
        Assert.False(Buy(shop.Id));
        p.X = shop.X;
        p.Z = shop.Z;
        p.Record.Row.MapId = "taoxi_road";
        Assert.False(Buy(shop.Id));
        p.Record.Row.MapId = shop.MapId;
        Assert.False(Buy(shop.Id, "bull_horn"));
        Assert.True(Buy(shop.Id));
        p.DialogueNpcId = null;
        Assert.False(Buy(shop.Id));
        Assert.False(Buy("unknown"));
    }

    [Fact]
    public void LowHpWaitsForCombatAndDeathStopsHunting()
    {
        var p = Create();
        p.X = 120;
        p.Z = -225;
        p.Record.Items.Clear();
        p.Record.Row.Hp = 1;
        InventoryHelper.AddItem(p.Record.Items, "hp_potion_mid");
        Assert.False(CombatAndAiSystem.UseConsumable(p, "hp_potion_mid", 10));
        p.CombatEndsAtMs = 6000;
        var settings = p.Record.AutoSettings;
        settings.Enabled = settings.ReturnWhenLowHp = true;
        void Tick(long time) => CombatAndAiSystem.TickAutoHunt(p, 0.05, time, new(), new(), new(), new(), new(), new(), new());
        Tick(2000);
        Assert.False(settings.Enabled);
        Assert.True(p.WaitingForRecall);
        Assert.Equal(0, p.RecallEndsAtMs);
        Tick(8000);
        Assert.True(p.RecallEndsAtMs > 8000);
        settings.Enabled = true;
        p.Record.Row.Exp = 1;
        ProgressionSystem.ApplyDeathPenalty(p);
        Assert.False(settings.Enabled);
        Assert.Equal(0, p.Record.Row.Exp);
        Assert.Equal(0, p.RecallEndsAtMs);
    }
}
