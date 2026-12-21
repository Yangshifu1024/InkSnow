namespace InkSnow.Shared.Data;

/// <summary>客户端和资源检查共用物品模板到美术分档的映射。</summary>
public static class IconPaths
{
    public static string ItemKey(string id, string faction = "none")
    {
        var index = id.LastIndexOf("_lv", StringComparison.Ordinal);
        if (index < 0 || !int.TryParse(id.AsSpan(index + 3), out var level)) return id;
        var prefix = id[..index];
        var side = faction == "evil" ? "evil" : "righteous";
        int tier = System.Math.Clamp(level / 20 + 1, 1, 5);
        if (prefix == "cloak") return $"cloak_t{System.Math.Min(6, level / 20 + 1)}_{side}";
        if (prefix == "blade_wp") return $"{id}_{side}";
        if (prefix.EndsWith("_wp", StringComparison.Ordinal))
            return level < 10 ? $"{prefix}_t0" : $"{prefix}_t{tier}_{side}";
        if (level >= 10 && (prefix.EndsWith("_ar") || prefix.EndsWith("_gl") || prefix.EndsWith("_bt")))
            return $"{prefix}_t{tier}";
        return id;
    }
}
