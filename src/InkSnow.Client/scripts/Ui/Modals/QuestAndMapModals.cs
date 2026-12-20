using Godot;
using InkSnow.Client.Net;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client.Ui.Modals;

public sealed partial class QuestModal : WuxiaModalBase
{
    private readonly GameClientSession _session;
    private readonly Action<string> _onNavigateNpc;
    private VBoxContainer _list = null!;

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
        foreach (var qp in s.Quests.OrderByDescending(q => q.Status == "ready").ThenBy(q => q.Status == "completed"))
        {
            if (!cat.Quests.TryGetValue(qp.QuestId, out var def)) continue;
            var card = new PanelContainer();
            card.AddThemeStyleboxOverride("panel", WuxiaTheme.MakePaperButtonStyle(WuxiaTheme.PaperBg, qp.Status == "ready" ? WuxiaTheme.Gold : WuxiaTheme.Bamboo, 1, 8));
            var vb = new VBoxContainer();
            var h = new HBoxContainer();
            h.AddChild(WuxiaTheme.MakeTitleLabel($"[{def.Code}] {def.Title} ({qp.Status})", 15));
            if (qp.Status is "active" or "ready")
            {
                var navNpc = qp.Status == "ready" ? def.TurnInNpcId : def.GiverNpcId;
                var navBtn = new Button { Text = qp.Status == "ready" ? "前往交付" : "寻路NPC" };
                WuxiaTheme.StylePrimaryButton(navBtn);
                navBtn.Pressed += () => { _onNavigateNpc(navNpc); CloseModal(); };
                h.AddChild(navBtn);
                var abBtn = new Button { Text = "放弃" };
                abBtn.Pressed += () => _session.Send(PacketType.AbandonQuest, new StringIdPacket { Id = qp.QuestId });
                h.AddChild(abBtn);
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
    private TextureRect _mapImg = null!;
    private GridContainer _mapGrid = null!;
    private Label _mapInfoLbl = null!;

    public WorldMapModal(GameClientSession session, Action<double, double> onMoveWorld)
        : base("墨雪山河舆图（全 11 域）", "图", new Vector2(820, 560))
    {
        _session = session;
        _onMoveWorld = onMoveWorld;
    }

    public override void _Ready()
    {
        var bar = new HBoxContainer();
        var zoneBtn = new Button { Text = "当前区域舆图" };
        var worldBtn = new Button { Text = "九州世界总图" };
        zoneBtn.Pressed += () => { _showWorldAtlas = false; Refresh(); };
        worldBtn.Pressed += () => { _showWorldAtlas = true; Refresh(); };
        bar.AddChild(zoneBtn);
        bar.AddChild(worldBtn);
        _mapInfoLbl = new Label { SizeFlagsHorizontal = SizeFlags.ExpandFill, HorizontalAlignment = HorizontalAlignment.Right };
        bar.AddChild(_mapInfoLbl);
        Body.AddChild(bar);

        var split = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill };
        split.AddThemeConstantOverride("separation", 12);
        Body.AddChild(split);

        _mapImg = new TextureRect
        {
            SizeFlagsHorizontal = SizeFlags.ExpandFill,
            SizeFlagsVertical = SizeFlags.ExpandFill,
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
            MouseFilter = MouseFilterEnum.Stop,
        };
        _mapImg.GuiInput += ev =>
        {
            if (!_showWorldAtlas && ev is InputEventMouseButton mb && mb.Pressed && mb.ButtonIndex == MouseButton.Left)
            {
                var mapId = _session.CurrentMapId;
                var ext = GameDataCatalog.Shared.Maps.TryGetValue(mapId, out var cfg) ? cfg.HalfExtent : 320;
                var nx = (mb.Position.X / Math.Max(1f, _mapImg.Size.X) * 2 - 1) * ext;
                var nz = (mb.Position.Y / Math.Max(1f, _mapImg.Size.Y) * 2 - 1) * ext;
                _onMoveWorld(nx, nz);
                CloseModal();
            }
        };
        split.AddChild(_mapImg);

        var rightScroll = new ScrollContainer { CustomMinimumSize = new Vector2(240, 0) };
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
        _mapInfoLbl.Text = curCfg is not null ? $"当前：{curCfg.Name}（Lv.{curCfg.RecommendedLevelMin}-{curCfg.RecommendedLevelMax}）" : curId;
        _mapImg.Texture = _showWorldAtlas
            ? WuxiaTheme.LoadTextureDirect("res://assets/iso/ui/jiuzhou_world_map.png")
            : IsoAssetRegistry.Shared.GetMinimapTexture(curId);

        foreach (var c in _mapGrid.GetChildren()) c.QueueFree();
        foreach (var mid in GameDataCatalog.Shared.MapOrder)
        {
            var mc = GameDataCatalog.Shared.Maps[mid];
            var btn = new Button
            {
                Text = $"{mc.Name} (Lv.{mc.RecommendedLevelMin}-{mc.RecommendedLevelMax})",
                Alignment = HorizontalAlignment.Left,
            };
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
