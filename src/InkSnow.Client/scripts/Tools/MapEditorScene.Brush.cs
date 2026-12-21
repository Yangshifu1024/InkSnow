using Godot;
using InkSnow.Shared.MapPaint;
using InkSnow.Shared.Math;

namespace InkSnow.Client.Tools;

public sealed partial class MapEditorScene
{
    private readonly List<Button> _paletteButtons = [];

    private VBoxContainer BuildTerrainPanel()
    {
        var box = new VBoxContainer { SizeFlagsVertical = Control.SizeFlags.ExpandFill, Visible = false };
        box.AddThemeConstantOverride("separation", 6);

        var grid = new GridContainer { Columns = 4 };
        grid.AddThemeConstantOverride("h_separation", 4);
        grid.AddThemeConstantOverride("v_separation", 4);
        _paletteButtons.Clear();

        foreach (var entry in _palette)
        {
            var c = Color.FromHtml(entry.Hex);
            var btn = new Button
            {
                CustomMinimumSize = new Vector2(56, 28),
                TooltipText = $"{entry.Id}: {entry.Name} ({entry.Hex})",
                Text = entry.Name.Length > 5 ? entry.Name[..5] : entry.Name,
                ToggleMode = true,
            };
            var normalSb = new StyleBoxFlat
            {
                BgColor = c,
                BorderColor = new Color(0.15f, 0.15f, 0.15f),
                BorderWidthBottom = 1,
                BorderWidthTop = 1,
                BorderWidthLeft = 1,
                BorderWidthRight = 1,
                CornerRadiusBottomLeft = 3,
                CornerRadiusBottomRight = 3,
                CornerRadiusTopLeft = 3,
                CornerRadiusTopRight = 3,
            };
            var pressedSb = (StyleBoxFlat)normalSb.Duplicate();
            pressedSb.BorderColor = Colors.White;
            pressedSb.BorderWidthBottom = 3;
            pressedSb.BorderWidthTop = 3;
            pressedSb.BorderWidthLeft = 3;
            pressedSb.BorderWidthRight = 3;

            btn.AddThemeStyleboxOverride("normal", normalSb);
            btn.AddThemeStyleboxOverride("hover", normalSb);
            btn.AddThemeStyleboxOverride("pressed", pressedSb);
            btn.AddThemeFontSizeOverride("font_size", 10);
            float lum = c.R * 0.299f + c.G * 0.587f + c.B * 0.114f;
            btn.AddThemeColorOverride("font_color", lum > 0.55f ? Colors.Black : Colors.White);

            byte id = entry.Id;
            btn.Pressed += () => SelectTerrainId(id);
            grid.AddChild(btn);
            _paletteButtons.Add(btn);
        }
        box.AddChild(grid);

        _brushRadiusLabel = new Label { Text = $"画笔半径: {_brushRadius} 格 ([ / ])" };
        _brushRadiusLabel.AddThemeFontSizeOverride("font_size", 12);
        box.AddChild(_brushRadiusLabel);

        _brushRadiusSlider = new HSlider { MinValue = 1, MaxValue = 15, Step = 1, Value = _brushRadius };
        _brushRadiusSlider.ValueChanged += v => SetBrushRadius((int)v);
        box.AddChild(_brushRadiusSlider);

        var tip = new Label
        {
            Text = "左键拖动刷地形 | 右键吸管取色\n松手自动烘焙，Ctrl+S 写回 layout.png",
            AutowrapMode = TextServer.AutowrapMode.WordSmart,
        };
        tip.AddThemeFontSizeOverride("font_size", 11);
        tip.AddThemeColorOverride("font_color", new Color(0.75f, 0.78f, 0.80f));
        box.AddChild(tip);

        SelectTerrainId(0);
        return box;
    }

    private void SelectTerrainId(byte id)
    {
        _selectedTerrainId = id;
        for (int i = 0; i < _paletteButtons.Count && i < _palette.Count; i++)
            _paletteButtons[i].ButtonPressed = _palette[i].Id == id;
        UpdateStatusLabel();
    }

    private void SetBrushRadius(int radius)
    {
        _brushRadius = System.Math.Clamp(radius, 1, 15);
        if (_brushRadiusSlider is not null) _brushRadiusSlider.SetValueNoSignal(_brushRadius);
        if (_brushRadiusLabel is not null) _brushRadiusLabel.Text = $"画笔半径: {_brushRadius} 格 ([ / ])";
        UpdateStatusLabel();
    }

    private void InitBrushPreviewTexture()
    {
        if (_layoutW <= 0 || _layoutH <= 0 || _layoutRgba.Length != _layoutW * _layoutH * 4) return;
        _brushPreviewImg = Image.CreateFromData(_layoutW, _layoutH, false, Image.Format.Rgba8, (byte[])_layoutRgba.Clone());
        _brushPreviewTex = ImageTexture.CreateFromImage(_brushPreviewImg);
        _brushPreviewMat.SetShaderParameter("mask_tex", _brushPreviewTex);
    }

