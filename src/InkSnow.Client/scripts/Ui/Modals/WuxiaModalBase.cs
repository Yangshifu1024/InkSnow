using Godot;

namespace InkSnow.Client.Ui.Modals;

/// <summary>
/// 统一宣纸/松烟漆器模态弹窗底座（防穿透、居中显示、ESC 关闭、标题朱砂印章）。
/// </summary>
public abstract partial class WuxiaModalBase : Control
{
    public event Action? OnClosed;
    protected PanelContainer Card { get; private set; } = null!;
    protected VBoxContainer Body { get; private set; } = null!;
    protected Label TitleLbl { get; private set; } = null!;

    protected WuxiaModalBase(string title, string sealText, Vector2 minSize, bool darkLacquer = false)
    {
        SetAnchorsPreset(LayoutPreset.FullRect);
        MouseFilter = MouseFilterEnum.Stop;

        var backdrop = new ColorRect { Color = new Color(0.05f, 0.07f, 0.08f, 0.56f), MouseFilter = MouseFilterEnum.Stop };
        backdrop.SetAnchorsPreset(LayoutPreset.FullRect);
        backdrop.GuiInput += ev =>
        {
            if (ev is InputEventMouseButton mb && mb.Pressed && mb.ButtonIndex == MouseButton.Left)
                CloseModal();
        };
        AddChild(backdrop);

        var center = new CenterContainer { MouseFilter = MouseFilterEnum.Ignore };
        center.SetAnchorsPreset(LayoutPreset.FullRect);
        AddChild(center);

        Card = new PanelContainer { CustomMinimumSize = minSize, MouseFilter = MouseFilterEnum.Stop };
        Card.AddThemeStyleboxOverride("panel", darkLacquer ? WuxiaTheme.MakeLacquerPanelStyle(12) : WuxiaTheme.MakePaperPanelStyle(12, strongBorder: true));
        center.AddChild(Card);

        var rootVb = new VBoxContainer();
        rootVb.AddThemeConstantOverride("separation", 10);
        Card.AddChild(rootVb);

        var header = new HBoxContainer();
        header.AddThemeConstantOverride("separation", 8);
        var seal = new PanelContainer();
        seal.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.Vermilion, WuxiaTheme.GoldSoft, 1, 4));
        var sLbl = new Label { Text = sealText };
        sLbl.AddThemeColorOverride("font_color", Colors.White);
        sLbl.AddThemeFontSizeOverride("font_size", 12);
        seal.AddChild(sLbl);
        header.AddChild(seal);

        TitleLbl = WuxiaTheme.MakeTitleLabel(title, 20, darkLacquer ? WuxiaTheme.GoldSoft : WuxiaTheme.Ink);
        TitleLbl.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        header.AddChild(TitleLbl);

        var closeBtn = new Button { Text = "✕", CustomMinimumSize = new Vector2(28, 28), FocusMode = FocusModeEnum.None };
        WuxiaTheme.StyleDangerButton(closeBtn);
        closeBtn.Pressed += CloseModal;
        header.AddChild(closeBtn);
        rootVb.AddChild(header);

        rootVb.AddChild(new HSeparator());

        Body = new VBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        Body.AddThemeConstantOverride("separation", 8);
        rootVb.AddChild(Body);

        // 通过 Ready 信号挂载视口自适应与轻动效，避免被子类 override void _Ready() 覆盖
        Ready += OnModalReady;
    }

    private void OnModalReady()
    {
        var vp = GetViewportRect().Size;
        if (vp.X > 100f && vp.Y > 100f)
        {
            Card.CustomMinimumSize = new Vector2(
                Math.Min(Card.CustomMinimumSize.X, vp.X * 0.92f),
                Math.Min(Card.CustomMinimumSize.Y, vp.Y * 0.90f));
        }

        Modulate = new Color(1f, 1f, 1f, 0f);
        Card.PivotOffset = Card.CustomMinimumSize * 0.5f;
        Card.Scale = new Vector2(0.95f, 0.95f);
        var tw = CreateTween().SetParallel(true).SetTrans(Tween.TransitionType.Cubic).SetEase(Tween.EaseType.Out);
        tw.TweenProperty(this, "modulate:a", 1f, 0.14);
        tw.TweenProperty(Card, "scale", Vector2.One, 0.14);
    }

    public virtual void Refresh() { }

    public void CloseModal()
    {
        OnClosed?.Invoke();
        QueueFree();
    }

    public override void _UnhandledKeyInput(InputEvent @event)
    {
        if (@event is InputEventKey ek && ek.Pressed && ek.Keycode == Key.Escape)
        {
            CloseModal();
            GetViewport().SetInputAsHandled();
        }
    }
}
