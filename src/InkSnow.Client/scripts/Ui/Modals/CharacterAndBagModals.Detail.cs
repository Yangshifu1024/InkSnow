using Godot;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class CharacterAndBagModal
{
    private void ShowEmptyDetailHint()
    {
        foreach (var c in _detailBox.GetChildren()) c.QueueFree();
        var hint = new Label
        {
            Text = "悬停查看物品详情 · 单击钉住操作 · 双击直接穿戴或使用",
            AutowrapMode = TextServer.AutowrapMode.Word,
        };
        hint.AddThemeFontSizeOverride("font_size", 12);
        hint.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
        _detailBox.AddChild(hint);
    }

    private void RefreshDetail(PlayerSelfSnapshot s, ItemInstance it, bool pinned)
    {
        foreach (var c in _detailBox.GetChildren()) c.QueueFree();
        var cat = GameDataCatalog.Shared;
        var tpl = cat.Items.GetValueOrDefault(it.ItemId);
        var name = cat.GetItemDisplayName(it.ItemId, s.Faction);
        var rarityKey = it.Rarity.ToWireName();
        var rarityLabel = cat.RarityLabels.GetValueOrDefault(rarityKey, rarityKey);

        // 顶部：图标 + 名称 + 品质印章 + 钉住提示
        var head = new HBoxContainer();
        head.AddThemeConstantOverride("separation", 8);
        var icon = new TextureRect
        {
            Texture = IsoAssetRegistry.Shared.GetItemIcon(it.ItemId, it.SlotType.ToWireName(), s.Faction),
            CustomMinimumSize = new Vector2(36, 36),
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
        };
        head.AddChild(icon);

        var titleCol = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        titleCol.AddThemeConstantOverride("separation", 1);
        var titleLbl = new Label { Text = $"{name}{(it.EnhanceLevel > 0 ? $" +{it.EnhanceLevel}" : "")}" };
        titleLbl.AddThemeFontOverride("font", WuxiaTheme.CreateChineseFont(true));
        titleLbl.AddThemeFontSizeOverride("font_size", 14);
        titleLbl.AddThemeColorOverride("font_color", WuxiaTheme.RarityColor(rarityKey));
        titleCol.AddChild(titleLbl);

        var metaParts = new List<string> { rarityLabel };
        if (tpl is not null)
        {
            if (tpl.LevelReq > 1) metaParts.Add($"需求 Lv.{tpl.LevelReq}");
            if (!string.IsNullOrEmpty(tpl.SectReq))
                metaParts.Add($"限{cat.SectLabels.GetValueOrDefault(tpl.SectReq, tpl.SectReq)}");
        }
        if (pinned) metaParts.Add("已钉住");
        var metaLbl = new Label { Text = string.Join(" · ", metaParts) };
        metaLbl.AddThemeFontSizeOverride("font_size", 10);
        var unusable = tpl is not null ? ItemComparisonHelper.GetUnusableReason(tpl, s.Sect, s.Level) : null;
        metaLbl.AddThemeColorOverride("font_color", unusable is not null ? WuxiaTheme.Vermilion : WuxiaTheme.InkMuted);
        titleCol.AddChild(metaLbl);
        head.AddChild(titleCol);
        _detailBox.AddChild(head);

        if (unusable is not null && it.EquippedSlot is null)
        {
            var warnLbl = new Label { Text = $"⚠ 无法使用/穿戴：{unusable}" };
            warnLbl.AddThemeFontSizeOverride("font_size", 11);
            warnLbl.AddThemeColorOverride("font_color", WuxiaTheme.Vermilion);
            _detailBox.AddChild(warnLbl);
        }

        // 基础属性行
        if (tpl is not null)
        {
            var baseStats = new List<string>();
            if (tpl.AtkMin.HasValue || tpl.AtkMax.HasValue) baseStats.Add($"攻击 {tpl.AtkMin:0}~{tpl.AtkMax:0}");
            if (tpl.Def is > 0) baseStats.Add($"防御 +{tpl.Def:0}");
            if (tpl.HpBonus is > 0) baseStats.Add($"气血 +{tpl.HpBonus:0}");
            if (tpl.MpBonus is > 0) baseStats.Add($"内力 +{tpl.MpBonus:0}");
            if (tpl.HitBonus is > 0) baseStats.Add($"命中 +{tpl.HitBonus:0}");
            if (tpl.DodgeBonus is > 0) baseStats.Add($"闪避 +{tpl.DodgeBonus:0}");
            if (tpl.CritRateBonus is > 0) baseStats.Add($"会心 +{tpl.CritRateBonus:0.#}%");
            if (tpl.MoveSpeedPct is > 0) baseStats.Add($"移速 +{tpl.MoveSpeedPct:0.#}%");
            if (tpl.DamageReductionPct is > 0) baseStats.Add($"减伤 +{tpl.DamageReductionPct:0.#}%");
            if (tpl.HealHp is > 0) baseStats.Add($"回血 +{tpl.HealHp}");
            if (tpl.HealMp is > 0) baseStats.Add($"回蓝 +{tpl.HealMp}");
            if (baseStats.Count > 0)
            {
                var bsLbl = new Label { Text = string.Join("  ", baseStats), AutowrapMode = TextServer.AutowrapMode.Word };
                bsLbl.AddThemeFontSizeOverride("font_size", 11);
                bsLbl.AddThemeColorOverride("font_color", WuxiaTheme.Ink);
                _detailBox.AddChild(bsLbl);
            }

            if (tpl.PoolCapacity is > 0 && (tpl.ConsumableEffect is "hp_pool" or "mp_pool"))
            {
                int cap = tpl.PoolCapacity.Value;
                int rem = Math.Clamp(it.PoolRemaining ?? cap, 0, cap);
                var pLbl = new Label { Text = $"药池余量：{rem:N0} / {cap:N0}" };
                pLbl.AddThemeFontSizeOverride("font_size", 11);
                pLbl.AddThemeColorOverride("font_color", tpl.ConsumableEffect == "hp_pool" ? WuxiaTheme.Vermilion : WuxiaTheme.Azure);
                _detailBox.AddChild(pLbl);
            }
        }

        // 附加词条
        if (it.Affixes.Count > 0)
        {
            var afLbl = new Label { Text = "词条：" + string.Join("、", it.Affixes.Select(FormatAffix)), AutowrapMode = TextServer.AutowrapMode.Word };
            afLbl.AddThemeFontSizeOverride("font_size", 11);
            afLbl.AddThemeColorOverride("font_color", WuxiaTheme.CeladonDeep);
            _detailBox.AddChild(afLbl);
        }

        // 绝世专属词条
        if (!string.IsNullOrEmpty(it.LegendaryAffixId) && cat.LegendaryAffixes.TryGetValue(it.LegendaryAffixId, out var leg))
        {
            var legPanel = new PanelContainer();
            var ls = WuxiaTheme.MakePaperButtonStyle(new Color(0.95f, 0.88f, 0.70f, 0.85f), WuxiaTheme.Brass, 1, 6);
            ls.ContentMarginLeft = 6; ls.ContentMarginRight = 6; ls.ContentMarginTop = 3; ls.ContentMarginBottom = 3;
            legPanel.AddThemeStyleboxOverride("panel", ls);
            var legLbl = new Label { Text = $"绝世专属 · {leg.Name}：{leg.Description}", AutowrapMode = TextServer.AutowrapMode.Word };
            legLbl.AddThemeFontSizeOverride("font_size", 10);
            legLbl.AddThemeColorOverride("font_color", WuxiaTheme.BambooDark);
            legPanel.AddChild(legLbl);
            _detailBox.AddChild(legPanel);
        }

        // 同部位装备对比卡（评分差与红绿差值胶囊）
        if (it.EquippedSlot is null && it.SlotType.IsEquipment() && tpl is not null && ItemComparisonHelper.GetUnusableSectReason(tpl, s.Sect) is null)
        {
            var slotKey = it.SlotType.ToWireName();
            if (s.Equipped.TryGetValue(slotKey, out var curEq))
            {
                var cmp = ItemComparisonHelper.CompareEquipment(it, curEq);
                var cmpPanel = new PanelContainer();
                var cs = WuxiaTheme.MakePaperButtonStyle(Color.FromHtml("#e5f1f6"), new Color(WuxiaTheme.Azure, 0.45f), 1, 6);
                cs.ContentMarginLeft = 6; cs.ContentMarginRight = 6; cs.ContentMarginTop = 4; cs.ContentMarginBottom = 4;
                cmpPanel.AddThemeStyleboxOverride("panel", cs);
                var cvb = new VBoxContainer();
                cvb.AddThemeConstantOverride("separation", 3);

                var cHead = new HBoxContainer();
                var curName = cat.GetItemDisplayName(curEq.ItemId, s.Faction);
                var chLbl = new Label { Text = $"对比已穿戴：{curName}", SizeFlagsHorizontal = SizeFlags.ExpandFill };
                chLbl.AddThemeFontSizeOverride("font_size", 10);
                chLbl.AddThemeColorOverride("font_color", Color.FromHtml("#1a566e"));
                cHead.AddChild(chLbl);

                var scoreText = cmp.Verdict switch
                {
                    ItemComparisonHelper.CompareVerdict.Better => $"评分 +{cmp.ScoreDiff:0.#}",
                    ItemComparisonHelper.CompareVerdict.Worse => $"评分 {cmp.ScoreDiff:0.#}",
                    _ => "评分持平",
                };
                var scoreColor = cmp.Verdict switch
                {
                    ItemComparisonHelper.CompareVerdict.Better => Color.FromHtml("#1a6247"),
                    ItemComparisonHelper.CompareVerdict.Worse => Color.FromHtml("#9e261a"),
                    _ => WuxiaTheme.InkMuted,
                };
                var scoreLbl = new Label { Text = scoreText };
                scoreLbl.AddThemeFontSizeOverride("font_size", 10);
                scoreLbl.AddThemeColorOverride("font_color", scoreColor);
                cHead.AddChild(scoreLbl);
                cvb.AddChild(cHead);

                var flow = new HFlowContainer();
                flow.AddThemeConstantOverride("h_separation", 4);
                flow.AddThemeConstantOverride("v_separation", 3);
                if (cmp.Deltas.Count == 0)
                {
                    var same = new Label { Text = "原始属性完全一致" };
                    same.AddThemeFontSizeOverride("font_size", 10);
                    same.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
                    flow.AddChild(same);
                }
                else
                {
                    foreach (var d in cmp.Deltas)
                    {
                        var chip = new Label { Text = $"{d.Label} {(d.Delta > 0 ? "+" : "")}{d.Delta:0.#}{d.Suffix}" };
                        chip.AddThemeFontSizeOverride("font_size", 10);
                        chip.AddThemeColorOverride("font_color", d.Delta > 0 ? Color.FromHtml("#1a6247") : Color.FromHtml("#9e261a"));
                        var ds = WuxiaTheme.MakePaperButtonStyle(d.Delta > 0 ? Color.FromHtml("#d5ece1") : Color.FromHtml("#f8dad6"), Colors.Transparent, 0, 4);
                        ds.ContentMarginLeft = 5; ds.ContentMarginRight = 5; ds.ContentMarginTop = 1; ds.ContentMarginBottom = 1;
                        chip.AddThemeStyleboxOverride("normal", ds);
                        flow.AddChild(chip);
                    }
                }
                cvb.AddChild(flow);
                cmpPanel.AddChild(cvb);
                _detailBox.AddChild(cmpPanel);
            }
        }

        if (!string.IsNullOrEmpty(tpl?.Description))
        {
            var desc = new Label { Text = tpl.Description, AutowrapMode = TextServer.AutowrapMode.Word };
            desc.AddThemeFontSizeOverride("font_size", 11);
            desc.AddThemeColorOverride("font_color", WuxiaTheme.InkMuted);
            _detailBox.AddChild(desc);
        }

        // 操作按钮栏
        var actions = new HBoxContainer();
        actions.AddThemeConstantOverride("separation", 6);
        if (it.EquippedSlot is null)
        {
            if (it.SlotType.IsEquipment())
            {
                var eqBtn = new Button { Text = "穿戴" };
                eqBtn.AddThemeFontSizeOverride("font_size", 11);
                WuxiaTheme.StylePrimaryButton(eqBtn);
                eqBtn.Pressed += () => _session.Send(PacketType.EquipItem, new StringIdPacket { Id = it.Uid });
                actions.AddChild(eqBtn);
            }
            if (it.SlotType == ItemCategory.Consumable)
            {
                var useBtn = new Button { Text = "使用" };
                useBtn.AddThemeFontSizeOverride("font_size", 11);
                WuxiaTheme.StylePrimaryButton(useBtn);
                useBtn.Pressed += () => _session.Send(PacketType.UseItem, new UseItemPacket { ItemUid = it.Uid, Quantity = 1 });
                actions.AddChild(useBtn);
            }
            long sellTotal = GameFormulas.ComputeItemUnitSellPrice(it) * it.Quantity;
            var sellBtn = new Button { Text = $"出售 ({sellTotal:N0} 两)" };
            sellBtn.AddThemeFontSizeOverride("font_size", 11);
            sellBtn.Disabled = it.Locked;
            sellBtn.Pressed += () => _session.Send(PacketType.SellItem, new SellItemPacket { ItemUid = it.Uid, Quantity = it.Quantity });
            actions.AddChild(sellBtn);
        }
        else
        {
            var unBtn = new Button { Text = "卸下" };
            unBtn.AddThemeFontSizeOverride("font_size", 11);
            unBtn.Pressed += () => _session.Send(PacketType.UnequipItem, new StringIdPacket { Id = it.EquippedSlot.Value.ToWireName() });
            actions.AddChild(unBtn);
        }
        var lockBtn = new Button { Text = it.Locked ? "解锁" : "锁定" };
        lockBtn.AddThemeFontSizeOverride("font_size", 11);
        lockBtn.Pressed += () => _session.Send(PacketType.ToggleLockItem, new StringIdPacket { Id = it.Uid });
        actions.AddChild(lockBtn);
        _detailBox.AddChild(actions);
    }
}
