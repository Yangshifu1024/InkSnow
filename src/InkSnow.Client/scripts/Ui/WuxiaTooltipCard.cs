using Godot;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;

namespace InkSnow.Client.Ui;

/// <summary>
/// 统一国风宣纸悬浮提示卡：用于底部动作条的武功详情与功能槽说明，自动锚定在目标上方并夹紧视口边界。
/// </summary>
public sealed partial class WuxiaTooltipCard : PanelContainer
{
    private TextureRect _icon = null!;
    private Label _titleLbl = null!;
    private Label _keyBadge = null!;
    private Label _sealLbl = null!;
    private Label _subtitleLbl = null!;
    private HFlowContainer _statsRow = null!;
    private Label _factionLbl = null!;
    private Label _descLbl = null!;
    private Label _footerLbl = null!;

    private StyleBoxFlat _keyStyle = null!;
    private StyleBoxFlat _sealStyle = null!;

    public override void _Ready()
    {
        Visible = false;
        MouseFilter = MouseFilterEnum.Ignore;
        ZIndex = 95;
        CustomMinimumSize = new Vector2(268, 0);
        AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(10, strongBorder: true));

        _keyStyle = WuxiaTheme.MakePaperButtonStyle(new Color(0.11f, 0.14f, 0.16f, 0.90f), WuxiaTheme.Gold, 1, 4);
        _keyStyle.ContentMarginLeft = 5;
        _keyStyle.ContentMarginRight = 5;
        _keyStyle.ContentMarginTop = 1;
        _keyStyle.ContentMarginBottom = 1;

