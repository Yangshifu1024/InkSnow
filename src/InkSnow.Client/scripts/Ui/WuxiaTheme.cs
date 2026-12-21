using Godot;

namespace InkSnow.Client.Ui;

/// <summary>
/// 方案 B：明亮暖宣纸 + 青绿竹木 + 朱砂印章 + 松烟漆器视觉主题与自定义武侠指针工厂（1:1 复刻 Web styles.css Token）。
/// </summary>
public static class WuxiaTheme
{
    public static readonly Color BgDark = Color.FromHtml("#141a1d");
    public static readonly Color PaperBg = Color.FromHtml("#f6eedc");
    public static readonly Color PaperMid = Color.FromHtml("#efe3c8");
    public static readonly Color PaperDeep = Color.FromHtml("#e2d1ae");
    public static readonly Color PaperCardAlpha = new(0.988f, 0.973f, 0.937f, 0.94f);
    public static readonly Color Bamboo = Color.FromHtml("#6b5234");
    public static readonly Color BambooDark = Color.FromHtml("#4c371f");
    public static readonly Color Celadon = Color.FromHtml("#3f7c66");
    public static readonly Color CeladonSoft = Color.FromHtml("#6fa992");
    public static readonly Color CeladonDeep = Color.FromHtml("#295947");
    public static readonly Color Gold = Color.FromHtml("#d9a74a");
    public static readonly Color GoldSoft = Color.FromHtml("#f2cf82");
    public static readonly Color Brass = Color.FromHtml("#b8842d");
    public static readonly Color Vermilion = Color.FromHtml("#c84333");
    public static readonly Color VermilionBright = Color.FromHtml("#e05a47");
    public static readonly Color Azure = Color.FromHtml("#3a8fb0");
    public static readonly Color Jade = Color.FromHtml("#3f9275");
    public static readonly Color Ink = Color.FromHtml("#271f17");
    public static readonly Color InkMuted = Color.FromHtml("#665846");
    public static readonly Color TextLight = Color.FromHtml("#f4ede0");
    public static readonly Color TextMuted = Color.FromHtml("#b6aa96");
    public static readonly Color Lacquer = new(0.075f, 0.098f, 0.114f, 0.90f);
    public static readonly Color LacquerStrong = new(0.063f, 0.086f, 0.102f, 0.95f);

    public static Color RarityColor(string rarity) => rarity switch
    {
        "uncommon" => Color.FromHtml("#2e8b57"),
        "rare" => Color.FromHtml("#2b7bb9"),
        "epic" => Color.FromHtml("#b87b14"),
        "legendary" => Color.FromHtml("#d94e28"),
        _ => Color.FromHtml("#6e655a"),
    };

    public static Color RarityLightColor(string rarity) => rarity switch
    {
        "uncommon" => Color.FromHtml("#69f0ae"),
        "rare" => Color.FromHtml("#4fc3f7"),
        "epic" => Color.FromHtml("#ffd54f"),
        "legendary" => Color.FromHtml("#ff6e40"),
        _ => Color.FromHtml("#e0e0e0"),
    };

    private static Font? _cachedRegularFont;
    private static Font? _cachedBoldFont;

    public static Font CreateChineseFont(bool bold = false)
    {
        if (bold && _cachedBoldFont is not null) return _cachedBoldFont;
        if (!bold && _cachedRegularFont is not null) return _cachedRegularFont;
        var font = new SystemFont
        {
            FontNames = ["Songti SC", "STSong", "Noto Serif CJK SC", "Source Han Serif SC", "PingFang SC", "Hiragino Sans GB", "Heiti SC", "sans-serif"],
            FontWeight = bold ? 700 : 400,
            Antialiasing = TextServer.FontAntialiasing.Gray,
            SubpixelPositioning = TextServer.SubpixelPositioning.Auto,
        };
        if (bold) _cachedBoldFont = font;
        else _cachedRegularFont = font;
        return font;
    }

    private static Theme? _cachedTheme;
    public static Theme GetGlobalTheme() => _cachedTheme ??= BuildGlobalTheme();

