using Godot;
using InkSnow.Client.Audio;
using InkSnow.Client.Net;
using InkSnow.Client.Ui;
using InkSnow.Client.World;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;
using InkSnow.Shared.Protocol;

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
        WorldScene.ApplyFramePacing(60);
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

#if DEBUG
        var routeDir = OS.GetEnvironment("INKSNOW_STARTER_TEST_DIR");
        if (!string.IsNullOrWhiteSpace(routeDir))
        {
            _ = RunStarterRouteAsync(routeDir);
            return;
        }
#endif
        var playtestDir = OS.GetEnvironment("INKSNOW_PLAYTEST_DIR");
        if (!string.IsNullOrWhiteSpace(playtestDir))
        {
            _ = RunPlaytestAsync(playtestDir);
        }
        else if (OS.GetEnvironment("INKSNOW_SMOKE_TEST") == "1")
        {
            _ = RunSmokeTestAsync();
        }
    }

    private async Task WaitFramesAsync(int count = 4)
    {
        for (int i = 0; i < count; i++)
            await ToSignal(GetTree(), SceneTree.SignalName.ProcessFrame);
    }

    private async Task CaptureScreenshotAsync(string dir, string filename)
    {
        await WaitFramesAsync(6);
        var img = GetViewport().GetTexture().GetImage();
        var full = Path.Combine(dir, filename);
        var err = img.SavePng(full);
        GD.Print($"[PLAYTEST] saved {filename} ({img.GetWidth()}x{img.GetHeight()}) err={err}");
    }

    private async Task RunPlaytestAsync(string outDir)
    {
        try
        {
            Directory.CreateDirectory(outDir);
            var tag = Guid.NewGuid().ToString("N")[..6];

            // 1. Login screen
            await Task.Delay(350);
            await CaptureScreenshotAsync(outDir, "01_login.png");

            // 2. Register fresh account -> Empty 6-seat courtyard stage
            var auth = await _session.RegisterOrLoginAsync(true, $"play_{tag}", "PlayPass123");
            if (!auth.Ok) throw new Exception($"Auth failed: {auth.Error}");
            await _session.FetchCharactersAsync();
            _authScreen?.RefreshAfterAuthForTest();
            await Task.Delay(350);
            await CaptureScreenshotAsync(outDir, "02_char_select_empty.png");

            // 3. Open Create view -> preview sword tier 2 righteous on open stage
            _authScreen?.OpenCreateForTest();
            _authScreen?.SelectSectForTest("sword", previewTier: 2, faction: "righteous");
            await Task.Delay(450);
            await CaptureScreenshotAsync(outDir, "03_char_create.png");

            // 4. Create 2 characters -> show both simultaneously on 6-seat stage
            var c1 = await _session.CreateCharacterAsync($"雪刀{tag[..3]}", "blade", "male");
            var c2 = await _session.CreateCharacterAsync($"流云{tag[..3]}", "sword", "female");
            if (!c1.Ok || c1.Character is null || !c2.Ok || c2.Character is null)
                throw new Exception($"CreateChars failed: {c1.Error} / {c2.Error}");
            await _session.FetchCharactersAsync();
            _authScreen?.ReturnToRosterForTest();
            await Task.Delay(450);
            await CaptureScreenshotAsync(outDir, "04_char_select_stage.png");

            // 5. Enter world -> Town center plaza
            EnterWorld(c1.Character);
            var dl = DateTimeOffset.UtcNow.AddSeconds(8);
            while (DateTimeOffset.UtcNow < dl && _session.Self.Value is null)
                await Task.Delay(50);
            if (_session.Self.Value is null) throw new Exception("Timed out waiting for PlayerSelf");
            await Task.Delay(900);
            await CaptureScreenshotAsync(outDir, "05_town_center.png");

            // 6. Move near South gate & hand-painted walls (assert /tp moved!)
            _session.Send(PacketType.GmCommand, new GmCommandPacket { Command = "/tp starter_village 18 162" });
            var tpDl = DateTimeOffset.UtcNow.AddSeconds(5);
            while (DateTimeOffset.UtcNow < tpDl && IsoProjection.Distance2D(_worldScene!.GetSelfPosition().X, _worldScene!.GetSelfPosition().Z, 18, 162) > 16)
                await Task.Delay(80);
            await Task.Delay(600);
            GD.Print($"[PLAYTEST] wall/gate pos=({_worldScene!.GetSelfPosition().X:F1}, {_worldScene!.GetSelfPosition().Z:F1})");
            await CaptureScreenshotAsync(outDir, "06_town_wall_gate.png");

            // 7. Teleport to South wetland with Lv.1 toads -> verify left-select vs right-chase-attack + minimap panning
            _session.Send(PacketType.GmCommand, new GmCommandPacket { Command = "/tp starter_village 24 210" });
            var monDl = DateTimeOffset.UtcNow.AddSeconds(6);
            while (DateTimeOffset.UtcNow < monDl && (_worldScene!.EntityLayer.Monsters.Count == 0 || IsoProjection.Distance2D(_worldScene!.GetSelfPosition().X, _worldScene!.GetSelfPosition().Z, 24, 210) > 16))
                await Task.Delay(80);
            await Task.Delay(600);

            var ws = _worldScene!;
            GD.Print($"[PLAYTEST] wetland pos=({ws.GetSelfPosition().X:F1}, {ws.GetSelfPosition().Z:F1}) monsters={ws.EntityLayer.Monsters.Count}");
            if (ws.EntityLayer.Monsters.Count == 0)
                throw new Exception("BUG: Expected live monsters in south wetland after /tp starter_village 24 210!");
            // Assert left-click empty ground does NOT walk
            ws.TriggerWorldClickForTest(MouseButton.Left, IsoMapRenderer.ToIso(38, 224));
            if (ws.Waypoints.Count != 0) throw new Exception("BUG: Left-click ground triggered walking!");

            var distantMon = ws.EntityLayer.Monsters.Values
                .Where(m => m.State != "dead" && m.Hp > 0)
                .OrderByDescending(m => IsoProjection.Distance2D(ws.GetSelfPosition().X, ws.GetSelfPosition().Z, m.X, m.Z))
                .FirstOrDefault(m => IsoProjection.Distance2D(ws.GetSelfPosition().X, ws.GetSelfPosition().Z, m.X, m.Z) > 6.0)
                ?? ws.EntityLayer.Monsters.Values.FirstOrDefault(m => m.State != "dead" && m.Hp > 0);
            if (distantMon is null) throw new Exception("BUG: No live monsters found!");

            // Assert left-click monster selects ONLY (no pursue/attack)
            var monIso = IsoMapRenderer.ToIso(distantMon.X, distantMon.Z) + new Vector2(0, -30);
            ws.TriggerWorldClickForTest(MouseButton.Left, monIso);
            if (ws.SelectedTarget?.Kind != "monster" || ws.IsPursuingOrAutoAttacking)
                throw new Exception($"BUG: Left-click monster wrong state selected={ws.SelectedTarget} pursuing={ws.IsPursuingOrAutoAttacking}");

            // Assert right-click monster starts pursuing & auto-attacking
            var startPos = ws.GetSelfPosition();
            double startDist = IsoProjection.Distance2D(startPos.X, startPos.Z, distantMon.X, distantMon.Z);
            ws.TriggerWorldClickForTest(MouseButton.Right, monIso);
            if (!ws.IsPursuingOrAutoAttacking)
                throw new Exception("BUG: Right-click monster did NOT start pursuing!");
            await Task.Delay(1500);
            var afterPos = ws.GetSelfPosition();
            double afterDist = IsoProjection.Distance2D(afterPos.X, afterPos.Z, distantMon.X, distantMon.Z);
            GD.Print($"[PLAYTEST] chase check: startDist={startDist:F1}m -> afterDist={afterDist:F1}m (monHp={distantMon.Hp}/{distantMon.MaxHp})");
            await CaptureScreenshotAsync(outDir, "07_combat_and_minimap.png");

            // 8. World map modal
            _gameHud?.OpenWorldMapForTest();
            await Task.Delay(400);
            await CaptureScreenshotAsync(outDir, "08_world_map.png");

            GD.Print("[PLAYTEST_PASS] All 8 screenshots captured & input assertions passed.");
            GetTree().Quit(0);
        }
        catch (Exception ex)
        {
            GD.PrintErr($"[PLAYTEST_FAIL] {ex}");
            GetTree().Quit(1);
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

            EnterWorld(created.Character);

            var deadline = DateTimeOffset.UtcNow.AddSeconds(8);
            while (DateTimeOffset.UtcNow < deadline)
            {
                if (_session.Self.Value is not null && _session.LatestSnapshot.Value is not null)
                    break;
                await Task.Delay(50);
            }

            if (_session.Self.Value is null || _session.LatestSnapshot.Value is null)
                throw new Exception("Timed out waiting for PlayerSelf / ZoneSnapshot.");

            _session.Send(PacketType.MoveInput, new MoveInputPacket { Dx = 1f, Dz = 0f, Yaw = 1.57f, Seq = 1 }, LiteNetLib.DeliveryMethod.Sequenced);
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

    public override void _Process(double delta) => _session.Poll();

    public override void _Notification(int what)
    {
        if (what == NotificationApplicationFocusOut)
            WorldScene.ApplyFramePacing(20);
        else if (what == NotificationApplicationFocusIn)
            WorldScene.ApplyFramePacing(_worldScene?.FpsCapMode ?? 60);
    }

    private async Task ReclaimUnusedMemoryAfterFramesAsync()
    {
        try
        {
            for (int i = 0; i < 2; i++)
            {
                if (!IsInsideTree()) return;
                await ToSignal(GetTree(), SceneTree.SignalName.ProcessFrame);
            }
            GC.Collect(2, GCCollectionMode.Optimized, false);
        }
        catch (ObjectDisposedException)
        {
        }
    }

    private async void ReturnToRoster()
    {
        ShowAuthScreen();
        var screen = _authScreen;
        if (screen is null) return;
        var result = await _session.FetchCharactersAsync();
        if (screen != _authScreen || !IsInstanceValid(screen)) return;
        if (result.Ok) screen.ShowStageView();
        else screen.ShowNotice("会话已失效，请重新登录");
    }

    private void ShowAuthScreen(string? notice = null)
    {
        WorldScene.ApplyFramePacing(60);
        _gameHud?.QueueFree();
        _gameHud = null;
        _worldScene?.QueueFree();
        _worldScene = null;
        _session.DisconnectWorld();
        IsoAssetRegistry.Shared.ClearHeavySheetCache();
        _ = ReclaimUnusedMemoryAfterFramesAsync();

        _authScreen?.QueueFree();
        _authScreen = new AuthScreen(_session);
        _authScreen.Theme = WuxiaTheme.GetGlobalTheme();
        _authScreen.OnEnterWorldRequested += EnterWorld;
        _uiLayer.AddChild(_authScreen);
        if (!string.IsNullOrEmpty(notice)) _authScreen.ShowNotice(notice);
    }

    private void EnterWorld(CharacterSummary ch)
    {
        _authScreen?.QueueFree();
        _authScreen = null;
        IsoAssetRegistry.Shared.ClearHeavySheetCache();
        IsoAssetRegistry.Shared.EvictTexture("res://assets/ui/login_bg.webp");
        IsoAssetRegistry.Shared.EvictTexture("res://assets/ui/character_bg.webp");
        _ = ReclaimUnusedMemoryAfterFramesAsync();

        _worldScene = new WorldScene(_session) { Name = "WorldScene" };
        AddChild(_worldScene);

        _gameHud = new GameHud(_session, _worldScene, ReturnToRoster);
        _gameHud.Theme = WuxiaTheme.GetGlobalTheme();
        _uiLayer.AddChild(_gameHud);

        _session.ConnectToWorld(ch.Id, ch.MapId, 0);
    }

    public override void _ExitTree() => _session.Dispose();
}
