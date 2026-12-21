using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace InkSnow.Shared.MapPaint;

public sealed class WorldDataWriter
{
    private static readonly JsonSerializerOptions WriteOpts = new()
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private readonly JsonNode _root;
    private readonly bool _hadTrailingNewline;

    private WorldDataWriter(JsonNode root, bool hadTrailingNewline)
    {
        _root = root;
        _hadTrailingNewline = hadTrailingNewline;
    }

    public static WorldDataWriter Load(string path)
    {
        var raw = File.ReadAllText(path, Encoding.UTF8);
        bool trailingNl = raw.EndsWith('\n');
        var node = JsonNode.Parse(raw) ?? throw new InvalidDataException($"Invalid JSON: {path}");
        return new WorldDataWriter(node, trailingNl);
    }

    public string Serialize()
    {
        var json = _root.ToJsonString(WriteOpts);
        return _hadTrailingNewline ? json + "\n" : json;
    }

    public void Save(string path)
    {
        File.WriteAllText(path, Serialize(), Encoding.UTF8);
    }

    public bool SetNpcPos(string npcId, double x, double z)
    {
        var npcs = _root["WORLD_NPCS"]?.AsObject();
        if (npcs is null || !npcs.TryGetPropertyValue(npcId, out var node) || node is not JsonObject obj)
            return false;
        obj["x"] = RoundNode(x);
        obj["z"] = RoundNode(z);
        return true;
    }

    public bool SetSpawnZone(string zoneId, double xMin, double xMax, double zMin, double zMax)
    {
        var zones = _root["SPAWN_ZONES"]?.AsArray();
        if (zones is null) return false;
        foreach (var item in zones)
        {
            if (item is not JsonObject obj) continue;
            if (obj["id"]?.GetValue<string>() != zoneId) continue;
            obj["xMin"] = RoundNode(xMin);
            obj["xMax"] = RoundNode(xMax);
            obj["zMin"] = RoundNode(zMin);
            obj["zMax"] = RoundNode(zMax);
            return true;
        }
        return false;
    }

    public bool SetSafeZone(string mapId, double x, double z, double radius)
    {
        var maps = _root["WORLD_MAPS"]?.AsObject();
        if (maps is null || !maps.TryGetPropertyValue(mapId, out var mapNode) || mapNode is not JsonObject mapObj)
            return false;
        var safe = mapObj["safeZone"]?.AsObject();
        if (safe is null) return false;
        safe["x"] = RoundNode(x);
        safe["z"] = RoundNode(z);
        safe["radius"] = RoundNode(radius);
        return true;
    }

    private static JsonNode RoundNode(double v)
    {
        double r = System.Math.Round(v, 1);
        if (System.Math.Abs(r - System.Math.Round(r)) < 1e-9)
            return JsonValue.Create((long)System.Math.Round(r));
        return JsonValue.Create(r);
    }
}
