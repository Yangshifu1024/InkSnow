using System.Text.Json;
using Godot;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;
using InkSnow.Shared.Math;

namespace InkSnow.Client.Tools;

public sealed partial class MapEditorScene
{
    private sealed class EntitySnapshotDto
    {
        public Dictionary<string, double[]> Npcs { get; set; } = new(StringComparer.Ordinal);
        public Dictionary<string, double[]> SpawnZones { get; set; } = new(StringComparer.Ordinal);
        public double[]? SafeZone { get; set; }
    }

    private enum EntityDragKind { None, Npc, SpawnCenter, SpawnCorner0, SpawnCorner1, SpawnCorner2, SpawnCorner3, SafeCenter, SafeRadius }

    private EntityDragKind _entityDragKind = EntityDragKind.None;
    private string? _entityDragId;
    private double _dragStartWorldX;
    private double _dragStartWorldZ;
    private (double XMin, double XMax, double ZMin, double ZMax) _dragStartBox;

    private string CaptureEntityJson()
    {
        var cat = GameDataCatalog.Shared;
        var dto = new EntitySnapshotDto();
        foreach (var npc in cat.GetNpcsForMap(_mapId))
            dto.Npcs[npc.Id] = [npc.X, npc.Z];
        foreach (var sz in cat.GetSpawnZonesForMap(_mapId))
            dto.SpawnZones[sz.Id] = [sz.XMin, sz.XMax, sz.ZMin, sz.ZMax];
        if (cat.Maps.TryGetValue(_mapId, out var cfg))
            dto.SafeZone = [cfg.SafeZone.X, cfg.SafeZone.Z, cfg.SafeZone.Radius];
        return JsonSerializer.Serialize(dto, GameDataCatalog.JsonOpts);
    }

    private void ApplyEntityJson(string json)
    {
        if (string.IsNullOrEmpty(json)) return;
        var dto = JsonSerializer.Deserialize<EntitySnapshotDto>(json, GameDataCatalog.JsonOpts);
        if (dto is null) return;
        var cat = GameDataCatalog.Shared;
        foreach (var (id, pos) in dto.Npcs)
        {
            if (pos.Length >= 2 && cat.NpcsById.TryGetValue(id, out var npc))
            {
                npc.X = pos[0];
                npc.Z = pos[1];
            }
        }
        foreach (var sz in cat.GetSpawnZonesForMap(_mapId))
        {
            if (dto.SpawnZones.TryGetValue(sz.Id, out var b) && b.Length >= 4)
            {
                sz.XMin = b[0];
                sz.XMax = b[1];
                sz.ZMin = b[2];
                sz.ZMax = b[3];
            }
        }
        if (dto.SafeZone is { Length: >= 3 } s && cat.Maps.TryGetValue(_mapId, out var cfg))
        {
            cfg.SafeZone.X = s[0];
            cfg.SafeZone.Z = s[1];
            cfg.SafeZone.Radius = s[2];
            SyncManualSafeZone(s[0], s[1], s[2]);
        }
        _overlayNode.QueueRedraw();
    }

    private void SyncManualSafeZone(double x, double z, double r)
    {
        var safe = _manual.Zones.FirstOrDefault(z => z.IsSafe);
        if (safe is not null)
        {
            safe.X = x;
            safe.Z = z;
            safe.Radius = r;
        }
    }

    private void SaveEntitiesToWorldJson()
    {
        var mapsJsonPath = Path.Combine(_repoRoot, "data/compiled/maps.json");
        var writer = WorldDataWriter.Load(mapsJsonPath);
        var cat = GameDataCatalog.Shared;
        foreach (var npc in cat.GetNpcsForMap(_mapId))
            writer.SetNpcPos(npc.Id, npc.X, npc.Z);
        foreach (var sz in cat.GetSpawnZonesForMap(_mapId))
            writer.SetSpawnZone(sz.Id, sz.XMin, sz.XMax, sz.ZMin, sz.ZMax);
        if (cat.Maps.TryGetValue(_mapId, out var cfg))
            writer.SetSafeZone(_mapId, cfg.SafeZone.X, cfg.SafeZone.Z, cfg.SafeZone.Radius);
        writer.Save(mapsJsonPath);
    }

