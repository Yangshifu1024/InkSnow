using Godot;
using InkSnow.Client.World;
using InkSnow.Client.Net;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;
using static InkSnow.Client.Ui.Modals.ModalUi;

namespace InkSnow.Client.Ui.Modals;

public abstract partial class WuxiaModalBase : Control
{
    public event Action? OnClosed;
    protected PanelContainer Card { get; }
    protected VBoxContainer Body { get; }
    protected Label TitleLbl { get; }
    protected HBoxContainer HeaderTools { get; }
    private readonly Vector2 _preferredSize;

    protected WuxiaModalBase(string title, string sealText, Vector2 minSize, bool darkLacquer = false)
    {
        _preferredSize = minSize;
        SetAnchorsPreset(LayoutPreset.FullRect);
        MouseFilter = MouseFilterEnum.Stop;
        var backdrop = new ColorRect { Color = new Color(0.035f, 0.08f, 0.10f, 0.49f), MouseFilter = MouseFilterEnum.Stop };
        backdrop.SetAnchorsPreset(LayoutPreset.FullRect);
        backdrop.GuiInput += ev =>
        {
            if (ev is InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left }) CloseModal();
        };
        AddChild(backdrop);

        var center = new CenterContainer { MouseFilter = MouseFilterEnum.Ignore };
        center.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(center);
        Card = new PanelContainer { CustomMinimumSize = minSize, MouseFilter = MouseFilterEnum.Stop };
        var border = Surface(Pine, WuxiaTheme.GoldSoft, 5, 5, 9);
        border.ShadowSize = 22;
        border.ShadowOffset = new Vector2(0, 9);
        border.ShadowColor = new Color(0.03f, 0.045f, 0.04f, 0.5f);
        Card.AddThemeStyleboxOverride("panel", border);
        center.AddChild(Card);

        var layout = Column(0);
        Card.AddChild(layout);
        var banner = Panel(Pine, WuxiaTheme.Brass, 1, 1, 3);
        banner.CustomMinimumSize = new Vector2(0, 66);
        banner.AddChild(Art("shanshui.svg"));
        layout.AddChild(banner);
        var header = Row(12);
        header.AddChild(new Control { CustomMinimumSize = new Vector2(6, 0) });
        var seal = Panel(WuxiaTheme.Vermilion, WuxiaTheme.GoldSoft, 5, 3, 3);
        seal.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        var glyph = Text(sealText, 20, Leaf, true);
        glyph.HorizontalAlignment = HorizontalAlignment.Center;
        seal.AddChild(glyph);
        header.AddChild(seal);
        TitleLbl = Text(title, 24, Cream, true);
        TitleLbl.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        header.AddChild(TitleLbl);
        HeaderTools = Row(8);
        HeaderTools.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        var badge = Panel(new Color(Pine, 0.94f), new Color(WuxiaTheme.GoldSoft, 0.6f), 13, 6, 16);
        badge.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        badge.AddChild(HeaderTools);
        badge.Visible = false;
        HeaderTools.ChildEnteredTree += _ => badge.Visible = true;
        header.AddChild(badge);
        var close = Button("×", CloseModal, 34, 34);
        close.TooltipText = "关闭  Esc";
        close.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        close.AddThemeFontSizeOverride("font_size", 23);
        close.AddThemeStyleboxOverride("normal", Surface(Pine, WuxiaTheme.GoldSoft, 0, 0, 18));
        close.AddThemeStyleboxOverride("hover", Surface(WuxiaTheme.Vermilion, Cream, 0, 0, 18));
        close.AddThemeColorOverride("font_color", Cream);
        close.AddThemeColorOverride("font_hover_color", Leaf);
        header.AddChild(close);
        header.AddChild(new Control { CustomMinimumSize = new Vector2(3, 0) });
        banner.AddChild(header);

