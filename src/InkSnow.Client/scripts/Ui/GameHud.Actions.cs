using Godot;
using InkSnow.Client.Audio;
using InkSnow.Client.Ui.Modals;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui;

public sealed partial class GameHud
{
    private void BuildBottomLeftChat()
    {
        _chatCard = new PanelContainer { CustomMinimumSize = new Vector2(340, 178), MouseFilter = MouseFilterEnum.Stop };
        _chatCard.SetAnchorsPreset(LayoutPreset.BottomLeft);
        _chatCard.OffsetLeft = 12; _chatCard.OffsetBottom = -12; _chatCard.OffsetTop = -190;
        _chatCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperPanelStyle(10));
        AddChild(_chatCard);

        var vb = new VBoxContainer();
        vb.AddThemeConstantOverride("separation", 4);
        _chatCard.AddChild(vb);

        var tabs = new HBoxContainer();
        tabs.AddThemeConstantOverride("separation", 4);
        foreach (var (k, l) in new[] { ("world", "世"), ("party", "队"), ("guild", "帮"), ("combat", "战") })
        {
            var b = new Button { Text = l, CustomMinimumSize = new Vector2(28, 22) };
            b.AddThemeFontSizeOverride("font_size", 10);
            b.Pressed += () => { _chatTab = k; RefreshChat(); };
            tabs.AddChild(b);
        }
        tabs.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        var gmBtn = new Button { Text = "GM", CustomMinimumSize = new Vector2(32, 22) };
        gmBtn.AddThemeFontSizeOverride("font_size", 10);
        gmBtn.Pressed += () => OpenModal(new GmModal(_session));
        var colBtn = new Button { Text = "▾", CustomMinimumSize = new Vector2(24, 22) };
        colBtn.Pressed += () =>
        {
            _chatCollapsed = !_chatCollapsed;
            _chatScroll.Visible = !_chatCollapsed;
            colBtn.Text = _chatCollapsed ? "▴" : "▾";
            _chatCard.OffsetTop = _chatCollapsed ? -84 : -190;
        };
        tabs.AddChild(gmBtn); tabs.AddChild(colBtn);
        vb.AddChild(tabs);

        _chatScroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _chatLog = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _chatScroll.AddChild(_chatLog);
        vb.AddChild(_chatScroll);

        var inRow = new HBoxContainer();
        inRow.AddThemeConstantOverride("separation", 4);
        _chatInput = new LineEdit { PlaceholderText = "传音或 /gm 打开调试面板...", SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _chatInput.TextSubmitted += SendChat;
        var sendBtn = new Button { Text = "发送" };
        WuxiaTheme.StylePrimaryButton(sendBtn, WuxiaTheme.Vermilion);
        sendBtn.Pressed += () => SendChat(_chatInput.Text);
        inRow.AddChild(_chatInput); inRow.AddChild(sendBtn);
        vb.AddChild(inRow);
    }

    private void BuildBottomBar()
    {
        var dock = new PanelContainer { MouseFilter = MouseFilterEnum.Stop };
        dock.SetAnchorsPreset(LayoutPreset.CenterBottom);
        dock.OffsetLeft = -230; dock.OffsetRight = 230; dock.OffsetBottom = -12; dock.OffsetTop = -124;
        dock.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeLacquerPanelStyle(14));
        AddChild(dock);

        var vb = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        vb.AddThemeConstantOverride("separation", 6);
        dock.AddChild(vb);

