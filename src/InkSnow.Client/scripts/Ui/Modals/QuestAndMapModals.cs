using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class QuestModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private readonly Action<string> _onNavigateNpc;
    private VBoxContainer _list = null!;
    private readonly Dictionary<string, Button> _tabBtns = new(StringComparer.Ordinal);
    private string _tab = "current";
    private string? _confirmAbandonId;
    private int? _lastQuestHash;

    private static string StatusToCn(QuestStatus st) => st switch
    {
        QuestStatus.Available => "可接取",
        QuestStatus.Active => "进行中",
        QuestStatus.Ready => "可交付",
        QuestStatus.Completed => "已完结",
        _ => "进行中",
    };

    public QuestModal(GameClientSession session, Action<string> onNavigateNpc)
        : base("江湖任务卷宗", "任", new Vector2(740, 520))
    {
        _session = session;
        _onNavigateNpc = onNavigateNpc;
    }

    public override void _Ready()
    {
        var tabRow = new HBoxContainer();
        tabRow.AddThemeConstantOverride("separation", 6);
        foreach (var (key, label) in new[] { ("current", "当前地图"), ("all", "全部"), ("main", "主线"), ("transfer", "转职"), ("bounty", "悬赏") })
        {
            var b = new Button { Text = label };
            b.AddThemeFontSizeOverride("font_size", 11);
            b.Pressed += () => { _tab = key; _confirmAbandonId = null; RefreshTabHighlight(); Refresh(); };
            _tabBtns[key] = b;
            tabRow.AddChild(b);
        }
        RefreshTabHighlight();
        Body.AddChild(tabRow);

        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _list.AddThemeConstantOverride("separation", 6);
        scroll.AddChild(_list);
        Body.AddChild(scroll);
        Refresh();
    }

    private void RefreshTabHighlight()
    {
        foreach (var (k, b) in _tabBtns)
        {
            if (k == _tab) WuxiaTheme.StylePrimaryButton(b);
            else { b.RemoveThemeStyleboxOverride("normal"); b.RemoveThemeColorOverride("font_color"); }
        }
    }

    public override void Refresh()
    {
        var s = _session.Self.Value;
        if (s is null) return;
        var hash = new HashCode();
        hash.Add(_tab);
        hash.Add(_confirmAbandonId);
        hash.Add(s.MapId);
        hash.Add(s.Level);
        hash.Add(s.JobTier);
        hash.Add(s.Faction);
        foreach (var quest in s.Quests)
        {
            hash.Add(quest.QuestId);
            hash.Add(quest.Status);
            foreach (var value in quest.Progress) hash.Add(value);
        }
        if (_lastQuestHash == hash.ToHashCode()) return;
        _lastQuestHash = hash.ToHashCode();
        foreach (var c in _list.GetChildren()) c.QueueFree();
        var cat = GameDataCatalog.Shared;
        var progressMap = s.Quests.ToDictionary(q => q.QuestId, q => q, StringComparer.Ordinal);

        var entries = new List<(QuestDef Def, QuestProgressDto? Prog, int SortRank, string? LockReason)>();
        foreach (var def in cat.Quests.Values)
        {
            bool matchTab = _tab switch
            {
                "current" => (cat.NpcsById.TryGetValue(def.GiverNpcId, out var gNpc) && gNpc.MapId == s.MapId)
                             || (cat.NpcsById.TryGetValue(def.TurnInNpcId, out var tNpc) && tNpc.MapId == s.MapId),
                "all" => true,
                _ => string.Equals(def.Category, _tab, StringComparison.Ordinal),
            };
            if (!matchTab) continue;

            progressMap.TryGetValue(def.Id, out var qp);
            if (def.Repeatable && qp?.Status == QuestStatus.Completed) qp = null;
            string? lockReason = null;
            int rank;
            if (qp is { Status: QuestStatus.Ready }) rank = 0;
            else if (qp is { Status: QuestStatus.Active }) rank = 1;
            else if (qp is { Status: QuestStatus.Completed } && !def.Repeatable) rank = 4;
            else
            {
                var missing = new List<string>();
                if (s.Level < def.MinLevel) missing.Add($"需 Lv.{def.MinLevel}");
                if (s.JobTier < def.RequiredJobTier) missing.Add($"需 {def.RequiredJobTier} 转");
                if (!string.IsNullOrEmpty(def.PrereqQuestId)
                    && (!progressMap.TryGetValue(def.PrereqQuestId, out var pre) || pre.Status != QuestStatus.Completed))
                {
                    var preName = cat.Quests.TryGetValue(def.PrereqQuestId, out var preDef)
                        ? $"[{preDef.Code}] {preDef.Title}" : def.PrereqQuestId;
                    missing.Add($"需完成前置 {preName}");
                }
                if (missing.Count > 0) { rank = 3; lockReason = string.Join(" · ", missing); }
                else rank = 2;
            }
            entries.Add((def, qp, rank, lockReason));
        }

        if (entries.Count == 0)
        {
            _list.AddChild(new Label { Text = "当前分类下暂无相关任务。" });
            return;
        }

        foreach (var (def, qp, rank, lockReason) in entries.OrderBy(e => e.SortRank).ThenBy(e => e.Def.MinLevel).ThenBy(e => e.Def.Code, StringComparer.Ordinal))
        {
            var card = new PanelContainer();
            var border = rank switch
            {
                0 => WuxiaTheme.Gold,
                1 => WuxiaTheme.Celadon,
                2 => WuxiaTheme.Azure,
                3 => new Color(WuxiaTheme.Bamboo, 0.35f),
                _ => new Color(WuxiaTheme.Bamboo, 0.25f),
            };
            card.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, border, rank == 0 ? 2 : 1, 8));
            var vb = new VBoxContainer();
            vb.AddThemeConstantOverride("separation", 3);

            var h = new HBoxContainer();
            h.AddThemeConstantOverride("separation", 6);
            var stLabel = qp is not null ? StatusToCn(qp.Status) : (lockReason is not null ? "未解锁" : "可接取");
            var title = WuxiaTheme.MakeTitleLabel($"[{def.Code}] {def.Title} [{stLabel}]", 14);
            title.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            h.AddChild(title);

            if (rank is 0 or 1)
            {
                var navNpc = rank == 0 ? def.TurnInFor(qp, s.Faction) : def.GiverNpcId;
                var navBtn = new Button { Text = rank == 0 ? "前往交付" : "寻路NPC" };
                WuxiaTheme.StylePrimaryButton(navBtn);
                navBtn.Pressed += () => { _onNavigateNpc(navNpc); CloseModal(); };
                h.AddChild(navBtn);
                bool confirming = _confirmAbandonId == def.Id;
                var abBtn = new Button { Text = confirming ? "确认放弃" : "放弃" };
                if (confirming) WuxiaTheme.StyleDangerButton(abBtn);
                abBtn.Pressed += () =>
                {
                    if (!confirming) { _confirmAbandonId = def.Id; Refresh(); return; }
                    _confirmAbandonId = null;
                    _session.Send(PacketType.AbandonQuest, new StringIdPacket { Id = def.Id });
                };
                h.AddChild(abBtn);
                if (confirming)
                {
                    var cancelBtn = new Button { Text = "取消" };
                    cancelBtn.Pressed += () => { _confirmAbandonId = null; Refresh(); };
                    h.AddChild(cancelBtn);
                }
            }
            else if (rank == 2)
            {
                var navBtn = new Button { Text = "寻路接取" };
                WuxiaTheme.StyleGoldButton(navBtn);
                navBtn.Pressed += () => { _onNavigateNpc(def.GiverNpcId); CloseModal(); };
                h.AddChild(navBtn);
            }
            vb.AddChild(h);

            if (lockReason is not null)
            {
                var lk = new Label { Text = $"解锁条件：{lockReason}" };
                lk.AddThemeFontSizeOverride("font_size", 11);
                lk.AddThemeColorOverride("font_color", WuxiaTheme.Vermilion);
                vb.AddChild(lk);
            }

            var objText = string.Join("；", def.Objectives.Select((o, idx) =>
                qp is not null ? $"{o.Label} ({qp.Progress.GetValueOrDefault(idx.ToString())}/{o.Required})" : $"{o.Label} (0/{o.Required})"));
            var rewardParts = new List<string>();
            if (def.RewardExp > 0) rewardParts.Add($"经验 {def.RewardExp:N0}");
            if (def.RewardGold > 0) rewardParts.Add($"碎银 {def.RewardGold:N0}");
            if (def.QigongPoints is > 0) rewardParts.Add($"气功点 +{def.QigongPoints}");
            if (def.SilverCost > 0) rewardParts.Add($"需交付 {def.SilverCost} 碎银");
            if (def.UnlockJobTier is > 0) rewardParts.Add($"解锁 {def.UnlockJobTier} 转");
            foreach (var ri in def.RewardItems)
                rewardParts.Add($"{cat.GetItemDisplayName(ri.ForSect(s.Sect), s.Faction)}×{ri.Count}");

            var bodyLbl = new Label
            {
                Text = $"{def.Description}\n目标：{objText}\n奖励：{string.Join(" · ", rewardParts)}",
                AutowrapMode = TextServer.AutowrapMode.Word,
            };
            bodyLbl.AddThemeFontSizeOverride("font_size", 11);
            vb.AddChild(bodyLbl);
            card.AddChild(vb);
            _list.AddChild(card);
        }
    }
}

