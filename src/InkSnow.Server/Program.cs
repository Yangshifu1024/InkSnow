using System.Diagnostics.Metrics;
using InkSnow.Server.Api;
using InkSnow.Server.Auth;
using InkSnow.Server.Net;
using InkSnow.Server.Persistence;
using InkSnow.Server.Services;
using InkSnow.Server.World;
using InkSnow.Shared.Data;
using OpenTelemetry.Metrics;
using Serilog;

var builder = WebApplication.CreateBuilder(args);

Log.Logger = new LoggerConfiguration()
    .ReadFrom.Configuration(builder.Configuration)
    .WriteTo.Console()
    .WriteTo.File("logs/inksnow-.log", rollingInterval: RollingInterval.Day, retainedFileCountLimit: 7)
    .CreateLogger();
builder.Host.UseSerilog();

var dbProvider = Environment.GetEnvironmentVariable("DATABASE_PROVIDER") ?? builder.Configuration["Database:Provider"] ?? "Sqlite";
var dbPath = Environment.GetEnvironmentVariable("DATABASE_PATH") ?? builder.Configuration["Database:Path"] ?? "data/inksnow.db";
var jwtSecret = Environment.GetEnvironmentVariable("JWT_SECRET") ?? builder.Configuration["Auth:JwtSecret"] ?? "inksnow-dev-secret-change-in-production-2026";
var udpPort = int.TryParse(Environment.GetEnvironmentVariable("UDP_PORT"), out var up) ? up : builder.Configuration.GetValue("Net:UdpPort", 7777);

var repo = new GameRepository(dbProvider, dbPath);
var sessions = new SessionRegistry();
var parties = new PartyManager();
var zones = new ZoneManager(repo, sessions, parties);
var limiter = new SlidingWindowRateLimiter();
var udpServer = new LiteNetGameServer(repo, sessions, zones, jwtSecret);
var startedAt = DateTimeOffset.UtcNow;

// OpenTelemetry Metrics + Prometheus scraping
var meter = new Meter("InkSnow.Server");
meter.CreateObservableGauge("inksnow_online_players", () => zones.OnlinePlayerCount);
meter.CreateObservableGauge("inksnow_active_zones", () => zones.ActiveZones.Count);
meter.CreateObservableGauge("inksnow_packets_received", () => udpServer.PacketsReceived);
meter.CreateObservableGauge("inksnow_tick_p99_ms", () => zones.ActiveZones.Count == 0 ? 0 : zones.ActiveZones.Max(z => z.P99TickMs));

builder.Services.AddSingleton(repo);
builder.Services.AddSingleton(sessions);
builder.Services.AddSingleton(parties);
builder.Services.AddSingleton(zones);
builder.Services.AddSingleton(udpServer);
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));
builder.Services.AddOpenTelemetry().WithMetrics(m =>
{
    m.AddMeter("InkSnow.Server");
    m.AddPrometheusExporter();
});

var app = builder.Build();
app.UseCors();
app.UseOpenTelemetryPrometheusScrapingEndpoint();

app.MapGet("/health", () =>
{
    var roomMetrics = zones.ActiveZones.Select(z => new
    {
        roomId = z.RoomKey,
        mapId = z.MapId,
        paragonTier = z.ParagonTier,
        players = z.PlayerCount,
        monsters = z.MonsterCount,
        avgTickMs = Math.Round(z.AvgTickMs, 3),
        p99TickMs = Math.Round(z.P99TickMs, 3),
    }).ToList();
    return Results.Ok(new
    {
        ok = true,
        game = GameConstants.GameTitle,
        playersOnline = zones.OnlinePlayerCount,
        roomsActive = roomMetrics.Count,
        udpPort = udpServer.Port,
        uptimeSec = (long)(DateTimeOffset.UtcNow - startedAt).TotalSeconds,
        rooms = roomMetrics,
    });
});

app.MapAuthEndpoints(repo, sessions, limiter, jwtSecret);

// Ensure GameDataCatalog warms up at boot
_ = GameDataCatalog.Shared;
udpServer.Start(udpPort);
app.Logger.LogInformation("InkSnow.Server started. HTTP={Urls} UDP={UdpPort} DB={DbProvider}:{DbPath}",
    string.Join(",", app.Urls), udpServer.Port, dbProvider, dbPath);

app.Lifetime.ApplicationStopping.Register(() =>
{
    udpServer.Dispose();
    zones.DisposeAsync().AsTask().GetAwaiter().GetResult();
    repo.Dispose();
});

app.Run();

public partial class Program { }