    private void HandleEntityMouseButton(InputEventMouseButton mb)
    {
        if (mb.ButtonIndex != MouseButton.Left) return;
        if (!mb.Pressed)
        {
            if (_entityDragKind != EntityDragKind.None && _pendingStrokeBefore is not null)
            {
                PushUndo(_pendingStrokeBefore);
                _pendingStrokeBefore = null;
                _entitiesDirty = true;
                ScheduleRebake();
            }
            _entityDragKind = EntityDragKind.None;
            _entityDragId = null;
            return;
        }

        var mouseIso = GetGlobalMousePosition();
        float thr = 24f / System.Math.Max(0.05f, _zoom);
        var cat = GameDataCatalog.Shared;

        // 1. Safe zone handles
        if (cat.Maps.TryGetValue(_mapId, out var cfg) && cfg.SafeZone.Radius > 0)
        {
            var sr = IsoMapRenderer.ToIso(cfg.SafeZone.X + cfg.SafeZone.Radius, cfg.SafeZone.Z);
            if (sr.DistanceTo(mouseIso) < thr)
            {
                BeginEntityDrag(EntityDragKind.SafeRadius, _mapId, mouseIso);
                _overlayNode.SelectedEntityLabel = $"安全区半径: {cfg.SafeZone.Radius:F1}m";
                return;
            }
            var sc = IsoMapRenderer.ToIso(cfg.SafeZone.X, cfg.SafeZone.Z);
            if (sc.DistanceTo(mouseIso) < thr)
            {
                BeginEntityDrag(EntityDragKind.SafeCenter, _mapId, mouseIso);
                _overlayNode.SelectedEntityLabel = $"安全区 ({cfg.SafeZone.X:F1}, {cfg.SafeZone.Z:F1}) R={cfg.SafeZone.Radius:F1}";
                return;
            }
        }

        // 2. NPCs
        foreach (var npc in cat.GetNpcsForMap(_mapId))
        {
            var np = IsoMapRenderer.ToIso(npc.X, npc.Z);
            if (np.DistanceTo(mouseIso) < thr)
            {
                BeginEntityDrag(EntityDragKind.Npc, npc.Id, mouseIso);
                _overlayNode.SelectedEntityLabel = $"NPC {npc.Name} ({npc.X:F1}, {npc.Z:F1})";
                UpdateStatusLabel();
                return;
            }
        }

        // 3. Spawn zone corners & centers
        foreach (var sz in cat.GetSpawnZonesForMap(_mapId))
        {
            Vector2[] corners =
            [
                IsoMapRenderer.ToIso(sz.XMin, sz.ZMin),
                IsoMapRenderer.ToIso(sz.XMax, sz.ZMin),
                IsoMapRenderer.ToIso(sz.XMax, sz.ZMax),
                IsoMapRenderer.ToIso(sz.XMin, sz.ZMax),
            ];
            for (int i = 0; i < 4; i++)
            {
                if (corners[i].DistanceTo(mouseIso) < thr)
                {
                    _dragStartBox = (sz.XMin, sz.XMax, sz.ZMin, sz.ZMax);
                    BeginEntityDrag((EntityDragKind)((int)EntityDragKind.SpawnCorner0 + i), sz.Id, mouseIso);
                    _overlayNode.SelectedEntityLabel = $"刷怪区 {sz.Name}";
                    UpdateStatusLabel();
                    return;
                }
            }
            var center = IsoMapRenderer.ToIso((sz.XMin + sz.XMax) * 0.5, (sz.ZMin + sz.ZMax) * 0.5);
            if (center.DistanceTo(mouseIso) < thr)
            {
                _dragStartBox = (sz.XMin, sz.XMax, sz.ZMin, sz.ZMax);
                BeginEntityDrag(EntityDragKind.SpawnCenter, sz.Id, mouseIso);
                _overlayNode.SelectedEntityLabel = $"刷怪区 {sz.Name}";
                UpdateStatusLabel();
                return;
            }
        }
    }

    private void BeginEntityDrag(EntityDragKind kind, string id, Vector2 mouseIso)
    {
        _pendingStrokeBefore = CaptureSnapshot();
        _entityDragKind = kind;
        _entityDragId = id;
        var w = IsoProjection.IsoScreenToWorld(mouseIso.X, mouseIso.Y);
        _dragStartWorldX = w.X;
        _dragStartWorldZ = w.Z;
    }