public sealed partial class WorldMapModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private readonly Action<double, double> _onMoveWorld;
    private bool _showWorldAtlas;
    private int _selectedParagonTier;
    private ZoneMapCanvas _zoneCanvas = null!;
    private TextureRect _atlasImg = null!;
    private GridContainer _mapGrid = null!;
    private Label _mapInfoLbl = null!;
    private Button _zoneBtn = null!, _worldBtn = null!;
    private string _hoverCoordSuffix = "";

    private sealed partial class ZoneMapCanvas : Control
    {
        public string MapId = "starter_village";
        public float SelfX, SelfZ;
        public event Action<double, double>? OnClickMove;
        public event Action<double, double>? OnHoverWorld;

        public override void _GuiInput(InputEvent @event)
        {
            if (@event is InputEventMouseButton mb && mb.Pressed && mb.ButtonIndex == MouseButton.Left)
            {
                var ext = GameDataCatalog.Shared.Maps.TryGetValue(MapId, out var c) ? c.HalfExtent : 320.0;
                float mapSize = GetEffectiveMapSize();
                var center = Size * 0.5f;
                var w = MapProjection.UnprojectMap(MapId, mb.Position.X - center.X, mb.Position.Y - center.Y, ext, mapSize, 2, 0, 0, 130);
                OnClickMove?.Invoke(w.X, w.Z);
                AcceptEvent();
            }
            else if (@event is InputEventMouseMotion mm)
            {
                var ext = GameDataCatalog.Shared.Maps.TryGetValue(MapId, out var c) ? c.HalfExtent : 320.0;
                float mapSize = GetEffectiveMapSize();
                var center = Size * 0.5f;
                var w = MapProjection.UnprojectMap(MapId, mm.Position.X - center.X, mm.Position.Y - center.Y, ext, mapSize, 2, 0, 0, 130);
                OnHoverWorld?.Invoke(w.X, w.Z);
            }
        }

        private float GetEffectiveMapSize()
        {
            bool cal = MapProjection.IsCalibrated2To1(MapId);
            return cal ? Math.Min(Size.X - 24f, (Size.Y - 24f) * 1.9f) : Math.Min(Size.X - 24f, Size.Y - 24f);
        }

        public override void _Draw()
        {
            DrawRect(new Rect2(Vector2.Zero, Size), WuxiaTheme.PaperBg);
            var paper = IsoAssetRegistry.Shared.GetTexture("res://assets/iso/ui/xuan_paper_map_bg.png");
            if (paper is not null) DrawTextureRect(paper, new Rect2(Vector2.Zero, Size), false, new Color(1, 1, 1, 0.45f));

            var ext = GameDataCatalog.Shared.Maps.TryGetValue(MapId, out var cfg) ? cfg.HalfExtent : 320.0;
            float mapSize = GetEffectiveMapSize();
            var center = Size * 0.5f;
            var rect = MapProjection.ComputePaintedBounds(MapId, ext, mapSize, 2, 0, 0, 130);
            rect.Position += center;

            var tex = IsoAssetRegistry.Shared.GetTexture(MapProjection.GetMapTexturePath(MapId));
            if (tex is not null) DrawTextureRect(tex, rect, false);

            Vector2 Project(double wx, double wz) =>
                center + MapProjection.ProjectMap(MapId, wx, wz, ext, mapSize, 2, 0, 0, 130);

            if (cfg is not null && cfg.SafeZone.Radius > 0)
            {
                var sp = Project(cfg.SafeZone.X, cfg.SafeZone.Z);
                float sr = (float)cfg.SafeZone.Radius * MapProjection.GetIsoMapPixelsPerMeter(ext, mapSize);
                DrawArc(sp, sr, 0, Mathf.Tau, 48, new Color(0.21f, 0.51f, 0.57f, 0.55f), 1.6f, true);
            }

            var font = WuxiaTheme.CreateChineseFont(false);
            var labels = new List<Rect2>();
            void PlaceLabel(Vector2 point, string text, Color color)
            {
                var width = font.GetStringSize(text, HorizontalAlignment.Left, -1, 10).X + 6;
                for (int step = 0; step < 24; step++)
                {
                    float dy = ((step + 1) / 2) * (step % 2 == 0 ? 14 : -14);
                    var box = new Rect2(Math.Clamp(point.X + 5, 0, Math.Max(0, Size.X - width)),
                        point.Y - 7 + dy, width, 14);
                    if (box.Position.Y < 0 || box.End.Y > Size.Y || labels.Any(r => r.Intersects(box))) continue;
                    labels.Add(box);
                    if (step > 0) DrawLine(point, box.Position + new Vector2(0, 7), color);
                    DrawRect(box, new Color(WuxiaTheme.PaperBg, 0.85f));
                    DrawString(font, box.Position + new Vector2(3, 11), text, HorizontalAlignment.Left, -1, 10, color);
                    break;
                }
            }
            foreach (var z in GameDataCatalog.Shared.GetSpawnZonesForMap(MapId))
            {
                var zp = Project((z.XMin + z.XMax) * 0.5, (z.ZMin + z.ZMax) * 0.5);
                DrawCircle(zp, 4.2f, new Color(0.82f, 0.25f, 0.20f, 0.65f));
                PlaceLabel(zp, z.Name, Color.FromHtml("#6e1d16"));
            }

            foreach (var npc in GameDataCatalog.Shared.GetNpcsForMap(MapId))
            {
                var np = Project(npc.X, npc.Z);
                DrawCircle(np, 3.8f, Color.FromHtml("#e0a42b"));
                DrawArc(np, 3.8f, 0, Mathf.Tau, 12, Color.FromHtml("#3b240c"), 1f, true);
                PlaceLabel(np, npc.Name, WuxiaTheme.Ink);
            }

            var selfPt = Project(SelfX, SelfZ);
            DrawCircle(selfPt, 5.5f, WuxiaTheme.Vermilion);
            DrawArc(selfPt, 7f, 0, Mathf.Tau, 16, Colors.White, 1.5f, true);
        }
    }

    private readonly Action<string> _navigateNpc;
    private (string Map, bool Atlas, int Tier)? _shownMap;

    public WorldMapModal(GameClientSession session, Action<double, double> onMoveWorld, Action<string> navigateNpc)
        : base("墨雪山河舆图（全 11 域）", "图", new Vector2(880, 580))
    {
        _session = session;
        _onMoveWorld = onMoveWorld;
        _navigateNpc = navigateNpc;
    }

    public override void _Ready()
    {
        var bar = new HBoxContainer();
        bar.AddThemeConstantOverride("separation", 6);
        _zoneBtn = new Button { Text = "当前区域舆图" };
        _worldBtn = new Button { Text = "九州世界总图" };
        _zoneBtn.Pressed += () => { _showWorldAtlas = false; Refresh(); };
        _worldBtn.Pressed += () => { _showWorldAtlas = true; Refresh(); };
        bar.AddChild(_zoneBtn);
        bar.AddChild(_worldBtn);
        _mapInfoLbl = new Label { SizeFlagsHorizontal = SizeFlags.ExpandFill, HorizontalAlignment = HorizontalAlignment.Right };
        _mapInfoLbl.AddThemeColorOverride("font_color", WuxiaTheme.Ink);
        bar.AddChild(_mapInfoLbl);
        Body.AddChild(bar);

        var split = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        split.AddThemeConstantOverride("separation", 12);
        Body.AddChild(split);

        var mapHost = new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsVertical = SizeFlags.ExpandFill, ClipContents = true };
        _zoneCanvas = new ZoneMapCanvas { MouseFilter = MouseFilterEnum.Stop };
        _zoneCanvas.SetAnchorsPreset(LayoutPreset.FullRect);
        _zoneCanvas.OnClickMove += (wx, wz) => { _onMoveWorld(wx, wz); CloseModal(); };
        _zoneCanvas.OnHoverWorld += (wx, wz) =>
        {
            _hoverCoordSuffix = $" · 指针 ({wx:F0}, {wz:F0})";
            var cfg = GameDataCatalog.Shared.Maps.GetValueOrDefault(_session.CurrentMapId);
            if (cfg is not null)
                _mapInfoLbl.Text = $"当前：{cfg.Name}（Lv.{cfg.RecommendedLevelMin}-{cfg.RecommendedLevelMax}）{_hoverCoordSuffix}";
        };
        mapHost.AddChild(_zoneCanvas);

        _atlasImg = new TextureRect
        {
            Visible = false,
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
            Texture = WuxiaTheme.LoadTextureDirect("res://assets/iso/ui/jiuzhou_world_map.png"),
        };
        _atlasImg.SetAnchorsPreset(LayoutPreset.FullRect);
        mapHost.AddChild(_atlasImg);
        split.AddChild(mapHost);

        var rightScroll = new ScrollContainer { CustomMinimumSize = new Vector2(286, 0), HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled };
        _mapGrid = new GridContainer { Columns = 1, SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _mapGrid.AddThemeConstantOverride("v_separation", 6);
        rightScroll.AddChild(_mapGrid);
        split.AddChild(rightScroll);

        Refresh();
    }

    public override void Refresh()
    {
        var curId = _session.CurrentMapId;
        var curCfg = GameDataCatalog.Shared.Maps.GetValueOrDefault(curId);
        _mapInfoLbl.Text = curCfg is not null ? $"当前：{curCfg.Name}（Lv.{curCfg.RecommendedLevelMin}-{curCfg.RecommendedLevelMax}）· 点击地图自动寻路" : curId;
        _zoneCanvas.Visible = !_showWorldAtlas;
        _atlasImg.Visible = _showWorldAtlas;
        if (!_showWorldAtlas)
        {
            WuxiaTheme.StylePrimaryButton(_zoneBtn);
            _worldBtn.RemoveThemeStyleboxOverride("normal");
            _worldBtn.RemoveThemeColorOverride("font_color");
        }
        else
        {
            WuxiaTheme.StylePrimaryButton(_worldBtn);
            _zoneBtn.RemoveThemeStyleboxOverride("normal");
            _zoneBtn.RemoveThemeColorOverride("font_color");
        }
        _zoneCanvas.MapId = curId;
        _zoneCanvas.SelfX = _session.Self.Value?.X ?? 0;
        _zoneCanvas.SelfZ = _session.Self.Value?.Z ?? 0;
        _zoneCanvas.QueueRedraw();

        if (_shownMap == (curId, _showWorldAtlas, _selectedParagonTier)) return;
        _shownMap = (curId, _showWorldAtlas, _selectedParagonTier);
        foreach (var c in _mapGrid.GetChildren()) c.QueueFree();

        _mapGrid.AddChild(WuxiaTheme.MakeTitleLabel("本图人物 · 寻路交谈", 13, WuxiaTheme.CeladonDeep));
        foreach (var npc in GameDataCatalog.Shared.GetNpcsForMap(curId))
        {
            var button = new Button { Text = $"{npc.Name} · {npc.Title}", Alignment = HorizontalAlignment.Left };
            button.AddThemeFontSizeOverride("font_size", 11);
            button.Pressed += () => { CloseModal(); _navigateNpc(npc.Id); };
            _mapGrid.AddChild(button);
        }

        var zones = GameDataCatalog.Shared.GetSpawnZonesForMap(curId).ToList();
        if (zones.Count > 0)
        {
            _mapGrid.AddChild(WuxiaTheme.MakeTitleLabel("本图刷怪区寻路", 13, WuxiaTheme.CeladonDeep));
            foreach (var z in zones)
            {
                var zb = new Button
                {
                    Text = $"• {z.Name} · Lv.{GameDataCatalog.Shared.Monsters[z.MonsterId].Level} {GameDataCatalog.Shared.Monsters[z.MonsterId].Name}",
                    Alignment = HorizontalAlignment.Left,
                    SizeFlagsHorizontal = SizeFlags.ExpandFill,
                };
                zb.AddThemeFontSizeOverride("font_size", 10);
                zb.Pressed += () => { _onMoveWorld((z.XMin + z.XMax) * 0.5, (z.ZMin + z.ZMax) * 0.5); CloseModal(); };
                _mapGrid.AddChild(zb);
            }
        }

        _mapGrid.AddChild(WuxiaTheme.MakeTitleLabel("雪境秘境阶 (T 层)", 13, WuxiaTheme.Azure));
        var tierRow = new HBoxContainer();
        tierRow.AddThemeConstantOverride("separation", 3);
        foreach (var t in new[] { 0, 1, 2, 3, 5 })
        {
            var tb = new Button { Text = $"T{t}", SizeFlagsHorizontal = SizeFlags.ExpandFill };
            tb.AddThemeFontSizeOverride("font_size", 10);
            if (t == _selectedParagonTier) WuxiaTheme.StylePrimaryButton(tb, WuxiaTheme.Azure);
            int capT = t;
            tb.Pressed += () => { _selectedParagonTier = capT; Refresh(); };
            tierRow.AddChild(tb);
        }
        _mapGrid.AddChild(tierRow);

        _mapGrid.AddChild(WuxiaTheme.MakeTitleLabel("九州 11 域驿站传送", 13, WuxiaTheme.BambooDark));
        foreach (var mid in GameDataCatalog.Shared.MapOrder)
        {
            var mc = GameDataCatalog.Shared.Maps[mid];
            var btn = new Button
            {
                Text = $"{mc.Name} (Lv.{mc.RecommendedLevelMin}-{mc.RecommendedLevelMax})",
                Alignment = HorizontalAlignment.Left,
                SizeFlagsHorizontal = SizeFlags.ExpandFill,
            };
            btn.AddThemeFontSizeOverride("font_size", 11);
            if (mid == curId) WuxiaTheme.StylePrimaryButton(btn);
            int tierToUse = mid.Contains("snow", StringComparison.OrdinalIgnoreCase) ? _selectedParagonTier : 0;
            btn.Pressed += () =>
            {
                _session.Send(PacketType.RequestMapTransfer, new MapTransferPacket { TargetMapId = mid, ParagonTier = tierToUse });
                CloseModal();
            };
            _mapGrid.AddChild(btn);
        }
    }
}
