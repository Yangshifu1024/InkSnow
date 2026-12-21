using Godot;
using InkSnow.Client.World;
using InkSnow.Shared.Data;

namespace InkSnow.Client.Ui;

public sealed partial class AuthScreen
{
    private readonly record struct StageSeatSpec(int Index, string Numeral, float XPct, float YPct, float Scale, int DefaultDir);

    private static readonly StageSeatSpec[] StageSeats =
    [
        new(0, "壹", 0.47f, 0.78f, 1.04f, 0),
        new(1, "贰", 0.33f, 0.80f, 0.98f, 7),
        new(2, "叁", 0.61f, 0.77f, 0.98f, 1),
        new(3, "肆", 0.39f, 0.69f, 0.87f, 7),
        new(4, "伍", 0.53f, 0.66f, 0.86f, 0),
        new(5, "陆", 0.66f, 0.68f, 0.87f, 1),
    ];

    private static readonly StageSeatSpec[] StageSeatsAsc = StageSeats.OrderBy(s => s.YPct).ThenBy(s => s.Index).ToArray();
    private static readonly StageSeatSpec[] StageSeatsDesc = StageSeats.OrderByDescending(s => s.YPct).ThenBy(s => s.Index).ToArray();
    private static readonly int[] PreviewTierLevels = [1, 10, 20, 40, 60, 100];
    private static readonly Vector2[] UnitEllipse24 = BuildUnitEllipse(24);
    private static readonly Vector2[] UnitEllipse25 = BuildUnitEllipse(25);
    private static readonly Color ColHoverGoldText = Color.FromHtml("#fff8ea");
    private static readonly Color ColHoverRingGold = Color.FromHtml("#f6dfad");

    private static Vector2[] BuildUnitEllipse(int count)
    {
        var pts = new Vector2[count];
        for (int i = 0; i < count; i++)
        {
            float a = i * Mathf.Tau / 24f;
            pts[i] = new Vector2(MathF.Cos(a), MathF.Sin(a));
        }
        return pts;
    }

    private sealed partial class PetalsOverlay : Control
    {
        private readonly (float X, float Y, float SpeedY, float DriftX, float Phase, float R, Color Col)[] _petals;
        private float _time;
        private float _redrawAccum;

        public PetalsOverlay()
        {
            MouseFilter = MouseFilterEnum.Ignore;
            var rng = new Random(2026);
            _petals = new (float, float, float, float, float, float, Color)[22];
            for (int i = 0; i < _petals.Length; i++)
            {
                _petals[i] = (
                    (float)rng.NextDouble(),
                    (float)rng.NextDouble(),
                    0.03f + (float)rng.NextDouble() * 0.035f,
                    0.015f + (float)rng.NextDouble() * 0.02f,
                    (float)(rng.NextDouble() * Math.PI * 2),
                    3.2f + (float)rng.NextDouble() * 2.8f,
                    i % 2 == 0 ? new Color(0.97f, 0.66f, 0.75f, 0.78f) : new Color(0.99f, 0.88f, 0.91f, 0.72f)
                );
            }
        }

        public override void _Process(double delta)
        {
            _time += (float)delta;
            _redrawAccum += (float)delta;
            if (_redrawAccum >= 1f / 30f)
            {
                _redrawAccum = 0f;
                QueueRedraw();
            }
        }

        public override void _Draw()
        {
            var sz = Size;
            if (sz.X < 10 || sz.Y < 10) return;
            foreach (var p in _petals)
            {
                float x = ((p.X + _time * p.DriftX + MathF.Sin(_time * 1.1f + p.Phase) * 0.02f) % 1.08f - 0.04f) * sz.X;
                float y = ((p.Y + _time * p.SpeedY) % 1.08f - 0.04f) * sz.Y;
                DrawSetTransform(new Vector2(x, y), _time * 0.8f + p.Phase, new Vector2(1.4f, 0.8f));
                DrawCircle(Vector2.Zero, p.R, p.Col);
            }
            DrawSetTransform(Vector2.Zero, 0, Vector2.One);
        }
    }