        _skillRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _skillRow.AddThemeConstantOverride("separation", 6);
        _utilRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _utilRow.AddThemeConstantOverride("separation", 6);
        vb.AddChild(_skillRow);
        vb.AddChild(_utilRow);
    }

    private void BuildBottomRightNav()
    {
        var navBox = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        navBox.SetAnchorsPreset(LayoutPreset.BottomRight);
        navBox.OffsetRight = -14; navBox.OffsetBottom = -12; navBox.OffsetLeft = -540; navBox.OffsetTop = -92;
        navBox.Alignment = BoxContainer.AlignmentMode.End;
        navBox.AddThemeConstantOverride("separation", 6);
        AddChild(navBox);

        var row1 = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        row1.AddThemeConstantOverride("separation", 4);
        foreach (var (lbl, act) in new (string, Action)[]
        {
            ("背包(B)", () => OpenModal(new CharacterAndBagModal(_session))),
            ("百炼", () => OpenModal(new ForgeModal(_session))),
            ("武功(J)", () => OpenModal(new SkillsModal(_session))),
            ("气功(K)", () => OpenModal(new QigongModal(_session))),
            ("巅峰(P)", () => OpenModal(new ParagonModal(_session))),
            ("任务(L)", () => OpenModal(new QuestModal(_session, _world.NavigateToNpc))),
            ("舆图(M)", OpenWorldMapModal),
        })
        {
            var b = new Button { Text = lbl };
            b.AddThemeFontSizeOverride("font_size", 11);
            var sb = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, WuxiaTheme.Bamboo, 1, 6);
            sb.ContentMarginLeft = 8; sb.ContentMarginRight = 8;
            b.AddThemeStyleboxOverride("normal", sb);
            b.Pressed += act;
            row1.AddChild(b);
        }

        var row2 = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        row2.AddThemeConstantOverride("separation", 4);
        foreach (var (lbl, act) in new (string, Action)[]
        {
            ("组队(T)", () => OpenModal(new PartyModal(_session))),
            ("社交", () => OpenModal(new SocialModal(_session))),
            ("风云", () => OpenModal(new EndgameModal(_session))),
            ("摆摊", () => OpenModal(new StallModal(_session))),
            ("退", _onLeaveWorld),
        })
        {
            var b = new Button { Text = lbl };
            b.AddThemeFontSizeOverride("font_size", 11);
            var sb = WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, WuxiaTheme.Bamboo, 1, 6);
            sb.ContentMarginLeft = 8; sb.ContentMarginRight = 8;
            b.AddThemeStyleboxOverride("normal", sb);
            b.Pressed += act;
            row2.AddChild(b);
        }
        navBox.AddChild(row1);
        navBox.AddChild(row2);
    }

    private void AddSkillSlot(string keyLabel, string? skillId)
    {
        var btn = new Button
        {
            CustomMinimumSize = new Vector2(68, 52),
            Disabled = string.IsNullOrEmpty(skillId),
            TooltipText = !string.IsNullOrEmpty(skillId) && GameDataCatalog.Shared.Skills.TryGetValue(skillId, out var def)
                ? $"{def.Name}\n{def.Description}" : "空武功槽位（按 J 装配）",
        };
        if (string.IsNullOrEmpty(skillId))
        {
            btn.AddThemeStyleboxOverride("disabled", WuxiaTheme.MakePaperButtonStyle(new Color(0.08f, 0.11f, 0.13f, 0.78f), new Color(0.85f, 0.7f, 0.42f, 0.30f), 1, 8));
        }
        else
        {
            btn.Icon = IsoAssetRegistry.Shared.GetSkillIcon(skillId);
            btn.ExpandIcon = true;
            btn.Pressed += () => _world.CastSkill(skillId);
        }
        var keyLbl = new Label { Text = keyLabel, Position = new Vector2(4, 2) };
        keyLbl.AddThemeFontSizeOverride("font_size", 9);
        keyLbl.AddThemeColorOverride("font_color", WuxiaTheme.GoldSoft);
        keyLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        keyLbl.AddThemeConstantOverride("outline_size", 2);
        btn.AddChild(keyLbl);

        var cdLbl = new Label { Visible = false, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center };
        cdLbl.SetAnchorsPreset(LayoutPreset.FullRect);
        cdLbl.AddThemeFontSizeOverride("font_size", 12);
        cdLbl.AddThemeColorOverride("font_color", Color.FromHtml("#fff8e2"));
        cdLbl.AddThemeColorOverride("font_outline_color", Colors.Black);
        cdLbl.AddThemeConstantOverride("outline_size", 3);
        btn.AddChild(cdLbl);

        _skillRow.AddChild(btn);
        if (!string.IsNullOrEmpty(skillId)) _skillButtons.Add((skillId, btn, cdLbl));
    }

    private void AddUtilButton(string key, string label, Action onClick, bool active)
    {
        var b = new Button { Text = $"{key}\n{label}", CustomMinimumSize = new Vector2(56, 44) };
        b.AddThemeFontSizeOverride("font_size", 10);
        if (active) WuxiaTheme.StyleGoldButton(b);
        else WuxiaTheme.StyleLacquerButton(b);
        b.Pressed += onClick;
        _utilRow.AddChild(b);
    }

    private void AddPotionSlot(string key, string itemId, int count, Color textCol, Action onClick)
    {
        var b = new Button
        {
            Text = $"{key}×{count}",
            Icon = IsoAssetRegistry.Shared.GetItemIcon(itemId, "consumable"),
            ExpandIcon = true,
            CustomMinimumSize = new Vector2(68, 44),
        };
        b.AddThemeFontSizeOverride("font_size", 11);
        WuxiaTheme.StyleLacquerButton(b);
        b.AddThemeColorOverride("font_color", textCol);
        b.Pressed += onClick;
        _utilRow.AddChild(b);
    }

    private void UsePotionById(string itemId)
    {
        var s = _session.Self.Value;
        if (s is null) return;
        var pItem = s.Inventory.FirstOrDefault(x => x.ItemId == itemId);
        if (pItem is null) { PushToast("error", "背包中暂无此丹药"); return; }
        AudioManager.Instance?.PlaySfx("heal.ogg");
        _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = pItem.Uid, Quantity = 1 });
    }

    private void SendChat(string text)
    {
        var t = (text ?? "").Trim();
        _chatInput.Text = "";
        _chatInput.ReleaseFocus();
        if (string.IsNullOrEmpty(t)) return;
        if (t.Equals("/gm", StringComparison.OrdinalIgnoreCase)) { OpenModal(new GmModal(_session)); return; }
        if (t.StartsWith("/w ", StringComparison.OrdinalIgnoreCase))
        {
            var sp = t[3..].Split(' ', 2, StringSplitOptions.RemoveEmptyEntries);
            if (sp.Length == 2) _session.Send(PacketType.ChatSend, new ChatSendPacket { Channel = ChatChannel.Whisper, RecipientName = sp[0], Content = sp[1] });
            return;
        }
        if (t.StartsWith('/')) { _session.Send(PacketType.GmCommand, new GmCommandPacket { Command = t }); return; }
        var ch = _chatTab == "combat" ? ChatChannel.World : GameEnumExtensions.ParseWireOrDefault(_chatTab, ChatChannel.World);
        _session.Send(PacketType.ChatSend, new ChatSendPacket { Channel = ch, Content = t });
    }

    private void RefreshChat()
    {
        foreach (var c in _chatLog.GetChildren()) c.QueueFree();
        if (_chatTab == "combat")
        {
            foreach (var line in _combatLogs.TakeLast(24))
            {
                var l = new Label { Text = line, AutowrapMode = TextServer.AutowrapMode.Word };
                l.AddThemeFontSizeOverride("font_size", 11);
                l.AddThemeColorOverride("font_color", Color.FromHtml("#7c4d0e"));
                _chatLog.AddChild(l);
            }
            return;
        }
        foreach (var m in _chatHistory.Where(x => _chatTab == "world" || x.Channel == GameEnumExtensions.ParseWireOrDefault(_chatTab, ChatChannel.World)).TakeLast(24))
        {
            var l = new Label { Text = $"[{m.Channel.ToWireName()}] {m.SenderName}: {m.Content}", AutowrapMode = TextServer.AutowrapMode.Word };
            l.AddThemeFontSizeOverride("font_size", 11);
            l.AddThemeColorOverride("font_color", m.Channel == ChatChannel.Whisper ? Color.FromHtml("#9e315c") : Color.FromHtml("#261e16"));
            _chatLog.AddChild(l);
        }
    }

    public override void _UnhandledKeyInput(InputEvent @event)
    {
        if (@event is not InputEventKey ek || !ek.Pressed || ek.Echo) return;
        if (GetViewport().GuiGetFocusOwner() is LineEdit or TextEdit) return;
        var s = _session.Self.Value;
        switch (ek.Keycode)
        {
            case Key.Tab: _world.CycleTabTarget(); GetViewport().SetInputAsHandled(); break;
            case Key.Escape:
                if (_activeModal is not null) { _activeModal.QueueFree(); _activeModal = null; }
                else _world.ClearTargetAndActions();
                break;
            case Key.B: OpenModal(new CharacterAndBagModal(_session)); break;
            case Key.J: OpenModal(new SkillsModal(_session)); break;
            case Key.K: OpenModal(new QigongModal(_session)); break;
            case Key.P: OpenModal(new ParagonModal(_session)); break;
            case Key.L: OpenModal(new QuestModal(_session, _world.NavigateToNpc)); break;
            case Key.M: OpenWorldMapModal(); break;
            case Key.T: OpenModal(new PartyModal(_session)); break;
            case Key.F12: OpenModal(new GmModal(_session)); break;
            case Key.Key1 or Key.Key2 or Key.Key3 or Key.Key4 or Key.Key5:
                int slot = (int)(ek.Keycode - Key.Key1);
                var skId = s?.Hotbar.Slots.ElementAtOrDefault(slot);
                if (!string.IsNullOrEmpty(skId)) _world.CastSkill(skId);
                break;
            case Key.R:
                if (s is not null && GameDataCatalog.Shared.GetBurstSkillForSect(s.Sect) is { } bId)
                    _world.CastSkill(bId);
                break;
            case Key.Q:
                _session.Send(PacketType.ToggleQinggong, new BoolTogglePacket { Enabled = !(s?.IsQinggongActive ?? false) });
                break;
            case Key.Z:
                _session.Send(PacketType.ToggleMeditate, new BoolTogglePacket { Enabled = !(s?.IsMeditating ?? false) });
                break;
            case Key.N:
                _session.Send(PacketType.ToggleDance, new BoolTogglePacket { Enabled = !(s?.IsDancing ?? false) });
                break;
            case Key.X:
                _world.CancelMovementForRecall();
                _session.SendEmpty(PacketType.StartRecall);
                break;
            case Key.C:
                UsePotionById(s?.Hotbar.MpPotionItemId ?? ItemIds.MpPotionSmall);
                break;
            case Key.V:
                UsePotionById(s?.Hotbar.HpPotionItemId ?? ItemIds.HpPotionSmall);
                break;
            case Key.E or Key.Space:
                _world.PickupNearestLoot();
                break;
            case Key.F:
                _world.InteractOrBasicAttack();
                break;
        }
    }
}