    private void SyncBrushPreviewFromLayout()
    {
        if (_layoutW <= 0 || _layoutH <= 0 || _layoutRgba.Length != _layoutW * _layoutH * 4) return;
        if (_brushPreviewImg is null || _brushPreviewImg.GetWidth() != _layoutW || _brushPreviewImg.GetHeight() != _layoutH)
        {
            InitBrushPreviewTexture();
            return;
        }
        _brushPreviewImg.SetData(_layoutW, _layoutH, false, Image.Format.Rgba8, _layoutRgba);
        _brushPreviewTex?.Update(_brushPreviewImg);
    }

    private void HandleTerrainMouseButton(InputEventMouseButton mb)
    {
        if (mb.ButtonIndex == MouseButton.Left)
        {
            if (mb.Pressed)
            {
                _pendingStrokeBefore = CaptureSnapshot();
                _paintingStroke = true;
                PaintAtIsoPos(GetGlobalMousePosition());
            }
            else
            {
                if (_paintingStroke && _pendingStrokeBefore is not null)
                {
                    PushUndo(_pendingStrokeBefore);
                    _pendingStrokeBefore = null;
                    _layoutDirty = true;
                    ScheduleRebake();
                }
                _paintingStroke = false;
            }
        }
        else if (mb.Pressed && mb.ButtonIndex == MouseButton.Right)
        {
            PickTerrainAtIsoPos(GetGlobalMousePosition());
        }
    }

    private void PaintAtIsoPos(Vector2 isoPos)
    {
        if (_layoutRgba.Length != _layoutW * _layoutH * 4) return;
        var w = IsoProjection.IsoScreenToWorld(isoPos.X, isoPos.Y);
        double ext = _lastBake?.MapData.HalfExtent ?? 320.0;
        double cellSize = _lastBake?.MapData.CellSize ?? 2.0;
        int cx = (int)System.Math.Floor((w.X + ext) / cellSize);
        int cz = (int)System.Math.Floor((w.Z + ext) / cellSize);
        var (r, g, b) = PaintTerrain.GetColorForId(_selectedTerrainId, _palette);
        var gdColor = new Color(r / 255f, g / 255f, b / 255f, 1f);

        int rad = _brushRadius;
        int radSq = rad * rad;
        bool anyChanged = false;
        for (int dz = -rad; dz <= rad; dz++)
        {
            int nz = cz + dz;
            if (nz < 0 || nz >= _layoutH) continue;
            for (int dx = -rad; dx <= rad; dx++)
            {
                if (dx * dx + dz * dz > radSq) continue;
                int nx = cx + dx;
                if (nx < 0 || nx >= _layoutW) continue;
                int o = (nz * _layoutW + nx) * 4;
                if (_layoutRgba[o] == r && _layoutRgba[o + 1] == g && _layoutRgba[o + 2] == b && _layoutRgba[o + 3] == 255)
                    continue;
                _layoutRgba[o] = r;
                _layoutRgba[o + 1] = g;
                _layoutRgba[o + 2] = b;
                _layoutRgba[o + 3] = 255;
                _brushPreviewImg?.SetPixel(nx, nz, gdColor);
                anyChanged = true;
            }
        }
        if (anyChanged)
        {
            _brushPreviewTex?.Update(_brushPreviewImg);
            _layoutDirty = true;
            _dirty = true;
        }
    }

    private void PickTerrainAtIsoPos(Vector2 isoPos)
    {
        if (_layoutRgba.Length != _layoutW * _layoutH * 4) return;
        var w = IsoProjection.IsoScreenToWorld(isoPos.X, isoPos.Y);
        double ext = _lastBake?.MapData.HalfExtent ?? 320.0;
        double cellSize = _lastBake?.MapData.CellSize ?? 2.0;
        int gx = System.Math.Clamp((int)System.Math.Floor((w.X + ext) / cellSize), 0, _layoutW - 1);
        int gz = System.Math.Clamp((int)System.Math.Floor((w.Z + ext) / cellSize), 0, _layoutH - 1);
        int o = (gz * _layoutW + gx) * 4;
        byte pr = _layoutRgba[o], pg = _layoutRgba[o + 1], pb = _layoutRgba[o + 2];
        byte bestId = 0;
        int bestDist = int.MaxValue;
        foreach (var e in _palette)
        {
            var (er, eg, eb) = e.ToRgb();
            int d = (pr - er) * (pr - er) + (pg - eg) * (pg - eg) + (pb - eb) * (pb - eb);
            if (d < bestDist) { bestDist = d; bestId = e.Id; }
        }
        SelectTerrainId(bestId);
        _statusOverride = $"吸管取色: {_palette.FirstOrDefault(e => e.Id == bestId)?.Name ?? bestId.ToString()}";
        UpdateStatusLabel();
    }
}