    private static Theme? _modalTheme;
    public static Theme GetModalTheme()
    {
        if (_modalTheme != null) return _modalTheme;
        var theme = BuildGlobalTheme();
        theme.DefaultFontSize = 14;
        theme.SetColor("font_focus_color", "Button", BambooDark);
        theme.SetColor("font_focus_color", "CheckBox", BambooDark);
        theme.SetStylebox("normal", "Button", MakePaperButtonStyle(Color.FromHtml("#fff9eb"), Color.FromHtml("#b49a6c"), 1, 5));
        theme.SetStylebox("hover", "Button", MakePaperButtonStyle(Color.FromHtml("#ffeec8"), Brass, 1, 5));
        var ring = MakePaperButtonStyle(Colors.Transparent, Brass, 1, 5);
        ring.DrawCenter = false;
        theme.SetStylebox("focus", "Button", ring);
        return _modalTheme = theme;
    }

    public static Theme BuildGlobalTheme()
    {
        var theme = new Theme();
        var font = CreateChineseFont(false);
        theme.DefaultFont = font;
        theme.DefaultFontSize = 13;

        theme.SetColor("font_color", "Label", Ink);
        theme.SetColor("font_color", "Button", Ink);
        theme.SetColor("font_hover_color", "Button", Ink);
        theme.SetColor("font_pressed_color", "Button", TextLight);
        theme.SetColor("font_disabled_color", "Button", InkMuted);

        theme.SetStylebox("normal", "Button", MakePaperButtonStyle(PaperBg, Bamboo, 1, 6));
        theme.SetStylebox("hover", "Button", MakePaperButtonStyle(PaperMid, Gold, 1, 6));
        theme.SetStylebox("pressed", "Button", MakePaperButtonStyle(Celadon, CeladonDeep, 1, 6));
        theme.SetStylebox("disabled", "Button", MakePaperButtonStyle(new Color(PaperDeep, 0.55f), new Color(Bamboo, 0.3f), 1, 6));
        theme.SetStylebox("focus", "Button", new StyleBoxEmpty());

        // 国风细窄竹木滚动条
        var scrollBg = MakeScrollBarStyle(new Color(PaperDeep, 0.35f), 4, 3);
        var grabber = MakeScrollBarStyle(new Color(Bamboo, 0.58f), 4, 3);
        var grabberHover = MakeScrollBarStyle(new Color(Gold, 0.85f), 4, 3);
        var grabberPress = MakeScrollBarStyle(Brass, 4, 3);
        foreach (var sbType in new[] { "VScrollBar", "HScrollBar" })
        {
            theme.SetStylebox("scroll", sbType, scrollBg);
            theme.SetStylebox("grabber", sbType, grabber);
            theme.SetStylebox("grabber_highlight", sbType, grabberHover);
            theme.SetStylebox("grabber_pressed", sbType, grabberPress);
        }

        var inputStyle = MakePaperButtonStyle(new Color(1, 0.99f, 0.96f, 0.96f), new Color(Bamboo, 0.55f), 1, 6);
        inputStyle.ContentMarginLeft = 10;
        inputStyle.ContentMarginRight = 10;
        inputStyle.ContentMarginTop = 6;
        inputStyle.ContentMarginBottom = 6;
        theme.SetStylebox("normal", "LineEdit", inputStyle);
        theme.SetStylebox("read_only", "LineEdit", inputStyle);
        theme.SetStylebox("focus", "LineEdit", MakePaperButtonStyle(new Color(1, 0.995f, 0.975f, 1f), Celadon, 2, 6));
        theme.SetColor("font_color", "LineEdit", Ink);
        theme.SetColor("caret_color", "LineEdit", CeladonDeep);
        theme.SetColor("font_placeholder_color", "LineEdit", new Color(InkMuted, 0.7f));
        theme.SetColor("font_color", "HSeparator", new Color(Bamboo, 0.35f));

        theme.SetStylebox("panel", "PanelContainer", MakePaperPanelStyle(10));
        return theme;
    }

    private static StyleBoxFlat? _lacquerNormal, _lacquerHover, _lacquerPressed;
    private static StyleBoxFlat? _goldNormal, _goldHover, _goldPressed;
    private static readonly Dictionary<Color, (StyleBoxFlat Normal, StyleBoxFlat Hover, StyleBoxFlat Pressed)> PrimaryBtnCache = new();