    private sealed partial class StageCanvas : Control
    {
        public AuthScreen OwnerScreen = null!;
        public bool TryOnMode;
        private bool _dragging;
        private float _dragStartX;
        private int _dragStartDir;
        private bool _dragMoved;
        private int _hoveredSeat = -1;
        private string _lastClickId = "";
        private double _lastClickTime;
        private double _time;
        private float _redrawAccum;
        private readonly Vector2[] _ellipseBuf24 = new Vector2[24];
        private readonly Vector2[] _ellipseBuf25 = new Vector2[25];

        public override void _Process(double delta)
        {
            if (!Visible) return;
            _time += delta;
            _redrawAccum += (float)delta;
            if (_redrawAccum >= 1f / 30f)
            {
                _redrawAccum = 0f;
                QueueRedraw();
            }
        }

        private (Vector2 Foot, float DrawSize) GetSeatMetric(StageSeatSpec seat, bool hasRightPanel)
        {
            float safeW = Math.Max(320f, Size.X);
            float safeH = Math.Max(240f, Size.Y);
            float xShift = hasRightPanel ? 0f : 0.03f;
            float unitSize = Math.Clamp(Math.Min(safeW * 0.165f, safeH * 0.29f), 152f, 220f);
            return (new Vector2(safeW * (seat.XPct + xShift), safeH * seat.YPct), unitSize * seat.Scale);
        }

        private int PickSeat(Vector2 pos)
        {
            if (TryOnMode) return -1;
            var chars = OwnerScreen._session.Characters;
            bool hasRight = chars.Count > 0;
            foreach (var seat in StageSeatsDesc)
            {
                var (foot, drawSize) = GetSeatMetric(seat, hasRight);
                bool occupied = seat.Index < chars.Count;
                if (occupied)
                {
                    float hw = drawSize * 0.28f;
                    if (pos.X >= foot.X - hw && pos.X <= foot.X + hw && pos.Y >= foot.Y - drawSize * 0.66f && pos.Y <= foot.Y + drawSize * 0.1f)
                        return seat.Index;
                }
                else
                {
                    float rx = drawSize * 0.28f, ry = rx * 0.56f;
                    float dx = pos.X - foot.X, dy = pos.Y - foot.Y;
                    if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1f ||
                        (Math.Abs(dx) <= Math.Max(rx * 1.1f, 56f) && pos.Y >= foot.Y - drawSize * 0.34f && pos.Y <= foot.Y + ry))
                        return seat.Index;
                }
            }
            return -1;
        }

        public override void _GuiInput(InputEvent @event)
        {
            if (@event is InputEventMouseButton mb)
            {
                if (mb.ButtonIndex == MouseButton.Left && mb.Pressed)
                {
                    if (TryOnMode)
                    {
                        _dragging = true; _dragStartX = mb.Position.X; _dragStartDir = OwnerScreen._previewDir; _dragMoved = false;
                        AcceptEvent();
                        return;
                    }
                    int hit = PickSeat(mb.Position);
                    if (hit >= 0)
                    {
                        _dragging = true; _dragStartX = mb.Position.X; _dragStartDir = OwnerScreen._previewDir; _dragMoved = false;
                        _hoveredSeat = hit;
                        AcceptEvent();
                    }
                }
                else if (mb.ButtonIndex == MouseButton.Left && !mb.Pressed && _dragging)
                {
                    _dragging = false;
                    if (!_dragMoved && !TryOnMode)
                    {
                        int hit = PickSeat(mb.Position);
                        var chars = OwnerScreen._session.Characters;
                        if (hit >= 0 && hit < chars.Count)
                        {
                            var ch = chars[hit];
                            if (ch.Id != OwnerScreen._selectedCharId)
                            {
                                OwnerScreen.SelectCharacterOnStage(ch.Id, true);
                                _lastClickId = ch.Id; _lastClickTime = _time;
                            }
                            else if (_lastClickId == ch.Id && _time - _lastClickTime <= 0.36)
                            {
                                OwnerScreen.EnterSelectedCharacter();
                            }
                            else
                            {
                                _lastClickId = ch.Id; _lastClickTime = _time;
                            }
                        }
                        else if (hit >= chars.Count && chars.Count < GameConstants.MaxCharactersPerAccount)
                        {
                            OwnerScreen.EnterCreateMode();
                        }
                    }
                    AcceptEvent();
                }
            }
            else if (@event is InputEventMouseMotion mm)
            {
                if (_dragging)
                {
                    float dx = mm.Position.X - _dragStartX;
                    if (Math.Abs(dx) >= 10f)
                    {
                        _dragMoved = true;
                        int step = (int)Math.Round(dx / 28f);
                        OwnerScreen._previewDir = (((_dragStartDir + step) % 8) + 8) % 8;
                        OwnerScreen.UpdateDirLabel();
                        QueueRedraw();
                    }
                }
                else if (!TryOnMode)
                {
                    int nextHover = PickSeat(mm.Position);
                    if (nextHover != _hoveredSeat)
                    {
                        _hoveredSeat = nextHover;
                        MouseDefaultCursorShape = _hoveredSeat >= 0 ? CursorShape.PointingHand : CursorShape.Arrow;
                        QueueRedraw();
                    }
                }
            }
        }

