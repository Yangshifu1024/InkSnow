using System.Collections.Concurrent;
using InkSnow.Server.Auth;
using InkSnow.Server.Net;
using InkSnow.Server.Persistence;
using InkSnow.Server.Services;
using InkSnow.Server.Systems;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;
using LiteNetLib;
using Xunit;

namespace InkSnow.Server.Tests;

public class ServerIntegrationTests : IDisposable
{
    private readonly GameRepository _repo = new("Sqlite", ":memory:");
    private readonly SessionRegistry _sessions = new();
    private readonly PartyManager _parties = new();
    private readonly ZoneManager _zones;
    private readonly LiteNetGameServer _udp;
    private const string JwtSecret = "test-secret-key-at-least-32-chars-long";

    public ServerIntegrationTests()
    {
        _zones = new ZoneManager(_repo, _sessions, _parties);
        _udp = new LiteNetGameServer(_repo, _sessions, _zones, JwtSecret);
        _udp.Start(0); // random ephemeral port
    }

    public void Dispose()
    {
        _udp.Dispose();
        _zones.DisposeAsync().AsTask().GetAwaiter().GetResult();
        _repo.Dispose();
    }

    private (string Token, CharacterSummary Char) CreateAccountAndChar(string username, string charName, string sect = "blade", string gender = "male")
    {
        var (h, s) = PasswordHasher.HashPassword("password123");
        var acc = _repo.CreateAccount(username, h, s);
        var token = JwtHelper.SignToken(new JwtClaims(acc.Id, acc.Username), JwtSecret);
        var ch = _repo.CreateCharacter(acc.Id, charName, sect, gender);
        return (token, ch);
    }

    private sealed class TestUdpClient : IDisposable
    {
        private readonly EventBasedNetListener _listener = new();
        private readonly NetManager _mgr;
        private NetPeer? _peer;
        public ConcurrentQueue<PacketEnvelope> Inbox { get; } = new();
        public bool Connected => _peer?.ConnectionState == ConnectionState.Connected;
        private readonly CancellationTokenSource _cts = new();
        private readonly Task _poll;

        public TestUdpClient(int port)
        {
            _mgr = new NetManager(_listener) { AutoRecycle = true, ChannelsCount = 2 };
            _listener.NetworkReceiveEvent += (_, reader, _, _) =>
            {
                var env = PacketEnvelope.Decode(reader.GetRemainingBytesSpan());
                if (env is not null) Inbox.Enqueue(env);
            };
            _mgr.Start();
            _peer = _mgr.Connect("127.0.0.1", port, LiteNetGameServer.ConnectionKey);
            _poll = Task.Run(async () =>
            {
                while (!_cts.IsCancellationRequested)
                {
                    _mgr.PollEvents();
                    await Task.Delay(5);
                }
            });
        }

        public void Send<T>(PacketType type, T payload, DeliveryMethod dm = DeliveryMethod.ReliableOrdered)
        {
            var ch = dm == DeliveryMethod.Sequenced ? (byte)1 : (byte)0;
            _peer?.Send(PacketEnvelope.Encode(type, payload), ch, dm);
        }

        public async Task<PacketEnvelope?> WaitForAsync(PacketType type, int timeoutMs = 4000)
        {
            var deadline = DateTimeOffset.UtcNow.AddMilliseconds(timeoutMs);
            while (DateTimeOffset.UtcNow < deadline)
            {
                var items = Inbox.ToArray();
                var hit = items.FirstOrDefault(x => x.Type == type);
                if (hit is not null) return hit;
                await Task.Delay(15);
            }
            return null;
        }

        public void Dispose()
        {
            _cts.Cancel();
            try { _poll.Wait(500); } catch { }
            _mgr.Stop();
            _cts.Dispose();
        }
    }