    public static void StyleLacquerButton(Button btn)
    {
        _lacquerNormal ??= MakePaperButtonStyle(new Color(0.11f, 0.15f, 0.18f, 0.88f), new Color(Gold, 0.45f), 1, 8);
        _lacquerHover ??= MakePaperButtonStyle(new Color(0.16f, 0.22f, 0.26f, 0.94f), GoldSoft, 1, 8);
        _lacquerPressed ??= MakePaperButtonStyle(new Color(0.08f, 0.11f, 0.13f, 0.96f), Gold, 1, 8);
        btn.AddThemeStyleboxOverride("normal", _lacquerNormal);
        btn.AddThemeStyleboxOverride("hover", _lacquerHover);
        btn.AddThemeStyleboxOverride("pressed", _lacquerPressed);
        btn.AddThemeColorOverride("font_color", TextLight);
        btn.AddThemeColorOverride("font_focus_color", TextLight);
        btn.AddThemeColorOverride("font_hover_color", Colors.White);
        btn.AddThemeColorOverride("font_pressed_color", GoldSoft);
    }

    public static StyleBoxFlat MakePaperPanelStyle(int radius = 10, bool strongBorder = false)
    {
        var sb = new StyleBoxFlat
        {
            BgColor = new Color(PaperBg, 0.95f),
            BorderColor = strongBorder ? Brass : new Color(Bamboo, 0.58f),
            ShadowColor = new Color(0.08f, 0.06f, 0.04f, 0.32f),
            ShadowSize = 8,
            ShadowOffset = new Vector2(0, 4),
            ContentMarginLeft = 12,
            ContentMarginRight = 12,
            ContentMarginTop = 10,
            ContentMarginBottom = 10,
        };
        sb.SetBorderWidthAll(strongBorder ? 2 : 1);
        sb.SetCornerRadiusAll(radius);
        return sb;
    }

    private static StyleBoxFlat MakeScrollBarStyle(Color bg, int thickness, int radius)
    {
        var sb = new StyleBoxFlat
        {
            BgColor = bg,
            ContentMarginLeft = thickness,
            ContentMarginRight = thickness,
            ContentMarginTop = thickness,
            ContentMarginBottom = thickness,
        };
        sb.SetCornerRadiusAll(radius);
        return sb;
    }

    private static readonly Dictionary<(int Radius, bool Strong), StyleBoxFlat> HudGlassCache = new();

    /// <summary>通透松烟墨玻璃 HUD 底座样式：降低大面积色块遮挡，突出 2.5D 地图视野。</summary>
    public static StyleBoxFlat MakeHudGlassPanelStyle(int radius = 10, bool strongBorder = false)
    {
        var key = (radius, strongBorder);
        if (HudGlassCache.TryGetValue(key, out var cached)) return cached;
        var sb = new StyleBoxFlat
        {
            BgColor = new Color(0.055f, 0.08f, 0.098f, 0.72f),
            BorderColor = new Color(Gold, strongBorder ? 0.62f : 0.36f),
            ShadowColor = new Color(0f, 0f, 0f, 0.38f),
            ShadowSize = 8,
            ShadowOffset = new Vector2(0, 3),
            ContentMarginLeft = 10,
            ContentMarginRight = 10,
            ContentMarginTop = 8,
            ContentMarginBottom = 8,
        };
        sb.SetBorderWidthAll(1);
        sb.SetCornerRadiusAll(radius);
        HudGlassCache[key] = sb;
        return sb;
    }

    public static StyleBoxFlat MakeLacquerPanelStyle(int radius = 10)
    {
        var sb = new StyleBoxFlat
        {
            BgColor = LacquerStrong,
            BorderColor = new Color(Gold, 0.45f),
            ShadowColor = new Color(0, 0, 0, 0.45f),
            ShadowSize = 10,
            ShadowOffset = new Vector2(0, 4),
            ContentMarginLeft = 12,
            ContentMarginRight = 12,
            ContentMarginTop = 10,
            ContentMarginBottom = 10,
        };
        sb.SetBorderWidthAll(1);
        sb.SetCornerRadiusAll(radius);
        return sb;
    }

    public static StyleBoxFlat MakePaperButtonStyle(Color bg, Color border, int borderW = 1, int radius = 6)
    {
        var sb = new StyleBoxFlat
        {
            BgColor = bg,
            BorderColor = border,
            ContentMarginLeft = 10,
            ContentMarginRight = 10,
            ContentMarginTop = 5,
            ContentMarginBottom = 5,
        };
        sb.SetBorderWidthAll(borderW);
        sb.SetCornerRadiusAll(radius);
        return sb;
    }