        public override void _Draw()
        {
            if (TryOnMode)
            {
                DrawSingleTryOn();
                return;
            }
            DrawSixSeatCourtyard();
        }

        private void DrawSingleTryOn()
        {
            var foot = new Vector2(Size.X * 0.5f, Size.Y * 0.80f);
            float drawSize = Math.Clamp(Math.Min(Size.X * 0.42f, Size.Y * 0.62f), 200f, 310f);
            int tier = OwnerScreen._previewTier;
            string faction = tier == 0 ? "none" : OwnerScreen._previewFaction;
            int tierLv = PreviewTierLevels[Math.Clamp(tier, 0, 5)];
            string candWp = $"{OwnerScreen._selectedSect}_wp_lv{tierLv}";
            string? weaponId = tier >= 1 && GameDataCatalog.Shared.Items.ContainsKey(candWp)
                ? candWp
                : GameDataCatalog.Shared.Sects.GetValueOrDefault(OwnerScreen._selectedSect)?.StarterWeaponId;
            string? cloakId = tier == 0 ? null : tier >= 5 ? ItemIds.CloakLv80 : tier >= 3 ? ItemIds.CloakLv40 : ItemIds.CloakLv10;

            DrawEllipse(foot + new Vector2(0, 4), drawSize * 0.24f, drawSize * 0.085f, new Color(0.08f, 0.1f, 0.1f, 0.34f));
            DrawArcEllipse(foot, drawSize * 0.27f, drawSize * 0.095f, new Color(WuxiaTheme.GoldSoft, 0.65f), 2.2f);
            DrawLayeredCharacter(foot, drawSize, OwnerScreen._selectedSect, OwnerScreen._selectedGender, tier, faction, weaponId, cloakId, "default", false, OwnerScreen._previewDir, OwnerScreen._previewAnim, _time);
        }

