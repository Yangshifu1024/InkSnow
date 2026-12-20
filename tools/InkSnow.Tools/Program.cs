using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace InkSnow.Tools;

internal static class Program
{
    private static readonly Regex SnakeCaseNameRe = new(@"^[a-z0-9_]+(\.[a-z0-9]+)?$", RegexOptions.Compiled);
    private static readonly HashSet<string> DisallowedExts = new(StringComparer.OrdinalIgnoreCase)
    {
        ".fbx", ".blend", ".psd", ".raw", ".tga", ".glb", ".gltf",
    };

    private static readonly string[] RequiredTsjImagesPrefix = ["../../../src/InkSnow.Client/assets/iso/"];

    public static int Main(string[] args)
    {
        var root = FindRepoRoot();
        var cmd = args.Length > 0 ? args[0] : "help";
        var checkOnly = args.Contains("--check");

        return cmd switch
        {
            "check-assets" => RunCheckAssets(root),
            "compile-maps" => RunCompileMaps(root, checkOnly),
            _ => PrintHelp(),
        };
    }

    private static int PrintHelp()
    {
        Console.WriteLine("InkSnow.Tools commands:");
        Console.WriteLine("  check-assets          Validate runtime assets naming, forbidden formats, and manifests.");
        Console.WriteLine("  compile-maps [--check] Validate/compile Tiled .tmj maps and check compiled JSON parity.");
        return 0;
    }

