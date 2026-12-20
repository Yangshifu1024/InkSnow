using System.Diagnostics;
using InkSnow.Server.Auth;
using InkSnow.Server.Net;
using InkSnow.Server.Persistence;
using InkSnow.Server.Services;
using InkSnow.Server.World;
using InkSnow.Shared.Protocol;
using LiteNetLib;
using NBomber.CSharp;

var botCount = 100;
var durationSec = 10;
for (int i = 0; i < args.Length - 1; i++)
{
    if (args[i] == "--bots" && int.TryParse(args[i + 1], out var b)) botCount = Math.Clamp(b, 5, 1000);
    if (args[i] == "--seconds" && int.TryParse(args[i + 1], out var s)) durationSec = Math.Clamp(s, 3, 120);
}

const string jwtSecret = "loadtest-secret-key-at-least-32-chars-long";
using var repo = new GameRepository("Sqlite", ":memory:");
var sessions = new SessionRegistry();
var parties = new PartyManager();
await using var zones = new ZoneManager(repo, sessions, parties);
using var udp = new LiteNetGameServer(repo, sessions, zones, jwtSecret);
udp.Start(0);

Console.WriteLine($"[LoadTest] Starting {botCount} real LiteNetLib+MemoryPack bots in starter_village for {durationSec}s (UDP port {udp.Port})...");

var bots = new List<(NetManager Mgr, NetPeer Peer, string Token, string CharId, int Seq)>();
for (int i = 0; i < botCount; i++)
{
    var acc = repo.CreateAccount($"bot_{i:D4}", "hash", "salt");
    var tok = JwtHelper.SignToken(new JwtClaims(acc.Id, acc.Username), jwtSecret);
    var ch = repo.CreateCharacter(acc.Id, $"压测{i:D4}", "blade", i % 2 == 0 ? "male" : "female");

    var listener = new EventBasedNetListener();
    var mgr = new NetManager(listener) { AutoRecycle = true, ChannelsCount = 2 };
    mgr.Start();
    var peer = mgr.Connect("127.0.0.1", udp.Port, LiteNetGameServer.ConnectionKey);
    bots.Add((mgr, peer, tok, ch.Id, 0));
}

// Wait & handshake
await Task.Delay(500);
for (int i = 0; i < bots.Count; i++)
{
    var b = bots[i];
    b.Mgr.PollEvents();
    if (b.Peer.ConnectionState == ConnectionState.Connected)
    {
        b.Peer.Send(PacketEnvelope.Encode(PacketType.AuthHandshake, new AuthHandshakePacket
        {
            Token = b.Token, CharacterId = b.CharId, MapId = "starter_village",
        }), 0, DeliveryMethod.ReliableOrdered);
    }
}
await Task.Delay(800);
foreach (var b in bots) b.Mgr.PollEvents();

int idxCounter = 0;
long packetsSent = 0;
var scenario = Scenario.Create("inksnow_20hz_movement_and_combat", async context =>
{
    var slot = Math.Abs(Interlocked.Increment(ref idxCounter)) % bots.Count;
    var b = bots[slot];
    b.Mgr.PollEvents();
    if (b.Peer.ConnectionState != ConnectionState.Connected)
        return Response.Fail(statusCode: "disconnected");

    var angle = (context.InvocationNumber * 0.25) + slot * 0.1;
    var moveBytes = PacketEnvelope.Encode(PacketType.MoveInput, new MoveInputPacket
    {
        Dx = (float)Math.Cos(angle),
        Dz = (float)Math.Sin(angle),
        Yaw = (float)angle,
        Seq = (int)context.InvocationNumber,
    });
    b.Peer.Send(moveBytes, 1, DeliveryMethod.Sequenced);
    Interlocked.Increment(ref packetsSent);

    if (context.InvocationNumber % 10 == 0)
    {
        b.Peer.Send(PacketEnvelope.Encode(PacketType.AttackRequest, new AttackRequestPacket
        {
            TargetType = "monster", TargetId = "", SkillId = "blade_putong_zhanji",
        }), 0, DeliveryMethod.ReliableOrdered);
        Interlocked.Increment(ref packetsSent);
    }
    await Task.Yield();
    return Response.Ok(sizeBytes: moveBytes.Length);
})
.WithoutWarmUp()
.WithLoadSimulations(Simulation.Inject(rate: botCount * 5, interval: TimeSpan.FromSeconds(1), during: TimeSpan.FromSeconds(durationSec)));

var svZoneWarm = zones.ActiveZones.FirstOrDefault(z => z.MapId == "starter_village");
svZoneWarm?.ResetMetrics();

var sw = Stopwatch.StartNew();
var stats = NBomberRunner.RegisterScenarios(scenario).Run();
sw.Stop();

var svZone = zones.ActiveZones.FirstOrDefault(z => z.MapId == "starter_village");
Console.WriteLine("========== InkSnow LoadTest Summary ==========");
Console.WriteLine($"Bots: {botCount} | Duration: {sw.Elapsed.TotalSeconds:F1}s | PacketsSent: {packetsSent} | ServerPacketsRecv: {udp.PacketsReceived}");
Console.WriteLine($"Zone Online: {svZone?.PlayerCount ?? 0} | Monsters: {svZone?.MonsterCount ?? 0}");
Console.WriteLine($"Zone 20Hz Tick Avg: {svZone?.AvgTickMs ?? 0:F3} ms | P99: {svZone?.P99TickMs ?? 0:F3} ms | Max: {svZone?.MaxTickMs ?? 0:F3} ms (Budget < 25.0 ms)");
var okCount = stats.ScenarioStats[0].Ok.Request.Count;
var failCount = stats.ScenarioStats[0].Fail.Request.Count;
Console.WriteLine($"NBomber Ok: {okCount} | Fail: {failCount} | RPS: {stats.ScenarioStats[0].Ok.Request.RPS:F1} | ClientLatencyP99: {stats.ScenarioStats[0].Ok.Latency.Percent99:F2} ms");

foreach (var b in bots) b.Mgr.Stop();
Environment.Exit(svZone is not null && svZone.P99TickMs < 25.0 ? 0 : 1);