        var page = Panel(darkLacquer ? Pine : WuxiaTheme.PaperBg, WuxiaTheme.Brass, 1, 1, 2);
        page.SizeFlagsVertical = SizeFlags.ExpandFill;
        layout.AddChild(page);
        if (!darkLacquer)
        {
            var paper = Image(IsoAssetRegistry.Shared.GetTexture("res://assets/iso/ui/xuan_paper_map_bg.png"));
            paper.StretchMode = TextureRect.StretchModeEnum.Tile;
            paper.Modulate = new Color(1, 1, 1, 0.82f);
            page.AddChild(paper);
        }
        var inset = Panel(Colors.Transparent, Colors.Transparent, 16, 15);
        page.AddChild(inset);
        Body = Column(10);
        inset.AddChild(Body);
        Ready += OnModalReady;
        Resized += FitCard;
    }

    private void FitCard()
    {
        if (Size.X > 100 && Size.Y > 100)
            Card.CustomMinimumSize = _preferredSize.Min(Size * 0.96f);
    }

    private void OnModalReady()
    {
        FitCard();
        Modulate = new Color(1, 1, 1, 0);
        Card.PivotOffset = Card.CustomMinimumSize * 0.5f;
        Card.Scale = Vector2.One * 0.98f;
        var tw = CreateTween().SetParallel().SetTrans(Tween.TransitionType.Cubic).SetEase(Tween.EaseType.Out);
        tw.TweenProperty(this, "modulate:a", 1f, 0.14);
        tw.TweenProperty(Card, "scale", Vector2.One, 0.14);
    }

    private Control? _confirmation;

    protected void DismissConfirmation()
    {
        _confirmation?.QueueFree();
        _confirmation = null;
    }

    protected void Confirm(string title, string description, string action, Action send)
    {
        if (_confirmation != null) return;
        var veil = new ColorRect { Color = new Color(Pine, 0.65f), MouseFilter = MouseFilterEnum.Stop };
        veil.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(veil);
        _confirmation = veil;
        var center = new CenterContainer();
        center.SetAnchorsPreset(LayoutPreset.FullRect);
        veil.AddChild(center);
        var box = Panel(Leaf, WuxiaTheme.Brass, 24, 21);
        box.CustomMinimumSize = new Vector2(396, 0);
        center.AddChild(box);
        var col = Column(17);
        box.AddChild(col);
        col.AddChild(Text(title, 22, Pine, true));
        col.AddChild(Text(description, 16, wrap: true));
        var row = Row(10);
        col.AddChild(row);
        var cancel = Button("取消", DismissConfirmation, 0, 39);
        var accept = Button(action, () =>
        {
            if (_confirmation != veil) return;
            DismissConfirmation();
            send();
        }, 0, 39);
        cancel.SizeFlagsHorizontal = accept.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        WuxiaTheme.StyleDangerButton(accept);
        row.AddChild(cancel);
        row.AddChild(accept);
        cancel.AddThemeColorOverride("font_focus_color", Jade);
        // 确认时键盘焦点只在两个选项之间移动，避免触发遮罩下的操作。
        cancel.FocusNext = cancel.FocusPrevious = cancel.GetPathTo(accept);
        accept.FocusNext = accept.FocusPrevious = accept.GetPathTo(cancel);
        cancel.GrabFocus();
    }

    protected Button SellCommonButton(GameClientSession session)
    {
        var items = session.Self.Value!.Inventory.Where(GameFormulas.IsJunk).ToList();
        var value = items.Sum(it => GameFormulas.ComputeItemUnitSellPrice(it) * it.Quantity);
        var button = Button($"出售白装 ({items.Count})", () =>
            Confirm("批量出售普通装备", $"将出售行囊内全部 {items.Count} 件未锁定、未淬锋的普通装备，获得 {value:N0} 两碎银。此操作无法撤销。", "确认出售",
                () => session.SendEmpty(PacketType.BatchSellJunk)));
        button.Disabled = items.Count == 0;
        return button;
    }

    public virtual void Refresh() { }

    public void CloseModal()
    {
        OnClosed?.Invoke();
        QueueFree();
    }

    public override void _UnhandledKeyInput(InputEvent @event)
    {
        if (@event is InputEventKey { Pressed: true, Echo: false, Keycode: Key.Escape })
        {
            if (_confirmation != null) DismissConfirmation();
            else CloseModal();
            GetViewport().SetInputAsHandled();
        }
    }
}