    [Fact]
    public void Repository_AuthAndCharacterLifecycle()
    {
        var (h, s) = PasswordHasher.HashPassword("Secret#1");
        Assert.True(PasswordHasher.VerifyPassword("Secret#1", h, s));
        Assert.False(PasswordHasher.VerifyPassword("Wrong#1", h, s));

        var acc = _repo.CreateAccount("tester01", h, s);
        var ch = _repo.CreateCharacter(acc.Id, "墨雪少侠", "blade", "male");
        Assert.Equal("starter_village", ch.MapId);
        Assert.Equal(1, ch.Level);

        var list = _repo.ListCharactersByAccount(acc.Id);
        Assert.Single(list);
        Assert.NotNull(list[0].WeaponItemId);

        Assert.True(_repo.DeleteCharacter(acc.Id, ch.Id));
        Assert.Empty(_repo.ListCharactersByAccount(acc.Id));
    }

    [Fact]
    public async Task LiteNet_TwoPlayersMoveAndSeeEachOtherAndKickOnDuplicateLogin()
    {
        var (t1, c1) = CreateAccountAndChar("u_alice", "清风剑客", "sword", "female");
        var (t2, c2) = CreateAccountAndChar("u_bob", "重刀豪杰", "blade", "male");

        using var cli1 = new TestUdpClient(_udp.Port);
        using var cli2 = new TestUdpClient(_udp.Port);
        await Task.Delay(150);
        Assert.True(cli1.Connected);
        Assert.True(cli2.Connected);

        cli1.Send(PacketType.AuthHandshake, new AuthHandshakePacket { Token = t1, CharacterId = c1.Id, MapId = "starter_village" });
        cli2.Send(PacketType.AuthHandshake, new AuthHandshakePacket { Token = t2, CharacterId = c2.Id, MapId = "starter_village" });

        Assert.NotNull(await cli1.WaitForAsync(PacketType.HandshakeOk));
        Assert.NotNull(await cli2.WaitForAsync(PacketType.HandshakeOk));

        // Verify both appear in each other's AOI snapshot
        var deadline = DateTimeOffset.UtcNow.AddSeconds(3);
        bool sawBoth = false;
        while (DateTimeOffset.UtcNow < deadline && !sawBoth)
        {
            while (cli1.Inbox.TryDequeue(out var env))
            {
                if (env.Type == PacketType.ZoneSnapshot)
                {
                    var snap = env.DecodePayload<ZoneSnapshotPacket>();
                    if (snap is not null && snap.Players.Any(p => p.CharId == c1.Id) && snap.Players.Any(p => p.CharId == c2.Id))
                    {
                        sawBoth = true;
                        break;
                    }
                }
            }
            if (!sawBoth) await Task.Delay(30);
        }
        Assert.True(sawBoth, "Both players should see each other in starter_village AOI snapshot.");

        // Duplicate login kicks old session with 4001
        using var cli1Dup = new TestUdpClient(_udp.Port);
        await Task.Delay(150);
        cli1Dup.Send(PacketType.AuthHandshake, new AuthHandshakePacket { Token = t1, CharacterId = c1.Id, MapId = "starter_village" });
        var kicked = await cli1.WaitForAsync(PacketType.Kicked);
        Assert.NotNull(kicked);
        Assert.Contains("4001", kicked!.DecodePayload<SystemNoticePacket>()!.Message);
    }