    private void HandleEntityMouseMotion(Vector2 mouseIso)
    {
        if (_entityDragKind == EntityDragKind.None || string.IsNullOrEmpty(_entityDragId)) return;
        var w = IsoProjection.IsoScreenToWorld(mouseIso.X, mouseIso.Y);
        double wx = System.Math.Round(w.X, 1);
        double wz = System.Math.Round(w.Z, 1);
        var cat = GameDataCatalog.Shared;

        switch (_entityDragKind)
        {
            case EntityDragKind.Npc:
                if (cat.NpcsById.TryGetValue(_entityDragId, out var npc))
                {
                    npc.X = wx;
                    npc.Z = wz;
                    _overlayNode.SelectedEntityLabel = $"NPC {npc.Name} ({wx:F1}, {wz:F1})";
                }
                break;
            case EntityDragKind.SafeCenter:
                if (cat.Maps.TryGetValue(_mapId, out var cfgC))
                {
                    cfgC.SafeZone.X = wx;
                    cfgC.SafeZone.Z = wz;
                    SyncManualSafeZone(wx, wz, cfgC.SafeZone.Radius);
                    _manualDirty = true;
                    _overlayNode.SelectedEntityLabel = $"安全区 ({wx:F1}, {wz:F1}) R={cfgC.SafeZone.Radius:F1}";
                }
                break;
            case EntityDragKind.SafeRadius:
                if (cat.Maps.TryGetValue(_mapId, out var cfgR))
                {
                    double r = System.Math.Max(5.0, System.Math.Round(IsoProjection.Distance2D(cfgR.SafeZone.X, cfgR.SafeZone.Z, wx, wz), 1));
                    cfgR.SafeZone.Radius = r;
                    SyncManualSafeZone(cfgR.SafeZone.X, cfgR.SafeZone.Z, r);
                    _manualDirty = true;
                    _overlayNode.SelectedEntityLabel = $"安全区半径: {r:F1}m";
                }
                break;
            case EntityDragKind.SpawnCenter:
                var szMove = cat.GetSpawnZonesForMap(_mapId).FirstOrDefault(s => s.Id == _entityDragId);
                if (szMove is not null)
                {
                    double dx = wx - _dragStartWorldX;
                    double dz = wz - _dragStartWorldZ;
                    szMove.XMin = System.Math.Round(_dragStartBox.XMin + dx, 1);
                    szMove.XMax = System.Math.Round(_dragStartBox.XMax + dx, 1);
                    szMove.ZMin = System.Math.Round(_dragStartBox.ZMin + dz, 1);
                    szMove.ZMax = System.Math.Round(_dragStartBox.ZMax + dz, 1);
                    _overlayNode.SelectedEntityLabel = $"刷怪区 {szMove.Name} ({szMove.XMin:F0}..{szMove.XMax:F0}, {szMove.ZMin:F0}..{szMove.ZMax:F0})";
                }
                break;
            case EntityDragKind.SpawnCorner0:
            case EntityDragKind.SpawnCorner1:
            case EntityDragKind.SpawnCorner2:
            case EntityDragKind.SpawnCorner3:
                var szResize = cat.GetSpawnZonesForMap(_mapId).FirstOrDefault(s => s.Id == _entityDragId);
                if (szResize is not null)
                {
                    if (_entityDragKind is EntityDragKind.SpawnCorner0 or EntityDragKind.SpawnCorner3)
                        szResize.XMin = System.Math.Min(wx, szResize.XMax - 2.0);
                    else
                        szResize.XMax = System.Math.Max(wx, szResize.XMin + 2.0);
                    if (_entityDragKind is EntityDragKind.SpawnCorner0 or EntityDragKind.SpawnCorner1)
                        szResize.ZMin = System.Math.Min(wz, szResize.ZMax - 2.0);
                    else
                        szResize.ZMax = System.Math.Max(wz, szResize.ZMin + 2.0);
                    _overlayNode.SelectedEntityLabel = $"刷怪区 {szResize.Name} ({szResize.XMin:F0}..{szResize.XMax:F0}, {szResize.ZMin:F0}..{szResize.ZMax:F0})";
                }
                break;
        }
        _entitiesDirty = true;
        _dirty = true;
        _overlayNode.QueueRedraw();
        UpdateStatusLabel();
    }

    private bool RunEntitySelftest()
    {
        var npc = GameDataCatalog.Shared.GetNpcsForMap(_mapId).FirstOrDefault();
        if (npc is null)
        {
            GD.PrintErr("[SELFTEST FAIL] No NPC found in map.");
            return false;
        }
        var snap = CaptureSnapshot();
        // Find an actual DeepWater cell from the current baked terrain
        var terrain = GridCodec.Decode(_lastBake!.MapData.Painted!.TerrainGrid, _lastBake.MapData.GridDim * _lastBake.MapData.GridDim);
        int waterIdx = Array.IndexOf(terrain, (byte)PaintTerrainId.DeepWater);
        if (waterIdx < 0)
        {
            GD.PrintErr("[SELFTEST FAIL] No DeepWater cell found in map.");
            return false;
        }
        int dim = _lastBake.MapData.GridDim;
        double wx = -_lastBake.MapData.HalfExtent + (waterIdx % dim + 0.5) * _lastBake.MapData.CellSize;
        double wz = -_lastBake.MapData.HalfExtent + (waterIdx / dim + 0.5) * _lastBake.MapData.CellSize;
        npc.X = wx;
        npc.Z = wz;
        PushUndo(snap);
        RebakeInMemory(applyRender: false);
        bool warned = _lastBake is not null && (_lastBake.Report.Warnings.Any(w => w.Contains(npc.Id)) || _lastBake.Report.Errors.Any(e => e.Contains(npc.Id)));
        if (!warned)
        {
            GD.PrintErr($"[SELFTEST FAIL] Expected reachability warn/error when NPC '{npc.Id}' moved into water.");
            return false;
        }
        PerformUndo();
        bool stillWarned = _lastBake is not null && _lastBake.Report.Errors.Any(e => e.Contains(npc.Id));
        if (stillWarned)
        {
            GD.PrintErr($"[SELFTEST FAIL] NPC '{npc.Id}' still errored after undo.");
            return false;
        }
        return true;
    }
}
