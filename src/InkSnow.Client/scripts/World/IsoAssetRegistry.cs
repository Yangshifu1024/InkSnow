using System.Collections.Concurrent;
using System.Text.Json;
using Godot;

namespace InkSnow.Client.World;

public sealed record SpriteStateSpec(int StartCol, int Count, float Fps);

public sealed class LoadedSpriteSheet
{
    public required string Key { get; init; }
    public required Texture2D BaseTexture { get; init; }
    public required int FrameWidth { get; init; }
    public required int FrameHeight { get; init; }
    public required int Cols { get; init; }
    public required int ColsPerRow { get; init; }
    public required int Rows { get; init; }
    public required float AnchorX { get; init; }
    public required float AnchorY { get; init; }
    public required float StandingHeightPx { get; init; }
    public required bool SplitWeapon { get; init; }
    public required bool PixelArt { get; init; }
    public required Dictionary<string, SpriteStateSpec> States { get; init; }

    private readonly AtlasTexture?[,] _cache;

    public LoadedSpriteSheet(int rows, int cols)
    {
        _cache = new AtlasTexture?[rows, cols];
    }

    public AtlasTexture? GetFrame(int dir, int col)
    {
        if (dir < 0 || dir >= Rows || col < 0 || col >= Cols) return null;
        var cached = _cache[dir, col];
        if (cached is not null) return cached;
        int cpr = ColsPerRow > 0 ? ColsPerRow : Cols;
        int foldRows = (int)Math.Ceiling(Cols / (double)cpr);
        int localRow = col / cpr;
        int localCol = col % cpr;
        int texRow = dir * foldRows + localRow;
        var region = new Rect2(localCol * FrameWidth, texRow * FrameHeight, FrameWidth, FrameHeight);
        var atlas = new AtlasTexture { Atlas = BaseTexture, Region = region };
        _cache[dir, col] = atlas;
        return atlas;
    }

    public AtlasTexture? GetStateFrame(int dir, string state, double animTime)
    {
        if (!States.TryGetValue(state, out var spec))
            spec = States.Values.FirstOrDefault() ?? new SpriteStateSpec(0, 1, 1);
        int idx = state is "fall" or "death"
            ? Math.Min(spec.Count - 1, (int)Math.Floor(animTime))
            : Math.Abs((int)Math.Floor(animTime)) % Math.Max(1, spec.Count);
        return GetFrame(dir, spec.StartCol + Math.Max(0, idx));
    }
}

public sealed record ManifestAssetEntry(
    string ImagePath,
    string? Label,
    int Width,
    int Height,
    float AnchorX,
    float AnchorY,
    float WorldUnitsWidth,
    bool Sway,
    bool PixelArt,
    bool HasBakedPlaque = false);

public sealed record TileManifestEntry(string ImagePath, float TileScale, bool PixelArt);

public sealed record MonsterManifestEntry(
    string ImagePath,
    int Width,
    int Height,
    float AnchorX,
    float AnchorY,
    string? SheetMetaJson);

public sealed class IsoAssetRegistry
{
    public static IsoAssetRegistry Shared { get; } = new();

    private static readonly JsonSerializerOptions JsonOpts = new() { PropertyNameCaseInsensitive = true };

