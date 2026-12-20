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