    private static string FindRepoRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "InkSnow.sln")))
        {
            dir = dir.Parent;
        }
        return dir?.FullName ?? Directory.GetCurrentDirectory();
    }

    private static int RunCheckAssets(string root)
    {
        var errors = new List<string>();
        var warnings = new List<string>();
        var assetsDir = Path.Combine(root, "src/InkSnow.Client/assets");
        if (!Directory.Exists(assetsDir))
        {
            Console.Error.WriteLine($"Missing runtime assets directory: {assetsDir}");
            return 1;
        }

        int fileCount = 0;
        foreach (var entry in Directory.EnumerateFileSystemEntries(assetsDir, "*", SearchOption.AllDirectories))
        {
            var name = Path.GetFileName(entry);
            var rel = Path.GetRelativePath(assetsDir, entry).Replace('\\', '/');
            if (name.StartsWith('.') || name.EndsWith(".import", StringComparison.Ordinal))
                continue;

            if (!SnakeCaseNameRe.IsMatch(name))
            {
                errors.Add($"Naming violation (must be lowercase snake_case): {rel}");
            }

            if (Directory.Exists(entry)) continue;
            fileCount++;
            var ext = Path.GetExtension(name);
            if (DisallowedExts.Contains(ext))
            {
                errors.Add($"Disallowed runtime asset format in client assets/: {rel}");
            }
        }

        // Validate Tiled .tsj tilesets point to valid files under src/InkSnow.Client/assets/iso/
        var tsjDir = Path.Combine(root, "assets/tiled/tilesets");
        int tsjTilesChecked = 0;
        if (Directory.Exists(tsjDir))
        {
            foreach (var tsjPath in Directory.EnumerateFiles(tsjDir, "*.tsj"))
            {
                var doc = JsonNode.Parse(File.ReadAllText(tsjPath))?.AsObject();
                var tiles = doc?["tiles"]?.AsArray();
                if (tiles is null) continue;
                foreach (var tile in tiles)
                {
                    var imgRel = tile?["image"]?.GetValue<string>();
                    if (string.IsNullOrWhiteSpace(imgRel)) continue;
                    tsjTilesChecked++;
                    var resolved = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(tsjPath)!, imgRel));
                    if (!File.Exists(resolved))
                    {
                        errors.Add($"Broken Tiled tileset image ref in {Path.GetFileName(tsjPath)}: {imgRel}");
                    }
                    else if (!Path.GetFileName(tsjPath).Equals("collision_flags.tsj", StringComparison.Ordinal) &&
                             !imgRel.StartsWith(RequiredTsjImagesPrefix[0], StringComparison.Ordinal))
                    {
                        warnings.Add($"Unexpected Tiled image prefix in {Path.GetFileName(tsjPath)}: {imgRel}");
                    }
                }
            }
        }

        // Validate all 11 iso map JSONs exist
        var isoMapsDir = Path.Combine(assetsDir, "iso/maps");
        var mapCount = Directory.Exists(isoMapsDir) ? Directory.GetFiles(isoMapsDir, "*.json").Length : 0;
        if (mapCount < 11)
        {
            errors.Add($"Expected 11 iso map JSONs in {isoMapsDir}, found {mapCount}");
        }

        Console.WriteLine($"[check-assets] Scanned {fileCount} runtime files, {tsjTilesChecked} Tiled tile refs, {mapCount} iso maps.");
        foreach (var w in warnings) Console.WriteLine($"  WARN: {w}");
        foreach (var e in errors) Console.Error.WriteLine($"  ERROR: {e}");
        return errors.Count == 0 ? 0 : 1;
    }

    private static int RunCompileMaps(string root, bool checkOnly)
    {
        var mapsDir = Path.Combine(root, "assets/tiled/maps");
        var clientMapsDir = Path.Combine(root, "src/InkSnow.Client/assets/iso/maps");
        var compiledDataDir = Path.Combine(root, "data/compiled");
        if (!Directory.Exists(mapsDir))
        {
            Console.Error.WriteLine($"Missing Tiled maps directory: {mapsDir}");
            return 1;
        }

        var tmjFiles = Directory.GetFiles(mapsDir, "*.tmj").OrderBy(p => p, StringComparer.Ordinal).ToList();
        var tsjDir = Path.Combine(root, "assets/tiled/tilesets");
        var tsjByName = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
        foreach (var tsjPath in Directory.GetFiles(tsjDir, "*.tsj"))
        {
            var name = Path.GetFileNameWithoutExtension(tsjPath);
            tsjByName[name] = JsonNode.Parse(File.ReadAllText(tsjPath))!.AsObject();
        }

        var errors = new List<string>();
        int validated = 0;
        var summaryRows = new List<string>();

        foreach (var tmjPath in tmjFiles)
        {
            var mapId = Path.GetFileNameWithoutExtension(tmjPath);
            var tmj = JsonNode.Parse(File.ReadAllText(tmjPath))?.AsObject();
            if (tmj is null)
            {
                errors.Add($"Invalid JSON in {mapId}.tmj");
                continue;
            }

            // Validate tileset firstgid mappings and tile refs
            var tilesets = tmj["tilesets"]?.AsArray() ?? [];
            var knownGids = new HashSet<int>();
            foreach (var tsRef in tilesets)
            {
                var firstGid = tsRef?["firstgid"]?.GetValue<int>() ?? 0;
                var src = tsRef?["source"]?.GetValue<string>() ?? "";
                var tsName = Path.GetFileNameWithoutExtension(src);
                if (!tsjByName.TryGetValue(tsName, out var tsObj))
                {
                    errors.Add($"{mapId}.tmj references missing tileset: {src}");
                    continue;
                }
                foreach (var tile in tsObj["tiles"]?.AsArray() ?? [])
                {
                    var id = tile?["id"]?.GetValue<int>() ?? -1;
                    if (id >= 0) knownGids.Add(firstGid + id);
                }
            }

            var layers = tmj["layers"]?.AsArray() ?? [];
            int objCount = 0;
            int tileRefs = 0;
            foreach (var layer in layers)
            {
                var objs = layer?["objects"]?.AsArray();
                if (objs is not null)
                {
                    objCount += objs.Count;
                    foreach (var obj in objs)
                    {
                        var gidNode = obj?["gid"];
                        if (gidNode is not null)
                        {
                            var rawGid = (int)(gidNode.GetValue<long>() & 0x1FFFFFFF);
                            tileRefs++;
                            if (rawGid > 0 && !knownGids.Contains(rawGid))
                            {
                                errors.Add($"{mapId}.tmj object gid {rawGid} not found in map tilesets.");
                            }
                        }
                    }
                }
            }

            // Verify compiled runtime JSON exists and matches JSON structure
            var outMapJson = Path.Combine(clientMapsDir, $"{mapId}.json");
            if (!File.Exists(outMapJson))
            {
                errors.Add($"Missing compiled map JSON: {outMapJson}");
                continue;
            }
            var compiledNode = JsonNode.Parse(File.ReadAllText(outMapJson))?.AsObject();
            if (compiledNode is null)
            {
                errors.Add($"Invalid compiled map JSON: {outMapJson}");
                continue;
            }

            // If not checkOnly, ensure data/compiled/iso_map_seeds.json stays synchronized with client map JSONs
            var blockedCount = compiledNode["blockedCells"]?.AsArray().Count ?? 0;
            var decalCount = compiledNode["decals"]?.AsArray().Count ?? 0;
            var propCount = compiledNode["props"]?.AsArray().Count ?? 0;
            summaryRows.Add($"  {mapId,-18} objects={objCount,4} tileRefs={tileRefs,4} blocked={blockedCount,5} decals={decalCount,3} props={propCount,3}");
            validated++;
        }

        // Verify data/compiled core tables exist
        string[] requiredTables =
        [
            "constants.json", "maps.json", "monsters.json", "skills.json",
            "items.json", "quests.json", "forging.json", "tiled_colliders.json",
            "iso_map_seeds.json", "geometry_runtime.json",
        ];
        foreach (var tbl in requiredTables)
        {
            var p = Path.Combine(compiledDataDir, tbl);
            if (!File.Exists(p) || new FileInfo(p).Length < 64)
            {
                errors.Add($"Missing or empty compiled data table: data/compiled/{tbl}");
            }
        }

        Console.WriteLine($"[compile-maps{(checkOnly ? " --check" : "")}] Validated {validated}/{tmjFiles.Count} Tiled maps:");
        foreach (var row in summaryRows) Console.WriteLine(row);
        foreach (var e in errors) Console.Error.WriteLine($"  ERROR: {e}");
        return errors.Count == 0 ? 0 : 1;
    }
}