    public Dictionary<string, TileManifestEntry> TileDefs { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, ManifestAssetEntry> Buildings { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, ManifestAssetEntry> Landmarks { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, ManifestAssetEntry> Props { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, ManifestAssetEntry> Npcs { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, MonsterManifestEntry> MonsterDefs { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, string> CharacterManifest { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, string> WeaponManifest { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, string> CloakManifest { get; } = new(StringComparer.Ordinal);

    private const int MaxCachedHeavySheets = 16;

    private readonly Dictionary<string, Texture2D?> _texCache = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> _iconPathIndex = new(StringComparer.Ordinal);
    private readonly Dictionary<string, LoadedSpriteSheet?> _sheetCache = new(StringComparer.Ordinal);
    private readonly LinkedList<string> _sheetLru = new();
    private readonly Dictionary<string, LinkedListNode<string>> _sheetLruNodes = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> _sheetTexPaths = new(StringComparer.Ordinal);
    private readonly Dictionary<(string Sect, string Gender, int JobTier, string Faction), LoadedSpriteSheet?> _charLookupCache = new();
    private readonly Dictionary<(string WeaponItemId, string Sect, string Faction), LoadedSpriteSheet?> _weaponLookupCache = new();
    private readonly Dictionary<(string CloakId, string Faction), LoadedSpriteSheet?> _cloakLookupCache = new();
    private bool _initialized;

    private void TouchSheetLru(string cacheKey)
    {
        if (_sheetLruNodes.TryGetValue(cacheKey, out var node))
        {
            if (node == _sheetLru.First) return;
            _sheetLru.Remove(node);
            _sheetLru.AddFirst(node);
        }
    }

    private void RegisterSheetLru(string cacheKey, string imgPath)
    {
        if (_sheetLruNodes.TryGetValue(cacheKey, out var existing))
        {
            _sheetLru.Remove(existing);
            _sheetLru.AddFirst(existing);
        }
        else
        {
            var node = _sheetLru.AddFirst(cacheKey);
            _sheetLruNodes[cacheKey] = node;
        }
        _sheetTexPaths[cacheKey] = imgPath;
        while (_sheetLru.Count > MaxCachedHeavySheets && _sheetLru.Last is { } tail)
        {
            EvictSheet(tail.Value);
        }
    }

    private void EvictSheet(string key)
    {
        if (_sheetLruNodes.TryGetValue(key, out var node))
        {
            _sheetLru.Remove(node);
            _sheetLruNodes.Remove(key);
        }
        _sheetTexPaths.Remove(key, out var imgPath);
        if (_sheetCache.Remove(key, out var sheet) && sheet is not null)
        {
            PruneLookupCache(_charLookupCache, sheet);
            PruneLookupCache(_weaponLookupCache, sheet);
            PruneLookupCache(_cloakLookupCache, sheet);
            if (!string.IsNullOrEmpty(imgPath) && !_sheetTexPaths.ContainsValue(imgPath))
                _texCache.Remove(imgPath);
        }
    }

    private static void PruneLookupCache<TKey>(Dictionary<TKey, LoadedSpriteSheet?> cache, LoadedSpriteSheet target) where TKey : notnull
    {
        List<TKey>? toRemove = null;
        foreach (var kv in cache)
        {
            if (ReferenceEquals(kv.Value, target))
            {
                toRemove ??= [];
                toRemove.Add(kv.Key);
            }
        }
        if (toRemove is null) return;
        for (int i = 0; i < toRemove.Count; i++)
            cache.Remove(toRemove[i]);
    }

    public void ClearHeavySheetCache()
    {
        while (_sheetLru.Last is { } tail)
            EvictSheet(tail.Value);
        _charLookupCache.Clear();
        _weaponLookupCache.Clear();
        _cloakLookupCache.Clear();
    }

    public void EvictTexture(string resOrWebPath) => _texCache.Remove(resOrWebPath);

    public void EnsureInitialized()
    {
        if (_initialized) return;
        _initialized = true;
        LoadTileManifest("res://assets/iso/tiles/tiles_manifest.json");
        LoadStaticManifest("res://assets/iso/buildings/buildings_manifest.json", Buildings);
        LoadStaticManifest("res://assets/iso/landmarks/landmarks_manifest.json", Landmarks);
        LoadStaticManifest("res://assets/iso/props/props_manifest.json", Props);
        LoadStaticManifest("res://assets/iso/npcs/npcs_manifest.json", Npcs);
        LoadMonsterManifest("res://assets/iso/monsters/monsters_manifest.json");
        LoadStringManifest("res://assets/iso/characters/characters_manifest.json", CharacterManifest);
        LoadStringManifest("res://assets/iso/weapons/weapons_manifest.json", WeaponManifest);
        LoadStringManifest("res://assets/iso/cloaks/cloaks_manifest.json", CloakManifest);
        BuildIconIndex();
    }

    private void BuildIconIndex()
    {
        string[] subdirs = ["weapons", "equipment", "armors", "cloaks", "potions", "materials"];
        foreach (var d in subdirs)
        {
            var absDir = ProjectSettings.GlobalizePath($"res://assets/iso/icons/{d}");
            if (!Directory.Exists(absDir)) continue;
            foreach (var file in Directory.EnumerateFiles(absDir, "*.png"))
            {
                var id = Path.GetFileNameWithoutExtension(file);
                if (!string.IsNullOrEmpty(id) && !_iconPathIndex.ContainsKey(id))
                    _iconPathIndex[id] = $"res://assets/iso/icons/{d}/{id}.png";
            }
        }
    }

    public void PreloadTexturesParallel(IEnumerable<string> resOrWebPaths)
    {
        var pending = new List<(string Key, string AbsPath)>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var p in resOrWebPaths)
        {
            if (string.IsNullOrEmpty(p) || !seen.Add(p) || _texCache.ContainsKey(p)) continue;
            var abs = ResolveAssetPath(p);
            if (!File.Exists(abs))
            {
                _texCache[p] = null;
                continue;
            }
            pending.Add((p, abs));
        }
        if (pending.Count == 0) return;

        var decoded = new ConcurrentDictionary<string, Image?>(StringComparer.Ordinal);
        Parallel.ForEach(pending, item =>
        {
            try
            {
                var img = Image.LoadFromFile(item.AbsPath);
                decoded[item.Key] = img is not null && !img.IsEmpty() ? img : null;
            }
            catch
            {
                decoded[item.Key] = null;
            }
        });

        foreach (var kv in decoded)
        {
            if (kv.Value is not null)
            {
                _texCache[kv.Key] = ImageTexture.CreateFromImage(kv.Value);
                kv.Value.Dispose();
            }
            else
            {
                _texCache[kv.Key] = null;
            }
        }
    }

    public static string ResolveAssetPath(string webRelPath)
    {
        var clean = webRelPath.Trim();
        if (clean.StartsWith("./assets/", StringComparison.Ordinal))
            clean = "res://assets/" + clean["./assets/".Length..];
        else if (clean.StartsWith("/assets/", StringComparison.Ordinal))
            clean = "res://assets/" + clean["/assets/".Length..];
        return ProjectSettings.GlobalizePath(clean);
    }

    private Texture2D? GetSheetTexture(string resOrWebPath, bool allowHalfScale, out string texKey, out float appliedScale)
    {
        texKey = allowHalfScale ? $"half::{resOrWebPath}" : resOrWebPath;
        if (_texCache.TryGetValue(texKey, out var cached))
        {
            appliedScale = allowHalfScale && cached is not null ? 0.5f : 1f;
            return cached;
        }
        if (allowHalfScale && _texCache.TryGetValue(resOrWebPath, out var fullCached) && fullCached is not null)
        {
            texKey = resOrWebPath;
            appliedScale = 1f;
            return fullCached;
        }
        var abs = ResolveAssetPath(resOrWebPath);
        if (!File.Exists(abs))
        {
            _texCache[texKey] = null;
            appliedScale = 1f;
            return null;
        }
        try
        {
            using var img = Image.LoadFromFile(abs);
            if (img is null || img.IsEmpty())
            {
                _texCache[texKey] = null;
                appliedScale = 1f;
                return null;
            }
            if (allowHalfScale && (img.GetWidth() >= 2048 || img.GetHeight() >= 2048))
            {
                img.Resize(Math.Max(1, img.GetWidth() / 2), Math.Max(1, img.GetHeight() / 2), Image.Interpolation.Bilinear);
                appliedScale = 0.5f;
            }
            else
            {
                texKey = resOrWebPath;
                appliedScale = 1f;
            }
            var tex = ImageTexture.CreateFromImage(img);
            _texCache[texKey] = tex;
            return tex;
        }
        catch
        {
            _texCache[texKey] = null;
            appliedScale = 1f;
            return null;
        }
    }

    public Texture2D? GetTexture(string resOrWebPath)
    {
        if (_texCache.TryGetValue(resOrWebPath, out var cached)) return cached;
        var abs = ResolveAssetPath(resOrWebPath);
        if (!File.Exists(abs))
        {
            _texCache[resOrWebPath] = null;
            return null;
        }
        try
        {
            using var img = Image.LoadFromFile(abs);
            if (img is null || img.IsEmpty())
            {
                _texCache[resOrWebPath] = null;
                return null;
            }
            var tex = ImageTexture.CreateFromImage(img);
            _texCache[resOrWebPath] = tex;
            return tex;
        }
        catch
        {
            _texCache[resOrWebPath] = null;
            return null;
        }
    }

    public Texture2D? GetTileTexture(string key) =>
        TileDefs.TryGetValue(key, out var e) ? GetTexture(e.ImagePath) : null;

    public Texture2D? GetBuildingTexture(string key) =>
        Buildings.TryGetValue(key, out var e) ? GetTexture(e.ImagePath) : null;

    public Texture2D? GetLandmarkTexture(string key) =>
        Landmarks.TryGetValue(key, out var e) ? GetTexture(e.ImagePath) : null;

    public Texture2D? GetPropTexture(string key) =>
        Props.TryGetValue(key, out var e) ? GetTexture(e.ImagePath) : null;

    public Texture2D? GetNpcTexture(string key) =>
        Npcs.TryGetValue(key, out var e) ? GetTexture(e.ImagePath) : null;

    public LoadedSpriteSheet? GetCharacterSheet(string sect, string gender, int jobTier, string faction)
    {
        EnsureInitialized();
        var g = gender == "female" ? "female" : "male";
        var cacheKey = (sect, g, jobTier, faction);
        if (_charLookupCache.TryGetValue(cacheKey, out var cached))
        {
            if (cached is not null) TouchSheetLru(cached.Key);
            return cached;
        }
        string[] candidates =
        [
            jobTier >= 1 && faction is "righteous" or "evil" ? $"{sect}_{g}_t{jobTier}_{faction}" : "",
            $"{sect}_{g}_t{jobTier}_righteous",
            $"{sect}_{g}_t0",
            $"blade_{g}_t0",
            "blade_male_t0",
        ];
        LoadedSpriteSheet? found = null;
        foreach (var k in candidates)
        {
            if (string.IsNullOrEmpty(k)) continue;
            if (CharacterManifest.TryGetValue(k, out var metaPath))
            {
                found = LoadSheetFromMetaJson(k, metaPath);
                break;
            }
        }
        _charLookupCache[cacheKey] = found;
        return found;
    }

    public LoadedSpriteSheet? GetWeaponSheet(string? weaponItemId, string sect, string faction)
    {
        EnsureInitialized();
        var fac = faction is "righteous" or "evil" ? faction : "righteous";
        var cacheKey = (weaponItemId ?? string.Empty, sect, fac);
        if (_weaponLookupCache.TryGetValue(cacheKey, out var cached))
        {
            if (cached is not null) TouchSheetLru(cached.Key);
            return cached;
        }
        string[] candidates =
        [
            !string.IsNullOrEmpty(weaponItemId) ? $"{weaponItemId}_{fac}" : "",
            weaponItemId ?? "",
            InkSnow.Shared.Data.IconPaths.ItemKey(weaponItemId ?? "", fac),
            $"{sect}_wp_t0",
            "blade_wp_lv1",
        ];
        LoadedSpriteSheet? found = null;
        foreach (var k in candidates)
        {
            if (string.IsNullOrEmpty(k)) continue;
            if (WeaponManifest.TryGetValue(k, out var metaPath))
            {
                found = LoadSheetFromMetaJson("wp_" + k, metaPath);
                break;
            }
        }
        _weaponLookupCache[cacheKey] = found;
        return found;
    }

    public LoadedSpriteSheet? GetCloakSheet(string? cloakId, string faction)
    {
        if (string.IsNullOrEmpty(cloakId)) return null;
        EnsureInitialized();
        var fac = faction is "righteous" or "evil" ? faction : "righteous";
        var cacheKey = (cloakId, fac);
        if (_cloakLookupCache.TryGetValue(cacheKey, out var cached))
        {
            if (cached is not null) TouchSheetLru(cached.Key);
            return cached;
        }
        string[] candidates = [$"{cloakId}_{fac}", cloakId];
        LoadedSpriteSheet? found = null;
        foreach (var k in candidates)
        {
            if (CloakManifest.TryGetValue(k, out var metaPath))
            {
                found = LoadSheetFromMetaJson("clk_" + k, metaPath);
                break;
            }
        }
        _cloakLookupCache[cacheKey] = found;
        return found;
    }

    public LoadedSpriteSheet? GetMonsterSheet(string templateId)
    {
        EnsureInitialized();
        var cacheKey = "mon_" + templateId;
        if (_sheetCache.TryGetValue(cacheKey, out var cached))
        {
            if (cached is not null) TouchSheetLru(cached.Key);
            return cached;
        }
        if (!MonsterDefs.TryGetValue(templateId, out var def) || string.IsNullOrEmpty(def.SheetMetaJson))
        {
            _sheetCache[cacheKey] = null;
            return null;
        }
        try
        {
            using var doc = JsonDocument.Parse(def.SheetMetaJson);
            var root = doc.RootElement;
            var imgPath = root.GetProperty("image").GetString() ?? "";
            int fw = root.GetProperty("frameWidth").GetInt32();
            int fh = root.GetProperty("frameHeight").GetInt32();
            bool canHalf = (fw % 2 == 0) && (fh % 2 == 0);
            var tex = GetSheetTexture(imgPath, canHalf, out var texKey, out var texScale);
            if (tex is null) { _sheetCache[cacheKey] = null; return null; }
            int cols = root.GetProperty("cols").GetInt32();
            int cpr = root.TryGetProperty("colsPerRow", out var cprEl) ? cprEl.GetInt32() : cols;
            int rows = root.GetProperty("rows").GetInt32();
            float ax = root.TryGetProperty("anchorX", out var axEl) ? (float)axEl.GetDouble() : 0.5f;
            float ay = root.TryGetProperty("anchorY", out var ayEl) ? (float)ayEl.GetDouble() : 0.7f;
            float sh = root.TryGetProperty("targetHeightPx", out var shEl) ? (float)shEl.GetDouble() : 140f;
            var states = new Dictionary<string, SpriteStateSpec>(StringComparer.Ordinal);
            if (root.TryGetProperty("states", out var stEl))
            {
                foreach (var prop in stEl.EnumerateObject())
                {
                    states[prop.Name] = new SpriteStateSpec(
                        prop.Value.GetProperty("startCol").GetInt32(),
                        prop.Value.GetProperty("count").GetInt32(),
                        (float)prop.Value.GetProperty("fps").GetDouble());
                }
            }
            var sheet = new LoadedSpriteSheet(rows, cols)
            {
                Key = cacheKey,
                BaseTexture = tex,
                FrameWidth = (int)MathF.Round(fw * texScale),
                FrameHeight = (int)MathF.Round(fh * texScale),
                Cols = cols,
                ColsPerRow = cpr,
                Rows = rows,
                AnchorX = ax,
                AnchorY = ay,
                StandingHeightPx = sh * texScale,
                SplitWeapon = false,
                PixelArt = false,
                States = states,
            };
            _sheetCache[cacheKey] = sheet;
            RegisterSheetLru(cacheKey, texKey);
            return sheet;
        }
        catch
        {
            _sheetCache[cacheKey] = null;
            return null;
        }
    }

    public Texture2D? GetItemIcon(string itemId, string category, string faction = "none")
    {
        EnsureInitialized();
        if (_iconPathIndex.TryGetValue(InkSnow.Shared.Data.IconPaths.ItemKey(itemId, faction), out var resPath))
            return GetTexture(resPath);
        return null;
    }

    public Texture2D? GetSkillIcon(string skillId) =>
        GetTexture($"res://assets/iso/icons/skills/{skillId}.png")
        ?? GetTexture($"res://assets/iso/icons/skills/{skillId}.svg");

    public Texture2D? GetMinimapTexture(string mapId) =>
        GetTexture($"res://assets/iso/ui/{mapId}_map.png");

    public Texture2D? GetPortraitTexture(string sect, string gender) =>
        GetTexture($"res://assets/iso/ui/portrait_{sect}_{gender}.png")
        ?? GetTexture($"res://assets/iso/ui/portrait_blade_{gender}.png");

    private LoadedSpriteSheet? LoadSheetFromMetaJson(string cacheKey, string metaPath)
    {
        if (_sheetCache.TryGetValue(cacheKey, out var cached))
        {
            if (cached is not null) TouchSheetLru(cached.Key);
            return cached;
        }
        var abs = ResolveAssetPath(metaPath);
        if (!File.Exists(abs)) { _sheetCache[cacheKey] = null; return null; }
        try
        {
            using var doc = JsonDocument.Parse(File.ReadAllText(abs));
            var root = doc.RootElement;
            var imgPath = root.GetProperty("image").GetString() ?? "";
            int fw = root.GetProperty("frameWidth").GetInt32();
            int fh = root.GetProperty("frameHeight").GetInt32();
            int cols = root.GetProperty("cols").GetInt32();
            int cpr = root.TryGetProperty("colsPerRow", out var cprEl) ? cprEl.GetInt32() : cols;
            int rows = root.GetProperty("rows").GetInt32();
            float ax = root.TryGetProperty("anchorX", out var axEl) ? (float)axEl.GetDouble() : 0.5f;
            float ay = root.TryGetProperty("anchorY", out var ayEl) ? (float)ayEl.GetDouble() : 0.66f;
            float sh = root.TryGetProperty("standingHeightPx", out var shEl) ? (float)shEl.GetDouble() : 135f;
            bool split = root.TryGetProperty("splitWeapon", out var swEl) && swEl.GetBoolean();
            bool pixel = root.TryGetProperty("pixelArt", out var pxEl) && pxEl.GetBoolean();
            bool canHalf = !pixel && (fw % 2 == 0) && (fh % 2 == 0);
            var tex = GetSheetTexture(imgPath, canHalf, out var texKey, out var texScale);
            if (tex is null) { _sheetCache[cacheKey] = null; return null; }
            var states = new Dictionary<string, SpriteStateSpec>(StringComparer.Ordinal);
            if (root.TryGetProperty("states", out var stEl))
            {
                foreach (var prop in stEl.EnumerateObject())
                {
                    states[prop.Name] = new SpriteStateSpec(
                        prop.Value.GetProperty("startCol").GetInt32(),
                        prop.Value.GetProperty("count").GetInt32(),
                        (float)prop.Value.GetProperty("fps").GetDouble());
                }
            }
            var sheet = new LoadedSpriteSheet(rows, cols)
            {
                Key = cacheKey,
                BaseTexture = tex,
                FrameWidth = (int)MathF.Round(fw * texScale),
                FrameHeight = (int)MathF.Round(fh * texScale),
                Cols = cols,
                ColsPerRow = cpr,
                Rows = rows,
                AnchorX = ax,
                AnchorY = ay,
                StandingHeightPx = sh * texScale,
                SplitWeapon = split,
                PixelArt = pixel,
                States = states,
            };
            _sheetCache[cacheKey] = sheet;
            RegisterSheetLru(cacheKey, texKey);
            return sheet;
        }
        catch
        {
            _sheetCache[cacheKey] = null;
            return null;
        }
    }

    private void LoadTileManifest(string resPath)
    {
        var abs = ProjectSettings.GlobalizePath(resPath);
        if (!File.Exists(abs)) return;
        using var doc = JsonDocument.Parse(File.ReadAllText(abs));
        foreach (var p in doc.RootElement.EnumerateObject())
        {
            var e = p.Value;
            TileDefs[p.Name] = new TileManifestEntry(
                e.GetProperty("image").GetString() ?? "",
                e.TryGetProperty("tileScale", out var ts) ? (float)ts.GetDouble() : 0.6f,
                e.TryGetProperty("pixelArt", out var px) && px.GetBoolean());
        }
    }

    private static void LoadStaticManifest(string resPath, Dictionary<string, ManifestAssetEntry> target)
    {
        var abs = ProjectSettings.GlobalizePath(resPath);
        if (!File.Exists(abs)) return;
        using var doc = JsonDocument.Parse(File.ReadAllText(abs));
        foreach (var p in doc.RootElement.EnumerateObject())
        {
            var e = p.Value;
            target[p.Name] = new ManifestAssetEntry(
                e.GetProperty("image").GetString() ?? "",
                e.TryGetProperty("label", out var lbl) ? lbl.GetString() : null,
                e.TryGetProperty("width", out var w) ? w.GetInt32() : 100,
                e.TryGetProperty("height", out var h) ? h.GetInt32() : 100,
                e.TryGetProperty("anchorX", out var ax) ? (float)ax.GetDouble() : 0.5f,
                e.TryGetProperty("anchorY", out var ay) ? (float)ay.GetDouble() : 0.9f,
                e.TryGetProperty("worldUnitsWidth", out var ww) ? (float)ww.GetDouble() : 6f,
                e.TryGetProperty("sway", out var sw) && sw.GetBoolean(),
                e.TryGetProperty("pixelArt", out var px) && px.GetBoolean(),
                e.TryGetProperty("hasBakedPlaque", out var bp) && bp.GetBoolean());
        }
    }

    private void LoadMonsterManifest(string resPath)
    {
        var abs = ProjectSettings.GlobalizePath(resPath);
        if (!File.Exists(abs)) return;
        using var doc = JsonDocument.Parse(File.ReadAllText(abs));
        foreach (var p in doc.RootElement.EnumerateObject())
        {
            var e = p.Value;
            MonsterDefs[p.Name] = new MonsterManifestEntry(
                e.GetProperty("image").GetString() ?? "",
                e.TryGetProperty("width", out var w) ? w.GetInt32() : 96,
                e.TryGetProperty("height", out var h) ? h.GetInt32() : 96,
                e.TryGetProperty("anchorX", out var ax) ? (float)ax.GetDouble() : 0.5f,
                e.TryGetProperty("anchorY", out var ay) ? (float)ay.GetDouble() : 0.9f,
                e.TryGetProperty("sheet", out var sh) ? sh.GetRawText() : null);
        }
    }

    private static void LoadStringManifest(string resPath, Dictionary<string, string> target)
    {
        var abs = ProjectSettings.GlobalizePath(resPath);
        if (!File.Exists(abs)) return;
        using var doc = JsonDocument.Parse(File.ReadAllText(abs));
        foreach (var p in doc.RootElement.EnumerateObject())
        {
            var v = p.Value.GetString();
            if (!string.IsNullOrEmpty(v)) target[p.Name] = v;
        }
    }
}
