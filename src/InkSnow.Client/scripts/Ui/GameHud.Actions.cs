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
        _chatCard = new PanelContainer { CustomMinimumSize = new Vector2(332, 178), MouseFilter = MouseFilterEnum.Stop };
        _chatCard.SetAnchorsPreset(LayoutPreset.BottomLeft);
        _chatCard.OffsetLeft = 12; _chatCard.OffsetBottom = -12; _chatCard.OffsetTop = -190;
        _chatCard.AddThemeStyleboxOverride("panel", WuxiaTheme.MakeHudGlassPanelStyle(10));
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
            b.Pressed += () => { _chatTab = k; UpdateChatTabHighlight(); RefreshChat(); };
            _chatTabBtns[k] = b;
            tabs.AddChild(b);
        }
        UpdateChatTabHighlight();
        tabs.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });
        var gmBtn = new Button { Text = "GM", CustomMinimumSize = new Vector2(32, 22) };
        gmBtn.AddThemeFontSizeOverride("font_size", 10);
        WuxiaTheme.StyleLacquerButton(gmBtn);
        gmBtn.Pressed += () => OpenModal(new GmModal(_session));
        var colBtn = new Button { Text = "▾", CustomMinimumSize = new Vector2(24, 22) };
        WuxiaTheme.StyleLacquerButton(colBtn);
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
        for (int i = 0; i < _chatSlots.Length; i++)
        {
            var l = new Label { AutowrapMode = TextServer.AutowrapMode.Word, Visible = false };
            l.AddThemeFontSizeOverride("font_size", 11);
            _chatSlots[i] = l;
            _chatLog.AddChild(l);
        }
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

        // 一次性创建持久化动作条槽位，后续 RefreshSelf 仅做差量更新（0 QueueFree、0 new Button）
        for (int i = 0; i < 5; i++)
            _skillSlots.Add(CreateSkillSlot((i + 1).ToString()));

        _meditateSlot = CreateUtilSlot("Z", "打坐", () =>
            _session.Send(PacketType.ToggleMeditate, new BoolTogglePacket { Enabled = !(_session.Self.Value?.IsMeditating ?? false) }));
        _recallSlot = CreateUtilSlot("X", "回城", () =>
            { _world.CancelMovementForRecall(); _session.SendEmpty(PacketType.StartRecall); });
        _mpPotionSlot = CreatePotionSlot("C", Color.FromHtml("#9de1f5"), () =>
            UsePotionById(!string.IsNullOrEmpty(_session.Self.Value?.Hotbar.MpPotionItemId) ? _session.Self.Value!.Hotbar.MpPotionItemId! : ItemIds.MpPotionSmall));
        _hpPotionSlot = CreatePotionSlot("V", Color.FromHtml("#f8b4aa"), () =>
            UsePotionById(!string.IsNullOrEmpty(_session.Self.Value?.Hotbar.HpPotionItemId) ? _session.Self.Value!.Hotbar.HpPotionItemId! : ItemIds.HpPotionSmall));
        _utilRow.AddChild(new VSeparator());
        _qinggongSlot = CreateUtilSlot("Q", "轻功", () =>
            _session.Send(PacketType.ToggleQinggong, new BoolTogglePacket { Enabled = !(_session.Self.Value?.IsQinggongActive ?? false) }));
        _pickupSlot = CreateUtilSlot("E", "拾取", _world.PickupNearestLoot);
    }

    private void BuildBottomRightNav()
    {
        var navBox = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        navBox.SetAnchorsPreset(LayoutPreset.BottomRight);
        navBox.OffsetRight = -12; navBox.OffsetBottom = -12; navBox.OffsetLeft = -420; navBox.OffsetTop = -84;
        navBox.Alignment = BoxContainer.AlignmentMode.End;
        navBox.AddThemeConstantOverride("separation", 4);
        AddChild(navBox);

        var row1 = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        row1.AddThemeConstantOverride("separation", 3);
        foreach (var (lbl, act) in new (string, Action)[]
        {
            ("包(B)", () => OpenModal(new CharacterAndBagModal(_session))),
            ("百炼", () => OpenModal(new ForgeModal(_session))),
            ("武(J)", () => OpenModal(new SkillsModal(_session))),
            ("气(K)", () => OpenModal(new QigongModal(_session))),
            ("巅(P)", () => OpenModal(new ParagonModal(_session))),
            ("任(L)", () => OpenModal(new QuestModal(_session, _world.NavigateToNpc))),
            ("图(M)", OpenWorldMapModal),
        })
        {
            var b = new Button { Text = lbl };
            b.AddThemeFontSizeOverride("font_size", 11);
            WuxiaTheme.StyleLacquerButton(b);
            b.Pressed += act;
            row1.AddChild(b);
        }

        var row2 = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        row2.AddThemeConstantOverride("separation", 3);
        foreach (var (lbl, act) in new (string, Action)[]
        {
            ("队(T)", () => OpenModal(new PartyModal(_session))),
            ("社交", () => OpenModal(new SocialModal(_session))),
            ("风云", () => OpenModal(new EndgameModal(_session))),
            ("摆摊", () => OpenModal(new StallModal(_session))),
            ("退", _onLeaveWorld),
        })
        {
            var b = new Button { Text = lbl };
            b.AddThemeFontSizeOverride("font_size", 11);
            WuxiaTheme.StyleLacquerButton(b);
            b.Pressed += act;
            row2.AddChild(b);
        }
        navBox.AddChild(row1);
        navBox.AddChild(row2);
    }

    private SkillSlotView CreateSkillSlot(string keyLabel)
    {
        var btn = new Button
        {
            CustomMinimumSize = new Vector2(68, 52),
            Disabled = true,
            ExpandIcon = true,
            TooltipText = "空武功槽位（按 J 装配）",
        };
        _emptySkillDisabledStyle ??= WuxiaTheme.MakePaperButtonStyle(new Color(0.08f, 0.11f, 0.13f, 0.78f), new Color(0.85f, 0.7f, 0.42f, 0.30f), 1, 8);
        btn.AddThemeStyleboxOverride("disabled", _emptySkillDisabledStyle);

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

        var slot = new SkillSlotView { Btn = btn, CdLbl = cdLbl };
        btn.Pressed += () => { if (!string.IsNullOrEmpty(slot.BoundSkillId)) _world.CastSkill(slot.BoundSkillId); };
        _skillRow.AddChild(btn);
        return slot;
    }

    private static void UpdateSkillSlot(SkillSlotView slot, string? skillId)
    {
        if (skillId == slot.BoundSkillId) return;
        slot.BoundSkillId = skillId;
        slot.LastOnCd = false;
        slot.LastCdText = null;
        slot.CdLbl.Visible = false;
        slot.Btn.Modulate = Colors.White;

        if (string.IsNullOrEmpty(skillId))
        {
            slot.Btn.Disabled = true;
            slot.Btn.Icon = null;
            slot.Btn.TooltipText = "空武功槽位（按 J 装配）";
        }
        else
        {
            slot.Btn.Disabled = false;
            slot.Btn.Icon = IsoAssetRegistry.Shared.GetSkillIcon(skillId);
            slot.Btn.TooltipText = GameDataCatalog.Shared.Skills.TryGetValue(skillId, out var def)
                ? $"{def.Name}\n{def.Description}" : skillId;
        }
    }

    private UtilSlotView CreateUtilSlot(string key, string label, Action onClick)
    {
        var b = new Button { Text = $"{key}\n{label}", CustomMinimumSize = new Vector2(56, 44) };
        b.AddThemeFontSizeOverride("font_size", 10);
        WuxiaTheme.StyleLacquerButton(b);
        b.Pressed += onClick;
        _utilRow.AddChild(b);
        return new UtilSlotView { Btn = b };
    }

    private static void UpdateUtilSlot(UtilSlotView slot, bool active)
    {
        if (slot.Initialized && slot.LastActive == active) return;
        slot.Initialized = true;
        slot.LastActive = active;
        if (active) WuxiaTheme.StyleGoldButton(slot.Btn);
        else WuxiaTheme.StyleLacquerButton(slot.Btn);
    }

    private PotionSlotView CreatePotionSlot(string key, Color textCol, Action onClick)
    {
        var b = new Button
        {
            Text = $"{key}×0",
            ExpandIcon = true,
            CustomMinimumSize = new Vector2(68, 44),
        };
        b.AddThemeFontSizeOverride("font_size", 11);
        WuxiaTheme.StyleLacquerButton(b);
        b.AddThemeColorOverride("font_color", textCol);
        b.Pressed += onClick;
        _utilRow.AddChild(b);
        return new PotionSlotView { Btn = b, KeyLabel = key };
    }

    private static void UpdatePotionSlot(PotionSlotView slot, string itemId, int count)
    {
        if (itemId != slot.LastItemId)
        {
            slot.LastItemId = itemId;
            slot.Btn.Icon = IsoAssetRegistry.Shared.GetItemIcon(itemId, "consumable");
        }
        if (count != slot.LastCount)
        {
            slot.LastCount = count;
            slot.Btn.Text = $"{slot.KeyLabel}×{count}";
        }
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

    private static readonly Color ChatCombatColor = Color.FromHtml("#f2cf82");
    private static readonly Color ChatWhisperColor = Color.FromHtml("#f48fb1");
    private static readonly Color ChatNormalColor = Color.FromHtml("#f4ede0");

    private void UpdateChatTabHighlight()
    {
        foreach (var (k, b) in _chatTabBtns)
        {
            if (k == _chatTab) WuxiaTheme.StylePrimaryButton(b, WuxiaTheme.Vermilion);
            else WuxiaTheme.StyleLacquerButton(b);
        }
    }

    private void RefreshChat()
    {
        int idx = 0;
        if (_chatTab == "combat")
        {
            int start = Math.Max(0, _combatLogs.Count - _chatSlots.Length);
            for (int i = start; i < _combatLogs.Count && idx < _chatSlots.Length; i++, idx++)
            {
                var l = _chatSlots[idx];
                var txt = _combatLogs[i];
                if (l.Text != txt) l.Text = txt;
                l.AddThemeColorOverride("font_color", ChatCombatColor);
                if (!l.Visible) l.Visible = true;
            }
        }
        else
        {
            bool isWorld = _chatTab == "world";
            var filterCh = GameEnumExtensions.ParseWireOrDefault(_chatTab, ChatChannel.World);
            int collected = 0;
            int startScan = _chatHistory.Count - 1;
            int matchCount = 0;
            for (int i = startScan; i >= 0 && matchCount < _chatSlots.Length; i--)
                if (isWorld || _chatHistory[i].Channel == filterCh) matchCount++;

            int skipped = 0;
            int totalMatches = 0;
            for (int i = 0; i < _chatHistory.Count; i++)
                if (isWorld || _chatHistory[i].Channel == filterCh) totalMatches++;
            int skipCount = Math.Max(0, totalMatches - matchCount);

            for (int i = 0; i < _chatHistory.Count && collected < _chatSlots.Length; i++)
            {
                var m = _chatHistory[i];
                if (!isWorld && m.Channel != filterCh) continue;
                if (skipped < skipCount) { skipped++; continue; }
                var l = _chatSlots[collected++];
                var txt = $"[{m.Channel.ToWireName()}] {m.SenderName}: {m.Content}";
                if (l.Text != txt) l.Text = txt;
                l.AddThemeColorOverride("font_color", m.Channel == ChatChannel.Whisper ? ChatWhisperColor : ChatNormalColor);
                if (!l.Visible) l.Visible = true;
            }
            idx = collected;
        }
        for (int i = idx; i < _chatSlots.Length; i++)
            if (_chatSlots[i].Visible) _chatSlots[i].Visible = false;
        CallDeferred(nameof(ScrollChatToBottom));
    }

    private void ScrollChatToBottom()
    {
        if (IsInstanceValid(_chatScroll))
            _chatScroll.ScrollVertical = int.MaxValue;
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