        private void DrawSixSeatCourtyard()
        {
            var chars = OwnerScreen._session.Characters;
            bool hasRight = chars.Count > 0;
            var font = WuxiaTheme.CreateChineseFont(true);
            bool slashActive = _time < OwnerScreen._slashShowcaseUntil;

            foreach (var seat in StageSeatsAsc)
            {
                var (foot, drawSize) = GetSeatMetric(seat, hasRight);
                bool hovered = _hoveredSeat == seat.Index;
                if (seat.Index >= chars.Count)
                {
                    DrawEmptySeatMedallion(foot, drawSize, seat.Index, hovered, seat.Numeral, font);
                    continue;
                }

                var ch = chars[seat.Index];
                bool selected = ch.Id == OwnerScreen._selectedCharId;
                float sizeMul = selected ? 1.07f : 1.0f;
                float ds = drawSize * sizeMul;

                DrawEllipse(foot + new Vector2(0, 4), ds * 0.20f, ds * 0.07f, new Color(0.08f, 0.1f, 0.1f, 0.32f));
                if (selected)
                {
                    DrawEllipse(foot + new Vector2(0, 2), ds * 0.26f, ds * 0.09f, new Color(WuxiaTheme.GoldSoft, 0.20f));
                    DrawArcEllipse(foot + new Vector2(0, 2), ds * 0.26f, ds * 0.09f, new Color(WuxiaTheme.GoldSoft, 0.85f), 2.2f);
                }
                else if (hovered)
                {
                    DrawArcEllipse(foot + new Vector2(0, 2), ds * 0.23f, ds * 0.08f, new Color(WuxiaTheme.GoldSoft, 0.50f), 1.5f);
                }

                string anim = selected ? (slashActive ? "slash" : OwnerScreen._previewAnim) : "idle";
                int dir = selected ? OwnerScreen._previewDir : seat.DefaultDir;
                string? clk = !string.IsNullOrEmpty(ch.CloakId) ? ch.CloakId : (ch.JobTier >= 1 ? ItemIds.CloakLv10 : null);
                DrawLayeredCharacter(foot, ds, ch.Sect, ch.Gender, ch.JobTier, ch.Faction, ch.WeaponItemId, clk, ch.CloakDye, ch.HideCloak, dir, anim, selected ? _time : _time + seat.Index * 0.73);

                // Floating lacquer pill nameplate above head
                float plateY = Math.Max(82f, foot.Y - ds * 0.68f);
                string tag = $"Lv.{ch.Level}  {ch.Name}";
                var textSz = font.GetStringSize(tag, HorizontalAlignment.Left, -1, 13);
                var pillRect = new Rect2(foot.X - textSz.X * 0.5f - 14f, plateY - 26f, textSz.X + 28f, 26f);
                DrawStyleBox(pillRect, selected ? new Color(0.11f, 0.16f, 0.19f, 0.94f) : new Color(0.08f, 0.11f, 0.13f, 0.82f), selected ? WuxiaTheme.GoldSoft : new Color(WuxiaTheme.Gold, hovered ? 0.7f : 0.35f), selected ? 2f : 1f);
                DrawString(font, new Vector2(pillRect.Position.X + 14f, pillRect.Position.Y + 18f), tag, HorizontalAlignment.Left, -1, 13, selected ? ColHoverGoldText : WuxiaTheme.TextLight);
            }
        }

        private void DrawEmptySeatMedallion(Vector2 foot, float drawSize, int seatIdx, bool hovered, string numeral, Font font)
        {
            float rx = drawSize * 0.24f, ry = rx * 0.44f;
            float pulse = 0.55f + MathF.Sin((float)_time * 2.2f + seatIdx * 0.9f) * 0.18f;
            DrawEllipse(foot, rx, ry, hovered ? new Color(0.95f, 0.81f, 0.51f, 0.24f) : new Color(0.09f, 0.12f, 0.13f, 0.22f));
            var ringCol = hovered ? ColHoverRingGold : new Color(0.91f, 0.77f, 0.48f, 0.42f * pulse + 0.20f);
            for (int i = 0; i < 24; i += 2)
            {
                float a0 = i * Mathf.Tau / 24f;
                float a1 = (i + 1.1f) * Mathf.Tau / 24f;
                DrawLine(foot + new Vector2(MathF.Cos(a0) * rx, MathF.Sin(a0) * ry), foot + new Vector2(MathF.Cos(a1) * rx, MathF.Sin(a1) * ry), ringCol, hovered ? 2.2f : 1.5f, true);
            }
            DrawArcEllipse(foot, rx * 0.68f, ry * 0.68f, new Color(0.85f, 0.70f, 0.42f, hovered ? 0.65f : 0.30f), 1.1f);
            DrawLine(foot + new Vector2(-rx * 0.22f, 0), foot + new Vector2(rx * 0.22f, 0), ringCol, hovered ? 2.2f : 1.6f, true);
            DrawLine(foot + new Vector2(0, -ry * 0.32f), foot + new Vector2(0, ry * 0.32f), ringCol, hovered ? 2.2f : 1.6f, true);

            string lbl = $"＋ 虚位 · {numeral}";
            var tsz = font.GetStringSize(lbl, HorizontalAlignment.Left, -1, 12);
            var pill = new Rect2(foot.X - tsz.X * 0.5f - 12f, foot.Y - drawSize * 0.16f - 24f, tsz.X + 24f, 24f);
            DrawStyleBox(pill, hovered ? new Color(0.11f, 0.16f, 0.19f, 0.92f) : new Color(0.08f, 0.11f, 0.13f, 0.78f), hovered ? WuxiaTheme.GoldSoft : new Color(WuxiaTheme.Gold, 0.45f), hovered ? 1.8f : 1f);
            DrawString(font, new Vector2(pill.Position.X + 12f, pill.Position.Y + 17f), lbl, HorizontalAlignment.Left, -1, 12, hovered ? ColHoverGoldText : WuxiaTheme.GoldSoft);
        }