        _sealStyle = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.Gold, WuxiaTheme.Brass, 1, 4);
        _sealStyle.ContentMarginLeft = 6;
        _sealStyle.ContentMarginRight = 6;
        _sealStyle.ContentMarginTop = 1;
        _sealStyle.ContentMarginBottom = 1;

        var vb = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        vb.AddThemeConstantOverride("separation", 6);
        AddChild(vb);

        var head = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        head.AddThemeConstantOverride("separation", 8);
        vb.AddChild(head);

        var iconBg = new PanelContainer
        {
            CustomMinimumSize = new Vector2(40, 40),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        var iconStyle = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperMid, new Color(WuxiaTheme.Bamboo, 0.45f), 1, 8);
        iconStyle.ContentMarginLeft = iconStyle.ContentMarginRight = iconStyle.ContentMarginTop = iconStyle.ContentMarginBottom = 3;
        iconBg.AddThemeStyleboxOverride("panel", iconStyle);
        _icon = new TextureRect
        {
            CustomMinimumSize = new Vector2(32, 32),
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        iconBg.AddChild(_icon);
        head.AddChild(iconBg);

        var titleCol = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
        titleCol.AddThemeConstantOverride("separation", 2);
        var titleRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        titleRow.AddThemeConstantOverride("separation", 5);
        _titleLbl = WuxiaTheme.MakeTitleLabel("", 15, WuxiaTheme.Ink);
        _keyBadge = new Label { Visible = false, MouseFilter = MouseFilterEnum.Ignore };
        _keyBadge.AddThemeFontSizeOverride("font_size", 10);
        _keyBadge.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
        _keyBadge.AddThemeStyleboxOverride("normal", _keyStyle);
        titleRow.AddChild(_titleLbl);
        titleRow.AddChild(_keyBadge);
        titleCol.AddChild(titleRow);

        var metaRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        metaRow.AddThemeConstantOverride("separation", 6);
        _sealLbl = new Label { MouseFilter = MouseFilterEnum.Ignore };
        _sealLbl.AddThemeFontSizeOverride("font_size", 10);
        _sealLbl.AddThemeColorOverride("font_color", Colors.White);
        _sealLbl.AddThemeStyleboxOverride("normal", _sealStyle);
        _subtitleLbl = new Label { MouseFilter = MouseFilterEnum.Ignore };
        _subtitleLbl.AddThemeFontSizeOverride("font_size", 10);
        _subtitleLbl.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
        metaRow.AddChild(_sealLbl);
        metaRow.AddChild(_subtitleLbl);
        titleCol.AddChild(metaRow);
        head.AddChild(titleCol);

        _statsRow = new HFlowContainer { MouseFilter = MouseFilterEnum.Ignore, Visible = false };
        _statsRow.AddThemeConstantOverride("h_separation", 6);
        _statsRow.AddThemeConstantOverride("v_separation", 4);
        vb.AddChild(_statsRow);

        _factionLbl = new Label { Visible = false, MouseFilter = MouseFilterEnum.Ignore };
        _factionLbl.AddThemeFontSizeOverride("font_size", 11);
        vb.AddChild(_factionLbl);

        _descLbl = new Label { AutowrapMode = TextServer.AutowrapMode.Word, CustomMinimumSize = new Vector2(248, 0), MouseFilter = MouseFilterEnum.Ignore };
        _descLbl.AddThemeFontSizeOverride("font_size", 12);
        _descLbl.AddThemeColorOverride("font_color", WuxiaTheme.Ink);
        vb.AddChild(_descLbl);

        var sep = new HSeparator { MouseFilter = MouseFilterEnum.Ignore };
        vb.AddChild(sep);

        _footerLbl = new Label { AutowrapMode = TextServer.AutowrapMode.Word, MouseFilter = MouseFilterEnum.Ignore };
        _footerLbl.AddThemeFontSizeOverride("font_size", 11);
        _footerLbl.AddThemeColorOverride("font_color", WuxiaTheme.CeladonDeep);
        vb.AddChild(_footerLbl);
    }

    public void ShowSkillTooltip(Control anchor, SkillDef skill, string keyLabel, PlayerSelfSnapshot self, long nowMs)
    {
        var (sealText, sealColor, subtitle) = ClassifySkill(skill);
        _icon.Texture = IsoAssetRegistry.Shared.GetSkillIcon(skill.Id);
        _icon.Visible = _icon.Texture is not null;
        _titleLbl.Text = skill.Name;
        SetKeyBadge(keyLabel);
        SetSeal(sealText, sealColor);
        _subtitleLbl.Text = subtitle;
        _subtitleLbl.Visible = !string.IsNullOrEmpty(subtitle);

        ClearStats();
        double effectiveMp = skill.MpCostTier4.HasValue && self.JobTier >= 4 ? skill.MpCostTier4.Value : skill.MpCost;
        if (effectiveMp > 0)
        {
            bool notEnough = self.Mp < effectiveMp;
            AddStatChip($"内力 {effectiveMp:0}", notEnough ? WuxiaTheme.Vermilion : WuxiaTheme.Azure, notEnough);
        }
        if (skill.CooldownSec > 0)
            AddStatChip($"冷却 {skill.CooldownSec:0.#}s", WuxiaTheme.InkMuted, false);
        if (skill.Range > 0)
            AddStatChip($"射程 {skill.Range:0.#}m", WuxiaTheme.InkMuted, false);
        if (skill.AoeRadius > 0)
            AddStatChip($"范围 {skill.AoeRadius:0.#}m", WuxiaTheme.CeladonDeep, false);
        if (skill.Multiplier > 0 && !skill.IsToggle)
        {
            int totalPct = (int)Math.Round(skill.Multiplier * Math.Max(1, skill.Hits) * 100);
            AddStatChip($"总倍率 {totalPct}%", WuxiaTheme.Brass, false);
        }
        _statsRow.Visible = _statsRow.GetChildCount() > 0;

        if (self.Faction == "righteous")
        {
            _factionLbl.Text = "◆ 阵营：青云晴雪光效";
            _factionLbl.AddThemeColorOverride("font_color", WuxiaTheme.Azure);
            _factionLbl.Visible = true;
        }
        else if (self.Faction == "evil")
        {
            _factionLbl.Text = "◆ 阵营：赤霄墨焰光效";
            _factionLbl.AddThemeColorOverride("font_color", Color.FromHtml("#c25518"));
            _factionLbl.Visible = true;
        }
        else
        {
            _factionLbl.Visible = false;
        }

        _descLbl.Text = skill.Description;

        bool unlocked = self.Level >= skill.UnlockLevel && self.JobTier >= skill.RequiredJobTier;
        if (!unlocked)
        {
            _footerLbl.Text = $"未解锁：需 Lv.{skill.UnlockLevel}{(skill.RequiredJobTier > 0 ? $" 且 {skill.RequiredJobTier}转" : "")}";
            _footerLbl.AddThemeColorOverride("font_color", WuxiaTheme.Vermilion);
        }
        else if (self.Cooldowns.TryGetValue(skill.Id, out var cdEnd) && cdEnd > nowMs)
        {
            _footerLbl.Text = $"调息冷却中：剩余 {(cdEnd - nowMs) / 1000.0:F1} 秒";
            _footerLbl.AddThemeColorOverride("font_color", WuxiaTheme.Brass);
        }
        else if (effectiveMp > 0 && self.Mp < effectiveMp)
        {
            _footerLbl.Text = "内力不足，无法施展此招";
            _footerLbl.AddThemeColorOverride("font_color", WuxiaTheme.Vermilion);
        }
        else
        {
            _footerLbl.Text = skill.IsToggle
                ? (self.IsQinggongActive ? "点击或按 [Q] 收起轻功" : "点击或按 [Q] 运起轻功")
                : $"点击或按 [{keyLabel}] 立即施展";
            _footerLbl.AddThemeColorOverride("font_color", WuxiaTheme.CeladonDeep);
        }

        RevealAbove(anchor);
    }

    public void ShowActionTooltip(Control anchor, Texture2D? icon, string title, string keyLabel, string sealText, Color sealColor, string description, string footerHint)
    {
        _icon.Texture = icon;
        _icon.Visible = icon is not null;
        _titleLbl.Text = title;
        SetKeyBadge(keyLabel);
        SetSeal(sealText, sealColor);
        _subtitleLbl.Visible = false;
        ClearStats();
        _statsRow.Visible = false;
        _factionLbl.Visible = false;
        _descLbl.Text = description;
        _footerLbl.Text = footerHint;
        _footerLbl.AddThemeColorOverride("font_color", WuxiaTheme.CeladonDeep);
        RevealAbove(anchor);
    }

    public void HideTooltip() => Visible = false;

    private void SetKeyBadge(string keyLabel)
    {
        _keyBadge.Text = $"[{keyLabel}]";
        _keyBadge.Visible = !string.IsNullOrEmpty(keyLabel);
    }

    private void SetSeal(string text, Color bg)
    {
        _sealLbl.Text = text;
        _sealStyle.BgColor = bg;
        _sealStyle.BorderColor = bg.Darkened(0.25f);
    }

    private void ClearStats()
    {
        foreach (var c in _statsRow.GetChildren()) c.QueueFree();
    }

    private void AddStatChip(string text, Color color, bool dangerBg)
    {
        var chip = new Label { Text = text, MouseFilter = MouseFilterEnum.Ignore };
        chip.AddThemeFontSizeOverride("font_size", 10);
        chip.AddThemeColorOverride("font_color", dangerBg ? WuxiaTheme.Vermilion : color);
        var sb = WuxiaTheme.MakePaperButtonStyle(
            dangerBg ? Color.FromHtml("#f9e1dd") : WuxiaTheme.PaperMid,
            dangerBg ? new Color(WuxiaTheme.Vermilion, 0.55f) : new Color(WuxiaTheme.Bamboo, 0.30f),
            1, 4);
        sb.ContentMarginLeft = 5;
        sb.ContentMarginRight = 5;
        sb.ContentMarginTop = 1;
        sb.ContentMarginBottom = 1;
        chip.AddThemeStyleboxOverride("normal", sb);
        _statsRow.AddChild(chip);
    }

    private void RevealAbove(Control anchor)
    {
        ResetSize();
        Visible = true;
        Callable.From(() => PositionAboveAnchor(anchor)).CallDeferred();
    }

    private void PositionAboveAnchor(Control anchor)
    {
        if (!Visible || !IsInstanceValid(anchor)) return;
        ResetSize();
        var vp = GetViewportRect().Size;
        var rect = anchor.GetGlobalRect();
        var sz = Size;
        float x = rect.Position.X + rect.Size.X * 0.5f - sz.X * 0.5f;
        float y = rect.Position.Y - sz.Y - 10f;
        if (y < 12f) y = rect.Position.Y + rect.Size.Y + 10f;
        x = Math.Clamp(x, 12f, Math.Max(12f, vp.X - sz.X - 12f));
        y = Math.Clamp(y, 12f, Math.Max(12f, vp.Y - sz.Y - 12f));
        GlobalPosition = new Vector2(x, y);
    }

    private static (string Label, Color Bg, string Subtitle) ClassifySkill(SkillDef skill)
    {
        if (skill.IsToggle) return ("轻功身法", WuxiaTheme.Azure, "开关增益 · 持续提速");
        if (skill.IsBurst) return ("怒气爆发", WuxiaTheme.Vermilion, "满怒 100% 激荡");
        if (skill.Hotkey == "A") return ("门派普攻", WuxiaTheme.Celadon, "连续挥击");
        if (skill.AoeRadius > 0 && skill.RequiredJobTier >= 5) return ("宗师群攻", WuxiaTheme.Brass, $"范围 {skill.AoeRadius:0.#}m");
        if (skill.AoeRadius > 0) return ("群体武功", WuxiaTheme.Celadon, $"范围 {skill.AoeRadius:0.#}m");
        if (skill.Range >= 6.5) return ("突进绝学", WuxiaTheme.Azure, $"突进 {skill.Range:0.#}m");
        if (skill.Hits > 1) return ("连斩武功", WuxiaTheme.Brass, $"{skill.Hits} 段打击");
        return ("单体武功", WuxiaTheme.Brass, $"近战 {skill.Range:0.#}m");
    }
}
