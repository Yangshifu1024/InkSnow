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
    private string? _confirmAbandonId;

    private static string StatusToCn(QuestStatus st) => st switch
    {
        QuestStatus.Available => "可接取",
        QuestStatus.Active => "进行中",
        QuestStatus.Ready => "可交付",
        QuestStatus.Completed => "已完结",
        _ => "进行中",
    };

    public QuestModal(GameClientSession session, Action<string> onNavigateNpc)
        : base("江湖任务卷宗", "任", new Vector2(680, 480))
    {
        _session = session;
        _onNavigateNpc = onNavigateNpc;
    }

    public override void _Ready()
    {
        var scroll = new ScrollContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        _list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _list.AddThemeConstantOverride("separation", 6);
        scroll.AddChild(_list);
        Body.AddChild(scroll);
        Refresh();
    }

    public override void Refresh()
    {
        var s = _session.Self.Value;
        if (s is null) return;
        foreach (var c in _list.GetChildren()) c.QueueFree();
        var cat = GameDataCatalog.Shared;
        if (s.Quests.Count == 0)
        {
            _list.AddChild(new Label { Text = "当前暂无已接任务，请前往青墨镇寻访头顶「!」的 NPC。" });
            return;
        }
        foreach (var qp in s.Quests.OrderByDescending(q => q.Status == QuestStatus.Ready).ThenBy(q => q.Status == QuestStatus.Completed))
        {
            if (!cat.Quests.TryGetValue(qp.QuestId, out var def)) continue;
            var card = new PanelContainer();
            card.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, qp.Status == QuestStatus.Ready ? WuxiaTheme.Gold : WuxiaTheme.Bamboo, 1, 8));
            var vb = new VBoxContainer();
            var h = new HBoxContainer();
            h.AddThemeConstantOverride("separation", 6);
            h.AddChild(WuxiaTheme.MakeTitleLabel($"[{def.Code}] {def.Title} [{StatusToCn(qp.Status)}]", 15));
            if (qp.Status is QuestStatus.Active or QuestStatus.Ready)
            {
                var navNpc = qp.Status == QuestStatus.Ready ? def.TurnInNpcId : def.GiverNpcId;
                var navBtn = new Button { Text = qp.Status == QuestStatus.Ready ? "前往交付" : "寻路NPC" };
                WuxiaTheme.StylePrimaryButton(navBtn);
                navBtn.Pressed += () => { _onNavigateNpc(navNpc); CloseModal(); };
                h.AddChild(navBtn);
                bool confirming = _confirmAbandonId == qp.QuestId;
                var abBtn = new Button { Text = confirming ? "确认放弃" : "放弃" };
                if (confirming) WuxiaTheme.StyleDangerButton(abBtn);
                abBtn.Pressed += () =>
                {
                    if (!confirming) { _confirmAbandonId = qp.QuestId; Refresh(); return; }
                    _confirmAbandonId = null;
                    _session.Send(PacketType.AbandonQuest, new StringIdPacket { Id = qp.QuestId });
                };
                h.AddChild(abBtn);
                if (confirming)
                {
                    var cancelBtn = new Button { Text = "取消" };
                    cancelBtn.Pressed += () => { _confirmAbandonId = null; Refresh(); };
                    h.AddChild(cancelBtn);
                }
            }
            vb.AddChild(h);
            var objText = string.Join("；", def.Objectives.Select((o, idx) => $"{o.Label} ({qp.Progress.GetValueOrDefault(idx.ToString())}/{o.Required})"));
            vb.AddChild(new Label { Text = $"{def.Description}\n目标: {objText}\n奖励: 经验 {def.RewardExp} / 碎银 {def.RewardGold}", AutowrapMode = TextServer.AutowrapMode.Word });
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
    private ZoneMapCanvas _zoneCanvas = null!;
    private TextureRect _atlasImg = null!;
    private GridContainer _mapGrid = null!;
    private Label _mapInfoLbl = null!;
    private Button _zoneBtn = null!, _worldBtn = null!;

    private sealed partial class ZoneMapCanvas : Control
    {
        public string MapId = "starter_village";
        public float SelfX, SelfZ;
        public event Action<double, double>? OnClickMove;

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

            foreach (var npc in GameDataCatalog.Shared.GetNpcsForMap(MapId))
            {
                var np = Project(npc.X, npc.Z);
                DrawCircle(np, 3.8f, Color.FromHtml("#e0a42b"));
                DrawArc(np, 3.8f, 0, Mathf.Tau, 12, Color.FromHtml("#3b240c"), 1f, true);
            }

            var selfPt = Project(SelfX, SelfZ);
            DrawCircle(selfPt, 5.5f, WuxiaTheme.Vermilion);
            DrawArc(selfPt, 7f, 0, Mathf.Tau, 16, Colors.White, 1.5f, true);
        }
    }

    public WorldMapModal(GameClientSession session, Action<double, double> onMoveWorld)
        : base("墨雪山河舆图（全 11 域）", "图", new Vector2(880, 580))
    {
        _session = session;
        _onMoveWorld = onMoveWorld;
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

        foreach (var c in _mapGrid.GetChildren()) c.QueueFree();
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
            btn.Pressed += () =>
            {
                _session.Send(PacketType.RequestMapTransfer, new MapTransferPacket { TargetMapId = mid });
                CloseModal();
            };
            _mapGrid.AddChild(btn);
        }
    }
}