        private void DrawLayeredCharacter(Vector2 foot, float drawSize, string sect, string gender, int tier, string faction, string? weaponId, string? cloakId, string cloakDye, bool hideCloak, int dir, string anim, double tSec)
        {
            var bodySheet = IsoAssetRegistry.Shared.GetCharacterSheet(sect, gender, tier, faction);
            if (bodySheet is null) return;
            float fps = bodySheet.States.TryGetValue(anim, out var spec) ? spec.Fps : 5f;
            double animTime = tSec * fps;
            bool cloakInFront = dir is 3 or 4 or 5;

            void DrawSheet(LoadedSpriteSheet sheet, Color modulate)
            {
                var tex = sheet.GetStateFrame(dir, anim, animTime);
                if (tex is null) return;
                float s = drawSize / Math.Max(1f, sheet.FrameHeight);
                float w = sheet.FrameWidth * s;
                float h = sheet.FrameHeight * s;
                var rect = new Rect2(foot.X - sheet.AnchorX * w, foot.Y - sheet.AnchorY * h, w, h);
                DrawTextureRect(tex, rect, false, modulate);
            }

            LoadedSpriteSheet? clkSheet = !string.IsNullOrEmpty(cloakId) && !hideCloak
                ? IsoAssetRegistry.Shared.GetCloakSheet(cloakId, faction)
                : null;
            Color clkMod = Colors.White;
            if (clkSheet is not null && cloakDye != "default" && GameDataCatalog.Shared.CloakDyes.TryGetValue(cloakDye, out var cd))
                clkMod = Colors.White.Lerp(Color.FromHtml(cd.Hex), 0.55f);

            if (!cloakInFront && clkSheet is not null) DrawSheet(clkSheet, clkMod);
            DrawSheet(bodySheet, Colors.White);
            if (bodySheet.SplitWeapon)
            {
                var wpSheet = IsoAssetRegistry.Shared.GetWeaponSheet(weaponId, sect, faction);
                if (wpSheet is not null) DrawSheet(wpSheet, Colors.White);
            }
            if (cloakInFront && clkSheet is not null) DrawSheet(clkSheet, clkMod);
        }

        private void DrawEllipse(Vector2 ctr, float rx, float ry, Color col)
        {
            for (int i = 0; i < 24; i++)
                _ellipseBuf24[i] = new Vector2(ctr.X + UnitEllipse24[i].X * rx, ctr.Y + UnitEllipse24[i].Y * ry);
            DrawColoredPolygon(_ellipseBuf24, col);
        }

        private void DrawArcEllipse(Vector2 ctr, float rx, float ry, Color col, float w)
        {
            for (int i = 0; i < 25; i++)
                _ellipseBuf25[i] = new Vector2(ctr.X + UnitEllipse25[i].X * rx, ctr.Y + UnitEllipse25[i].Y * ry);
            DrawPolyline(_ellipseBuf25, col, w, true);
        }

        private void DrawStyleBox(Rect2 rect, Color bg, Color border, float borderW)
        {
            DrawRect(rect, bg, true);
            DrawRect(rect, border, false, borderW);
        }
    }
}
