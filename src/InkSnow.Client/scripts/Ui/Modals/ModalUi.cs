using Godot;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Client.Ui.Modals;

/// <summary>弹窗共用的松烟漆边、宣纸、题签、物品图及人物画幅。仅在弹窗内使用。</summary>
internal static class ModalUi
{
    public static readonly Color Pine = Color.FromHtml("#173338");
    public static readonly Color Jade = Color.FromHtml("#256657");
    public static readonly Color Rule = Color.FromHtml("#d5be94");
    public static readonly Color Leaf = Color.FromHtml("#fff9e9");
    public static readonly Color Rust = Color.FromHtml("#914724");
    public static readonly Color Muted = Color.FromHtml("#726248");
    public static readonly Color Cream = Color.FromHtml("#faebc8");

    public static StyleBoxFlat Surface(Color fill, Color edge, int x = 0, int y = 0, int radius = 5)
    {
        var style = WuxiaTheme.MakePaperButtonStyle(fill, edge, edge.A == 0 ? 0 : 1, radius);
        style.ContentMarginLeft = style.ContentMarginRight = x;
        style.ContentMarginTop = style.ContentMarginBottom = y;
        return style;
    }

    public static PanelContainer Panel(Color fill, Color edge, int x = 0, int y = 0, int radius = 5)
    {
        var panel = new PanelContainer();
        panel.AddThemeStyleboxOverride("panel", Surface(fill, edge, x, y, radius));
        return panel;
    }

    public static HBoxContainer Row(int gap = 8)
    {
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", gap);
        return row;
    }

    public static VBoxContainer Column(int gap = 8)
    {
        var box = new VBoxContainer();
        box.AddThemeConstantOverride("separation", gap);
        return box;
    }

    public static Label Text(string text, int size = 15, Color? color = null, bool bold = false, bool wrap = false)
    {
        var label = new Label { Text = text, MouseFilter = Control.MouseFilterEnum.Ignore };
        if (bold) label.AddThemeFontOverride("font", WuxiaTheme.CreateChineseFont(true));
        label.AddThemeFontSizeOverride("font_size", size);
        label.AddThemeColorOverride("font_color", color ?? WuxiaTheme.Ink);
        if (wrap)
        {
            label.AutowrapMode = TextServer.AutowrapMode.WordSmart;
            label.AddThemeConstantOverride("line_spacing", 4);
        }
        return label;
    }

    public static Button Button(string text, Action? action = null, int width = 0, int height = 34)
    {
        var button = new Button
        {
            Text = text, CustomMinimumSize = new Vector2(width, height),
            MouseDefaultCursorShape = Control.CursorShape.PointingHand
        };
        button.AddThemeFontSizeOverride("font_size", 15);
        button.AddThemeColorOverride("font_focus_color", WuxiaTheme.BambooDark);
        if (action != null) button.Pressed += action;
        return button;
    }

    public static void Tab(Button button, bool active)
    {
        var normal = active ? Jade : new Color(Leaf, 0.54f);
        button.AddThemeStyleboxOverride("normal", Surface(normal, active ? Jade : Rule, 10, 5));
        button.AddThemeStyleboxOverride("hover", Surface(active ? WuxiaTheme.Celadon : Leaf, WuxiaTheme.Brass, 10, 5));
        button.AddThemeStyleboxOverride("pressed", Surface(Pine, WuxiaTheme.Gold, 10, 5));
        button.AddThemeColorOverride("font_color", active ? Leaf : WuxiaTheme.BambooDark);
        button.AddThemeColorOverride("font_hover_color", active ? Leaf : Jade);
        button.AddThemeColorOverride("font_focus_color", active ? Leaf : Jade);
    }

    public static ScrollContainer Scroll(Control child)
    {
        var scroll = new ScrollContainer
        {
            SizeFlagsVertical = Control.SizeFlags.ExpandFill,
            HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled
        };
        child.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
        scroll.AddChild(child);
        return scroll;
    }

    public static ColorRect Line() => new()
    {
        Color = Rule, CustomMinimumSize = new Vector2(0, 1), MouseFilter = Control.MouseFilterEnum.Ignore
    };

    public static TextureRect Image(Texture2D? texture, int width = 0, int height = 0) => new()
    {
        Texture = texture, CustomMinimumSize = new Vector2(width, height),
        ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
        MouseFilter = Control.MouseFilterEnum.Ignore, TextureFilter = CanvasItem.TextureFilterEnum.Linear
    };

    public static TextureRect Art(string file)
    {
        var art = Image(IsoAssetRegistry.Shared.GetTexture($"res://assets/ui/{file}"));
        art.StretchMode = TextureRect.StretchModeEnum.KeepAspectCovered;
        return art;
    }

    public static TextureRect Icon(string itemId, string faction, int size)
    {
        if (!GameDataCatalog.Shared.Items.TryGetValue(itemId, out var tpl)) return Image(null);
        return Image(IsoAssetRegistry.Shared.GetItemIcon(itemId, tpl.Category.ToWireName(), faction), size, size);
    }

    public static Control Portrait(Texture2D? figure, string name, string title, bool npc, Label? caption = null)
    {
        var frame = Panel(Pine, WuxiaTheme.Brass, 2, 2);
        frame.AddChild(Art(npc ? "login_bg.webp" : "character_bg.webp"));
        var shade = new GradientTexture2D
        {
            FillTo = Vector2.Down,
            Gradient = new Gradient
            {
                Offsets = [0, 0.46f, 0.82f, 1],
                Colors = [new Color(Pine, 0), new Color(Pine, 0), new Color(Pine, 0.9f), Pine]
            }
        };
        var veil = Image(shade);
        veil.StretchMode = TextureRect.StretchModeEnum.Scale;
        frame.AddChild(veil);
        var column = Column(2);
        column.AddChild(new Control { CustomMinimumSize = new Vector2(0, 14) });
        var center = new CenterContainer { SizeFlagsVertical = Control.SizeFlags.ExpandFill };
        column.AddChild(center);
        if (npc)
        {
            center.AddChild(Image(figure, 185, 213));
        }
        else
        {
            var rim = Panel(Cream, WuxiaTheme.Brass, 3, 3, 58);
            center.AddChild(rim);
            var clip = Panel(Leaf, Colors.Transparent, 0, 0, 54);
            clip.ClipChildren = CanvasItem.ClipChildrenMode.Only;
            rim.AddChild(clip);
            clip.AddChild(Image(figure, 104, 104));
        }
        var heading = Text(name, 22, Leaf, true);
        heading.HorizontalAlignment = HorizontalAlignment.Center;
        column.AddChild(heading);
        var sub = caption ?? Text(title, 14, WuxiaTheme.GoldSoft);
        sub.HorizontalAlignment = HorizontalAlignment.Center;
        column.AddChild(sub);
        column.AddChild(new Control { CustomMinimumSize = new Vector2(0, 14) });
        frame.AddChild(column);
        return frame;
    }

    public static void Clear(Node parent)
    {
        foreach (var child in parent.GetChildren())
        {
            parent.RemoveChild(child);
            child.QueueFree();
        }
    }
}