    public static void StylePrimaryButton(Button btn, Color? bg = null)
    {
        var fill = bg ?? Celadon;
        if (!PrimaryBtnCache.TryGetValue(fill, out var styles))
        {
            styles = (
                MakePaperButtonStyle(fill, fill.Darkened(0.25f), 1, 6),
                MakePaperButtonStyle(fill.Lightened(0.12f), GoldSoft, 1, 6),
                MakePaperButtonStyle(fill.Darkened(0.18f), Gold, 1, 6));
            PrimaryBtnCache[fill] = styles;
        }
        btn.AddThemeStyleboxOverride("normal", styles.Normal);
        btn.AddThemeStyleboxOverride("hover", styles.Hover);
        btn.AddThemeStyleboxOverride("pressed", styles.Pressed);
        btn.AddThemeColorOverride("font_color", TextLight);
        btn.AddThemeColorOverride("font_focus_color", TextLight);
        btn.AddThemeColorOverride("font_hover_color", Colors.White);
        btn.AddThemeColorOverride("font_pressed_color", TextLight);
    }

    public static void StyleDangerButton(Button btn) => StylePrimaryButton(btn, Vermilion);
    public static void StyleGoldButton(Button btn)
    {
        _goldNormal ??= MakePaperButtonStyle(Gold, Brass, 1, 6);
        _goldHover ??= MakePaperButtonStyle(GoldSoft, Brass, 1, 6);
        _goldPressed ??= MakePaperButtonStyle(Brass, BambooDark, 1, 6);
        btn.AddThemeStyleboxOverride("normal", _goldNormal);
        btn.AddThemeStyleboxOverride("hover", _goldHover);
        btn.AddThemeStyleboxOverride("pressed", _goldPressed);
        btn.AddThemeColorOverride("font_color", Ink);
        btn.AddThemeColorOverride("font_hover_color", Ink);
    }

    public static Button MakeSealChip(string text, Color bg)
    {
        var btn = new Button
        {
            Text = text,
            FocusMode = Control.FocusModeEnum.None,
            MouseDefaultCursorShape = Control.CursorShape.PointingHand,
        };
        StylePrimaryButton(btn, bg);
        return btn;
    }

    public static Label MakeTitleLabel(string text, int size = 18, Color? color = null)
    {
        var lbl = new Label { Text = text };
        lbl.AddThemeFontOverride("font", CreateChineseFont(true));
        lbl.AddThemeFontSizeOverride("font_size", size);
        lbl.AddThemeColorOverride("font_color", color ?? Ink);
        return lbl;
    }

    public static Texture2D? LoadTextureDirect(string absoluteOrResPath)
    {
        var path = absoluteOrResPath.StartsWith("res://", StringComparison.Ordinal)
            ? ProjectSettings.GlobalizePath(absoluteOrResPath)
            : absoluteOrResPath;
        if (!File.Exists(path)) return null;
        try
        {
            using var img = Image.LoadFromFile(path);
            if (img is null || img.IsEmpty()) return null;
            return ImageTexture.CreateFromImage(img);
        }
        catch
        {
            return null;
        }
    }

    public static void InstallCustomCursors()
    {
        var map = new (Input.CursorShape Shape, string File, Vector2 Hotspot)[]
        {
            (Input.CursorShape.Arrow, "cursor_default.svg", new Vector2(4, 2)),
            (Input.CursorShape.PointingHand, "cursor_pointer.svg", new Vector2(10, 3)),
            (Input.CursorShape.Cross, "cursor_attack.svg", new Vector2(5, 4)),
            (Input.CursorShape.Ibeam, "cursor_text.svg", new Vector2(16, 16)),
            (Input.CursorShape.Forbidden, "cursor_disabled.svg", new Vector2(16, 16)),
            (Input.CursorShape.Help, "cursor_talk.svg", new Vector2(4, 2)),
            (Input.CursorShape.Drag, "cursor_loot.svg", new Vector2(8, 8)),
            (Input.CursorShape.Move, "cursor_portal.svg", new Vector2(8, 8)),
            (Input.CursorShape.CanDrop, "cursor_shop.svg", new Vector2(8, 8)),
        };
        foreach (var (shape, file, hot) in map)
        {
            var tex = LoadTextureDirect($"res://assets/cursors/{file}");
            if (tex is not null) Input.SetCustomMouseCursor(tex, shape, hot);
        }
    }
}
