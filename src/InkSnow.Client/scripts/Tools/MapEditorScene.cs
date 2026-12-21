using System.Globalization;
using Godot;
using InkSnow.Client.World;

namespace InkSnow.Client.Tools;

/// <summary>
/// Phase 1 map viewer and automated snapshot capture scene.
/// Usage: godot-mono --path src/InkSnow.Client res://scenes/tools/MapEditor.tscn -- --map starter_village --at 0,0 --zoom 0.35 --snapshot /abs/out.png
/// </summary>
public sealed partial class MapEditorScene : Node2D
{
    private IsoMapRenderer _renderer = null!;
    private Camera2D _camera = null!;
    private bool _dragging;
    private Vector2 _lastMousePos;
    private string? _snapshotPath;
    private int _framesWaited;
    private float _zoom = 0.35f;

    public override void _Ready()
    {
        var userArgs = OS.GetCmdlineUserArgs();
        string mapId = GetArg(userArgs, "--map") ?? "starter_village";
        string? atArg = GetArg(userArgs, "--at");
        string? zoomArg = GetArg(userArgs, "--zoom");
        _snapshotPath = GetArg(userArgs, "--snapshot");

        if (!string.IsNullOrEmpty(zoomArg) && float.TryParse(zoomArg, NumberStyles.Float, CultureInfo.InvariantCulture, out var z))
            _zoom = Math.Clamp(z, 0.03f, 3.0f);

        _renderer = new IsoMapRenderer { Name = "IsoMapRenderer" };
        AddChild(_renderer);
        _renderer.LoadMap(mapId);

        Vector2 startPos = Vector2.Zero;
        if (!string.IsNullOrEmpty(atArg))
        {
            var parts = atArg.Split(',');
            if (parts.Length == 2 &&
                double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out var wx) &&
                double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out var wz))
            {
                startPos = IsoMapRenderer.ToIso(wx, wz);
            }
        }

        _camera = new Camera2D
        {
            Name = "EditorCamera",
            Position = startPos,
            Zoom = new Vector2(_zoom, _zoom),
            Enabled = true,
        };
        AddChild(_camera);
    }

    public override void _Process(double delta)
    {
        if (!string.IsNullOrEmpty(_snapshotPath))
        {
            _framesWaited++;
            if (_framesWaited >= 5)
            {
                var img = GetViewport().GetTexture().GetImage();
                var dir = Path.GetDirectoryName(_snapshotPath);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                var err = img.SavePng(_snapshotPath);
                GD.Print($"[MapEditorScene] Snapshot saved to {_snapshotPath} (err={err}, size={img.GetWidth()}x{img.GetHeight()})");
                GetTree().Quit(err == Error.Ok ? 0 : 1);
            }
            return;
        }

        float dt = (float)delta;
        float speed = 900f / Math.Max(0.1f, _camera.Zoom.X);
        var move = Vector2.Zero;
        if (Input.IsKeyPressed(Key.W) || Input.IsKeyPressed(Key.Up)) move.Y -= 1f;
        if (Input.IsKeyPressed(Key.S) || Input.IsKeyPressed(Key.Down)) move.Y += 1f;
        if (Input.IsKeyPressed(Key.A) || Input.IsKeyPressed(Key.Left)) move.X -= 1f;
        if (Input.IsKeyPressed(Key.D) || Input.IsKeyPressed(Key.Right)) move.X += 1f;
        if (move != Vector2.Zero)
            _camera.Position += move.Normalized() * speed * dt;
    }

    public override void _UnhandledInput(InputEvent @event)
    {
        if (@event is InputEventMouseButton mb)
        {
            if (mb.ButtonIndex == MouseButton.Middle)
            {
                _dragging = mb.Pressed;
                _lastMousePos = mb.Position;
            }
            else if (mb.Pressed && mb.ButtonIndex == MouseButton.WheelUp)
            {
                _zoom = Math.Clamp(_zoom * 1.15f, 0.03f, 3.0f);
                _camera.Zoom = new Vector2(_zoom, _zoom);
            }
            else if (mb.Pressed && mb.ButtonIndex == MouseButton.WheelDown)
            {
                _zoom = Math.Clamp(_zoom / 1.15f, 0.03f, 3.0f);
                _camera.Zoom = new Vector2(_zoom, _zoom);
            }
        }
        else if (@event is InputEventMouseMotion mm && _dragging)
        {
            var delta = mm.Position - _lastMousePos;
            _lastMousePos = mm.Position;
            _camera.Position -= delta / Math.Max(0.05f, _camera.Zoom.X);
        }
    }

    private static string? GetArg(string[] args, string flag)
    {
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (args[i] == flag) return args[i + 1];
        }
        return null;
    }
}