    [Fact]
    public void Forge_EnhancementBlessingGuaranteeAndZeroSilverInherit()
    {
        var (_, ch) = CreateAccountAndChar("u_forge", "百炼铁匠", "blade", "male");
        var rec = _repo.LoadCharacterById(ch.Id)!;
        var p = new PlayerRuntime
        {
            SessionId = "s_test", AccountId = rec.Row.AccountId, Record = rec,
            SendRaw = (_, _) => { }, DisconnectAsync = (_, _) => Task.CompletedTask,
        };
        p.Record.Row.Gold = 500_000;
        InventoryHelper.AddItem(p.Record.Items, "enhance_stone", 100);
        InventoryHelper.AddItem(p.Record.Items, "refined_iron", 50);
        InventoryHelper.AddItem(p.Record.Items, "cold_crystal", 50);

        var weapon = p.Record.Items.First(i => i.EquippedSlot == ItemCategory.Weapon);
        // Guaranteed +1
        var r1 = ForgeSystem.EnhanceItem(p, _repo, weapon.Uid, null, null, 0, new Random(1));
        Assert.True(r1.Success);
        Assert.Equal(1, weapon.EnhanceLevel);

        // Blessing 100 guarantees upgrade
        weapon.EnhanceLevel = 6;
        weapon.Blessing = GameConstants.MaxBlessing;
        var r7 = ForgeSystem.EnhanceItem(p, _repo, weapon.Uid, null, null, 0, new Random(99));
        Assert.True(r7.Success);
        Assert.Equal(7, weapon.EnhanceLevel);

        // 0 silver lossless inherit
        var newWp = new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = weapon.ItemId, SlotType = ItemCategory.Weapon, Quantity = 1, Rarity = ItemRarity.Rare };
        p.Record.Items.Add(newWp);
        var goldBefore = p.Record.Row.Gold;
        var (ok, _) = ForgeSystem.InheritEnhance(p, _repo, weapon.Uid, newWp.Uid, 0);
        Assert.True(ok);
        Assert.Equal(goldBefore, p.Record.Row.Gold);
        Assert.Equal(7, newWp.EnhanceLevel);
        Assert.Equal(0, weapon.EnhanceLevel);
    }

    [Fact]
    public void Stall_AtomicTradeAndZeroTaxBug()
    {
        var (_, cS) = CreateAccountAndChar("u_seller", "摊主老王");
        var (_, cB) = CreateAccountAndChar("u_buyer", "买主小李");
        var recS = _repo.LoadCharacterById(cS.Id)!;
        var recB = _repo.LoadCharacterById(cB.Id)!;
        var seller = new PlayerRuntime { SessionId = "s1", AccountId = recS.Row.AccountId, Record = recS, SendRaw = (_, _) => { }, DisconnectAsync = (_, _) => Task.CompletedTask };
        var buyer = new PlayerRuntime { SessionId = "s2", AccountId = recB.Row.AccountId, Record = recB, SendRaw = (_, _) => { }, DisconnectAsync = (_, _) => Task.CompletedTask };
        seller.X = 0; seller.Z = 0;
        buyer.X = 2; buyer.Z = 0;
        buyer.Record.Row.Gold = 1000;
        var stone = seller.Record.Items.First(i => i.ItemId == "enhance_stone");
        var (openOk, _) = StallSystem.OpenStall(seller, "好物铺");
        Assert.True(openOk);
        var (addOk, _) = StallSystem.AddSlot(seller, stone.Uid, 500);
        Assert.True(addOk);
        var goldS = seller.Record.Row.Gold;
        var (buyOk, _) = StallSystem.BuySlot(buyer, seller, 0, _repo);
        Assert.True(buyOk);
        Assert.Equal(500, buyer.Record.Row.Gold);
        Assert.Equal(goldS + 490, seller.Record.Row.Gold); // 2% tax
        Assert.Contains(buyer.Record.Items, i => i.Uid == stone.Uid);
        Assert.DoesNotContain(seller.Record.Items, i => i.Uid == stone.Uid);
    }

    [Fact]
    public void Quest_And_Gm_And_Progression_Flow()
    {
        var (_, c) = CreateAccountAndChar("u_quest", "少年游侠");
        var rec = _repo.LoadCharacterById(c.Id)!;
        var p = new PlayerRuntime { SessionId = "sq", AccountId = rec.Row.AccountId, Record = rec, SendRaw = (_, _) => { }, DisconnectAsync = (_, _) => Task.CompletedTask };
        p.RecomputeStats(0, false);

        var (accOk, _) = QuestSystem.AcceptQuest(p, "Q1");
        Assert.True(accOk);
        QuestSystem.OnTalkNpc(p, "qian_manguan");
        var (compOk, _) = QuestSystem.CompleteQuest(p, "Q1", 0, out _);
        Assert.True(compOk);
        Assert.Equal(QuestStatus.Completed, p.Record.Quests.First(q => q.QuestId == "Q1").Status);

        // GM level 10 locks at tier 0 until transfer 1
        CombatAndAiSystem.ExecuteGmCommand(p, "/lv 10", 0, (_, _, _) => { });
        Assert.Equal(10, p.Record.Row.Level);
        Assert.False(ProgressionSystem.ChooseFaction(p, "righteous").Ok);
        Assert.True(QuestSystem.AcceptQuest(p, "T1").Ok);
        Assert.True(ProgressionSystem.ChooseFaction(p, "righteous").Ok);
        Assert.Equal(0, rec.Row.JobTier);
        Assert.False(QuestSystem.CompleteQuest(p, "T1", 0, out _).Ok);
        QuestSystem.OnKillMonster(p, "mad_bull");
        Assert.True(InventoryHelper.AddItem(rec.Items, "bull_horn"));
        Assert.True(QuestSystem.CompleteQuest(p, "T1", 0, out _).Ok);
        Assert.Equal(1, p.Record.Row.JobTier);
        Assert.Equal("righteous", p.Record.Row.Faction);

        // Death penalty deducts 1% exp, never drops level
        p.Record.Row.Exp = 5000;
        var expectedPenalty = GameFormulas.ComputeDeathExpPenalty(p.Record.Row.Level);
        ProgressionSystem.ApplyDeathPenalty(p);
        Assert.Equal(10, p.Record.Row.Level);
        Assert.Equal(5000 - expectedPenalty, p.Record.Row.Exp);
    }

    [Fact]
    public void Social_Guild_Leaderboard_Mail_Flow()
    {
        var (_, c1) = CreateAccountAndChar("u_g1", "帮主甲");
        var (_, c2) = CreateAccountAndChar("u_g2", "帮众乙");
        _repo.AddFriend(c1.Id, c2.Id);
        Assert.Single(_repo.GetFriends(c1.Id, _ => false));

        var g = _repo.CreateGuild(c1.Id, "墨雪盟", "righteous", _ => true);
        Assert.Equal("墨雪盟", g.Name);
        Assert.True(_repo.JoinGuild(c2.Id, g.Id));
        Assert.True(_repo.GuildCheckin(c1.Id));
        Assert.False(_repo.GuildCheckin(c1.Id)); // once per day

        _repo.SendMail(c1.Id, "系统", "欢迎信", "闯荡江湖顺利", 500, [new MailAttachmentItem { ItemId = "enhance_stone", Quantity = 2 }]);
        var mails = _repo.ListMails(c1.Id);
        Assert.Single(mails);
        var claimed = _repo.ClaimMail(c1.Id, mails[0].Id);
        Assert.NotNull(claimed);
        Assert.Null(_repo.ClaimMail(c1.Id, mails[0].Id)); // cannot double claim

        var lb = _repo.GetLeaderboard(LeaderboardCategory.Level);
        Assert.True(lb.Entries.Count >= 2);
    }

    [Fact]
    public void GameplayRedlines_PassiveStarter_ZeroReward_PkMatrix_LockedItems_BatchSalvage()
    {
        // 1. Starter village monsters strictly passive (aggro=0)
        var svMonsters = new Dictionary<string, MonsterRuntime>();
        var svGrid = new SpatialGrid<MonsterRuntime>();
        CombatAndAiSystem.SpawnMonstersForMap("starter_village", 0, svMonsters, svGrid);
        Assert.True(svMonsters.Count > 100);
        Assert.All(svMonsters.Values, m => Assert.False(m.IsAggressive));

        // 2. PK Matrix rules
        var rSafe = GameFormulas.CanPlayerAttackPlayer("starter_village", 0, 0, "righteous", 2, true, null, 2, 0, "evil", 2, true, null);
        Assert.False(rSafe.Allowed);
        var rSameFac = GameFormulas.CanPlayerAttackPlayer("taoxi_road", 200, 200, "righteous", 2, true, null, 202, 200, "righteous", 2, true, null);
        Assert.False(rSameFac.Allowed);
        var rSameParty = GameFormulas.CanPlayerAttackPlayer("taoxi_road", 200, 200, "righteous", 2, true, "p1", 202, 200, "evil", 2, true, "p1");
        Assert.False(rSameParty.Allowed);
        var rOneOff = GameFormulas.CanPlayerAttackPlayer("taoxi_road", 200, 200, "righteous", 2, true, null, 202, 200, "evil", 2, false, null);
        Assert.False(rOneOff.Allowed);
        var rOk = GameFormulas.CanPlayerAttackPlayer("taoxi_road", 200, 200, "righteous", 2, true, null, 202, 200, "evil", 2, true, null);
        Assert.True(rOk.Allowed);

        // 3. Locked item protection across sell / salvage / enhance / inherit / reroll / stall
        var (_, c) = CreateAccountAndChar("u_lock", "铁锁侠客");
        var rec = _repo.LoadCharacterById(c.Id)!;
        var p = new PlayerRuntime { SessionId = "sl", AccountId = rec.Row.AccountId, Record = rec, SendRaw = (_, _) => { }, DisconnectAsync = (_, _) => Task.CompletedTask };
        var wp = p.Record.Items.First(i => i.EquippedSlot == ItemCategory.Weapon);
        wp.Locked = true;
        Assert.False(ForgeSystem.EnhanceItem(p, _repo, wp.Uid, null, null, 0).Success);

        var bagWp = new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = wp.ItemId, SlotType = ItemCategory.Weapon, Quantity = 1, Rarity = ItemRarity.Common, Locked = true };
        var bagUnlocked = new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = wp.ItemId, SlotType = ItemCategory.Weapon, Quantity = 1, Rarity = ItemRarity.Common, Locked = false };
        var bagEpic = new ItemInstance { Uid = Guid.NewGuid().ToString(), ItemId = wp.ItemId, SlotType = ItemCategory.Weapon, Quantity = 1, Rarity = ItemRarity.Epic, Locked = false };
        p.Record.Items.AddRange([bagWp, bagUnlocked, bagEpic]);
        Assert.False(ShopAndDyeSystem.SellItem(p, _repo, bagWp.Uid, 1).Ok);
        Assert.False(ForgeSystem.SalvageItem(p, _repo, bagWp.Uid).Ok);
        StallSystem.OpenStall(p, "锁测试");
        Assert.False(StallSystem.AddSlot(p, bagWp.Uid, 100).Ok);

        // 4. Batch salvage removes ONLY unlocked common/uncommon non-enhanced non-legendary items
        var (salOk, _) = ForgeSystem.BatchSalvage(p, _repo, ItemRarity.Uncommon, false);
        Assert.True(salOk);
        Assert.Contains(p.Record.Items, i => i.Uid == bagWp.Uid);
        Assert.Contains(p.Record.Items, i => i.Uid == bagEpic.Uid);
        Assert.DoesNotContain(p.Record.Items, i => i.Uid == bagUnlocked.Uid);

        // 5. High level killing low monster (>5 delta) yields ZERO exp/gold/loot
        p.Record.Row.Level = 50;
        p.Record.Row.JobTier = 3;
        p.Record.Row.Exp = 0;
        p.Record.Row.Gold = 0;
        p.RecomputeStats(0, false);
        var lowMon = svMonsters.Values.First(m => m.Template.Level <= 10);
        var loots = new Dictionary<string, LootRuntime>();
        var lGrid = new SpatialGrid<LootRuntime>();
        var players = new Dictionary<string, PlayerRuntime> { [p.CharId] = p };
        p.X = lowMon.X; p.Z = lowMon.Z;
        lowMon.Hp = 1;
        CombatAndAiSystem.HandleAttack(p, "monster", lowMon.Id, "blade_putong_zhanji", players, svMonsters, loots, svGrid, lGrid, 1000, out _);
        Assert.Equal(0, p.Record.Row.Exp);
        Assert.Empty(loots);

        // 6. Taking damage interrupts recall channel
        p.RecallEndsAtMs = 999_999;
        CombatAndAiSystem.ApplyDamageToPlayer(p, 5, 1000);
        Assert.Equal(0, p.RecallEndsAtMs);
    }

    [Fact]
    public async Task Combat_AutoHuntSync_RangePrecheck_And_AoiDistanceSorting()
    {
        var (token, c1) = CreateAccountAndChar($"ah_{Guid.NewGuid():N}"[..12], $"侠{Guid.NewGuid():N}"[..6]);
        var accId = JwtHelper.VerifyToken(token, JwtSecret)!.AccountId;
        var rec = _repo.LoadCharacterForAccount(accId, c1.Id)!;
        var p = new PlayerRuntime
        {
            SessionId = "s_ah", AccountId = accId, Record = rec,
            SendRaw = (_, _) => { }, DisconnectAsync = (_, _) => Task.CompletedTask,
        };
        p.Record.Row.Level = 5;
        p.RecomputeStats(0, false);
        p.Record.Row.Hp = p.Stats.MaxHp;
        p.Record.Row.Mp = p.Stats.MaxMp;

        var svMonsters = new Dictionary<string, MonsterRuntime>();
        var mGrid = new SpatialGrid<MonsterRuntime>();
        var pGrid = new SpatialGrid<PlayerRuntime>();
        var lGrid = new SpatialGrid<LootRuntime>();
        var loots = new Dictionary<string, LootRuntime>();
        CombatAndAiSystem.SpawnMonstersForMap("starter_village", 0, svMonsters, mGrid);

        // 1. Out-of-range HandleAttack must NOT burn MP or start cooldown
        var target = svMonsters.Values.First(m => m.Template.Id == "toad" && m.Z > 180);
        p.X = target.X + 20.0;
        p.Z = target.Z;
        pGrid.Update(p.CharId, p, p.X, p.Z);
        var players = new Dictionary<string, PlayerRuntime> { [p.CharId] = p };
        int mpBefore = p.Record.Row.Mp;
        CombatAndAiSystem.HandleAttack(p, "monster", target.Id, "blade_duanshan_zhongpi", players, svMonsters, loots, mGrid, lGrid, 2000, pGrid, out _);
        Assert.Equal(mpBefore, p.Record.Row.Mp);
        Assert.False(p.Cooldowns.ContainsKey("blade_duanshan_zhongpi"));

        // 2. TickAutoHunt moves player, updates playerGrid & MovedOrChangedThisTick, then attacks and damages target
        p.Record.AutoSettings.Enabled = true;
        p.Record.AutoSettings.Radius = 35;
        p.AutoTargetMonsterId = target.Id;
        p.MovedOrChangedThisTick = false;
        double startX = p.X;
        var evs = new List<CombatEventDto>();
        CombatAndAiSystem.TickAutoHunt(p, 0.2, 2200, players, svMonsters, loots, pGrid, mGrid, lGrid, evs);
        Assert.True(p.X < startX);
        Assert.True(p.MovedOrChangedThisTick);

        // Move player inside melee range and trigger attack -> must mark monster MovedOrChangedThisTick
        p.X = target.X + 1.5;
        p.Z = target.Z;
        pGrid.Update(p.CharId, p, p.X, p.Z);
        target.MovedOrChangedThisTick = false;
        target.Hp = 500;
        CombatAndAiSystem.HandleAttack(p, "monster", target.Id, "blade_putong_zhanji", players, svMonsters, loots, mGrid, lGrid, 3500, pGrid, out var hitEvs);
        Assert.True(target.MovedOrChangedThisTick);
        Assert.Contains(hitEvs, e => e.Kind == CombatEventKind.Damage && e.TargetId == target.Id);

        // 3. ZoneInstance AOI snapshot at south wetland (24, 210) with >100 nearby monsters MUST include the closest monster
        var zone = new ZoneInstance("starter_village", 0, _repo, new SessionRegistry(), new PartyManager(), new ZoneManager(_repo, new SessionRegistry(), new PartyManager()));
        ZoneSnapshotPacket? receivedSnap = null;
        var c2 = _repo.CreateCharacter(accId, $"影{Guid.NewGuid():N}"[..6], "blade", "male");
        var snapRec = _repo.LoadCharacterForAccount(accId, c2.Id)!;
        var snapPlayer = new PlayerRuntime
        {
            SessionId = "s_aoi", AccountId = accId, Record = snapRec,
            SendRaw = (t, bytes) =>
            {
                if (t == PacketType.ZoneSnapshot)
                    receivedSnap = PacketEnvelope.Decode(bytes)?.DecodePayload<ZoneSnapshotPacket>();
            },
            DisconnectAsync = (_, _) => Task.CompletedTask,
        };
        snapPlayer.X = 24;
        snapPlayer.Z = 210;
        zone.AddPlayer(snapPlayer);
        var deadline = DateTime.UtcNow.AddSeconds(3);
        while (receivedSnap is null && DateTime.UtcNow < deadline) await Task.Delay(20);
        Assert.NotNull(receivedSnap);
        Assert.True(receivedSnap!.Monsters.Count > 0);
        Assert.True(receivedSnap.Monsters.Count <= GameConstants.MaxAoiMonstersPerSnapshot);
        double closestDist = receivedSnap.Monsters.Min(m => IsoProjection.Distance2D(24, 210, m.X, m.Z));
        Assert.True(closestDist < 20.0, $"Expected closest monster <20m from (24,210), got {closestDist:F1}m");
        // 4. Passive starter_village monsters near a player MUST patrol/wander
        foreach (var m in svMonsters.Values) m.MovedOrChangedThisTick = false;
        var patrolAnchor = svMonsters.Values.First(m => m.Template.Id == "toad" && m.Z > 180);
        p.X = patrolAnchor.X;
        p.Z = patrolAnchor.Z;
        pGrid.Update(p.CharId, p, p.X, p.Z);
        var patrolEvs = new List<CombatEventDto>();
        bool anyPatrolled = false;
        for (int tick = 1; tick <= 120; tick++)
        {
            CombatAndAiSystem.TickMonsters(0.05, 4000 + tick * 50, "starter_village", svMonsters, players, mGrid, pGrid, patrolEvs, tick, loots, lGrid);
            if (svMonsters.Values.Any(m => !m.IsAggressive && m.State == "idle" && m.MovedOrChangedThisTick && IsoProjection.Distance2D(m.SpawnX, m.SpawnZ, m.X, m.Z) > 0.05))
            {
                anyPatrolled = true;
                break;
            }
        }
        Assert.True(anyPatrolled, "Expected passive starter_village monsters near player to patrol/wander.");

        await zone.DisposeAsync();
    }

    [Fact]
    public void PickupAllNearbyLoot_CollectsAllPickable_RespectsRangeProtectionAndFullBag()
    {
        var (token, c1) = CreateAccountAndChar($"pk_{Guid.NewGuid():N}"[..12], $"拾{Guid.NewGuid():N}"[..6]);
        var accId = JwtHelper.VerifyToken(token, JwtSecret)!.AccountId;
        var rec = _repo.LoadCharacterForAccount(accId, c1.Id)!;
        var p = new PlayerRuntime
        {
            SessionId = "s_pk", AccountId = accId, Record = rec,
            SendRaw = (_, _) => { }, DisconnectAsync = (_, _) => Task.CompletedTask,
        };
        p.X = 10;
        p.Z = 10;
        p.Record.Row.Gold = 0;
        long nowMs = 50_000;

        var loots = new Dictionary<string, LootRuntime>();
        var lGrid = new SpatialGrid<LootRuntime>();
        void AddLoot(LootRuntime l)
        {
            loots[l.Id] = l;
            lGrid.Update(l.Id, l, l.X, l.Z);
        }

        // 1. In-range gold + own item + expired-protection item
        AddLoot(new LootRuntime { Id = "l_g1", Kind = LootKind.Gold, GoldAmount = 120, Label = "120 碎银", X = 11, Z = 10, OwnerCharId = p.CharId, ProtectedUntilMs = nowMs + 10_000, ExpiresAtMs = nowMs + 60_000 });
        AddLoot(new LootRuntime { Id = "l_i1", Kind = LootKind.Item, ItemId = ItemIds.HpPotionSmall, Quantity = 2, Rarity = ItemRarity.Common, Label = "金创药", X = 12, Z = 11, OwnerCharId = p.CharId, ProtectedUntilMs = nowMs + 10_000, ExpiresAtMs = nowMs + 60_000 });
        AddLoot(new LootRuntime { Id = "l_i2", Kind = LootKind.Item, ItemId = ItemIds.MpPotionSmall, Quantity = 1, Rarity = ItemRarity.Common, Label = "回气丹", X = 13, Z = 10, OwnerCharId = "other_char", ProtectedUntilMs = nowMs - 1, ExpiresAtMs = nowMs + 60_000 });
        // 2. Protected loot belonging to another player (must NOT be picked up)
        AddLoot(new LootRuntime { Id = "l_prot", Kind = LootKind.Item, ItemId = ItemIds.EnhanceStone, Quantity = 1, Rarity = ItemRarity.Rare, Label = "强化石", X = 10.5, Z = 10.5, OwnerCharId = "other_char", ProtectedUntilMs = nowMs + 10_000, ExpiresAtMs = nowMs + 60_000 });
        // 3. Out-of-range loot (>8m, must NOT be picked up)
        AddLoot(new LootRuntime { Id = "l_far", Kind = LootKind.Gold, GoldAmount = 500, Label = "500 碎银", X = 25, Z = 10, OwnerCharId = p.CharId, ProtectedUntilMs = nowMs + 10_000, ExpiresAtMs = nowMs + 60_000 });

        int picked = CombatAndAiSystem.PickupAllNearbyLoot(p, loots, lGrid, nowMs, 8.0);
        Assert.Equal(3, picked);
        Assert.Equal(120, p.Record.Row.Gold);
        Assert.False(loots.ContainsKey("l_g1"));
        Assert.False(loots.ContainsKey("l_i1"));
        Assert.False(loots.ContainsKey("l_i2"));
        Assert.True(loots.ContainsKey("l_prot"));
        Assert.True(loots.ContainsKey("l_far"));

        // 4. Full bag: gold is STILL picked up while unstackable item stays on ground
        p.Record.Items.RemoveAll(i => i.EquippedSlot is null);
        for (int i = 0; i < GameConstants.MaxInventorySlots; i++)
        {
            p.Record.Items.Add(new ItemInstance
            {
                Uid = $"fill_{i}",
                ItemId = "blade_wp_lv1",
                SlotType = ItemCategory.Weapon,
                Quantity = 1,
                Rarity = ItemRarity.Common,
            });
        }
        AddLoot(new LootRuntime { Id = "l_g2", Kind = LootKind.Gold, GoldAmount = 80, Label = "80 碎银", X = 10, Z = 11, OwnerCharId = p.CharId, ProtectedUntilMs = nowMs + 10_000, ExpiresAtMs = nowMs + 60_000 });
        AddLoot(new LootRuntime { Id = "l_full_item", Kind = LootKind.Item, ItemId = "blade_wp_lv1", Quantity = 1, Rarity = ItemRarity.Common, Label = "铁刀", X = 10, Z = 12, OwnerCharId = p.CharId, ProtectedUntilMs = nowMs + 10_000, ExpiresAtMs = nowMs + 60_000 });

        int pickedFull = CombatAndAiSystem.PickupAllNearbyLoot(p, loots, lGrid, nowMs, 8.0);
        Assert.Equal(1, pickedFull);
        Assert.Equal(200, p.Record.Row.Gold);
        Assert.False(loots.ContainsKey("l_g2"));
        Assert.True(loots.ContainsKey("l_full_item"));
    }
}
