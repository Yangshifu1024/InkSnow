using Godot;
using InkSnow.Client.Audio;
using InkSnow.Client.Net;
using InkSnow.Client.Ui;
using InkSnow.Client.World;
using InkSnow.Shared.Domain;

namespace InkSnow.Client;

public sealed partial class MainNode : Node
{
    private GameClientSession _session = null!;
    private CanvasLayer _uiLayer = null!;
    private AuthScreen? _authScreen;
    private WorldScene? _worldScene;
    private GameHud? _gameHud;

    public override void _Ready()
    {
        // Global Xuan-paper Chinese theme & custom wuxia cursors
        var treeRoot = GetTree().Root;
        treeRoot.Theme = WuxiaTheme.BuildGlobalTheme();
        WuxiaTheme.InstallCustomCursors();

        var audio = new AudioManager { Name = "AudioManager" };
        AddChild(audio);

        _session = new GameClientSession();
        _session.OnKicked += reason => ShowAuthScreen(reason);

        _uiLayer = new CanvasLayer { Name = "UiLayer", Layer = 10 };
        AddChild(_uiLayer);

        ShowAuthScreen();
        GD.Print("[InkSnow] Godot 4.8 .NET client initialized (full UI + 2.5D world + LiteNetLib ready).");

        if (OS.GetEnvironment("INKSNOW_SMOKE_TEST") == "1")
        {
            _ = RunSmokeTestAsync();
        }
    }

    private async Task RunSmokeTestAsync()
    {
        try
        {
            var tag = Guid.NewGuid().ToString("N")[..6];
            var auth = await _session.RegisterOrLoginAsync(true, $"smoke_{tag}", "SmokePass123");
            if (!auth.Ok) throw new Exception($"Auth failed: {auth.Error}");
            var created = await _session.CreateCharacterAsync($"烟测{tag[..4]}", "blade", "male");
            if (!created.Ok || created.Character is null) throw new Exception($"CreateChar failed: {created.Error}");

            var enteredTcs = new TaskCompletionSource<bool>();
            _session.OnHandshakeOk += _ => enteredTcs.TrySetResult(true);
            EnterWorld(created.Character);

            var deadline = DateTimeOffset.UtcNow.AddSeconds(8);
            while (DateTimeOffset.UtcNow < deadline)
            {
                if (_session.Self.Value is not null && _session.LatestSnapshot.Value is { Monsters.Count: > 0 })
                    break;
                await Task.Delay(50);
            }

            if (_session.Self.Value is null || _session.LatestSnapshot.Value is null)
                throw new Exception("Timed out waiting for PlayerSelf / ZoneSnapshot.");

            // Test sending move + attack packets through LiteNetLib
            _session.Send(InkSnow.Shared.Protocol.PacketType.MoveInput, new InkSnow.Shared.Protocol.MoveInputPacket { Dx = 1f, Dz = 0f, Yaw = 1.57f, Seq = 1 }, LiteNetLib.DeliveryMethod.Sequenced);
            _worldScene?.CastSkill("blade_putong_zhanji");
            await Task.Delay(300);

            GD.Print($"[SMOKE_PASS] map={_session.CurrentMapId} players={_session.LatestSnapshot.Value.Players.Count} monsters={_session.LatestSnapshot.Value.Monsters.Count} hp={_session.Self.Value.Hp}/{_session.Self.Value.MaxHp}");
            GetTree().Quit(0);
        }
        catch (Exception ex)
        {
            GD.PrintErr($"[SMOKE_FAIL] {ex}");
            GetTree().Quit(1);
        }
    }

    public override void _Process(double delta)
    {
        _session.Poll();
    }

    private void ShowAuthScreen(string? notice = null)
    {
        _gameHud?.QueueFree();
        _gameHud = null;
        _worldScene?.QueueFree();
        _worldScene = null;
        _session.DisconnectWorld();

        _authScreen?.QueueFree();
        _authScreen = new AuthScreen(_session);
        _authScreen.OnEnterWorldRequested += EnterWorld;
        _uiLayer.AddChild(_authScreen);
        if (!string.IsNullOrEmpty(notice)) _authScreen.ShowNotice(notice);
    }

    private void EnterWorld(CharacterSummary ch)
    {
        _authScreen?.QueueFree();
        _authScreen = null;

        _worldScene = new WorldScene(_session) { Name = "WorldScene" };
        AddChild(_worldScene);

        _gameHud = new GameHud(_session, _worldScene, () => ShowAuthScreen());
        _uiLayer.AddChild(_gameHud);

        _session.ConnectToWorld(ch.Id, ch.MapId, 0);
    }

    public override void _ExitTree()
    {
        _session.Dispose();
    }
}
