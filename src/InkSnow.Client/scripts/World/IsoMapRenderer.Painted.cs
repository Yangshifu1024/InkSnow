using Godot;
using InkSnow.Shared.Data;
using InkSnow.Shared.MapPaint;

namespace InkSnow.Client.World;

public sealed partial class IsoMapRenderer
{
    private static Shader? _splatTerrainShader;

    private static Shader GetSplatTerrainShader()
    {
        if (_splatTerrainShader is not null) return _splatTerrainShader;
        _splatTerrainShader = new Shader
        {
            Code = """
                shader_type canvas_item;

                uniform sampler2D splat : filter_linear, repeat_disable;
                uniform sampler2D splat2 : filter_linear, repeat_disable;
                uniform sampler2D shade : filter_linear, repeat_disable;
                uniform sampler2D tex_ground : source_color, filter_linear, repeat_enable;
                uniform sampler2D tex_path : source_color, filter_linear, repeat_enable;
                uniform sampler2D tex_stone : source_color, filter_linear, repeat_enable;
                uniform sampler2D tex_water : source_color, filter_linear, repeat_enable;
                uniform sampler2D tex_ground_b : source_color, filter_linear, repeat_enable;
                uniform sampler2D tex_ground_c : source_color, filter_linear, repeat_enable;

                uniform float scale_ground = 0.56;
                uniform float scale_path = 0.52;
                uniform float scale_stone = 0.42;
                uniform float scale_water = 0.65;
                uniform float scale_ground_b = 0.56;
                uniform float scale_ground_c = 0.56;
                uniform float ext = 320.0;
                uniform float grid_dim = 320.0;
                uniform vec4 tint : source_color = vec4(1.0, 1.0, 1.0, 1.0);
                uniform vec4 forest_shade_color : source_color = vec4(0.184, 0.365, 0.227, 1.0);
                uniform vec2 water_scroll = vec2(-0.08, 0.04);

                varying vec2 v_map_uv;
                varying vec2 v_iso_pos;

                float hash21(vec2 p) {
                    p = fract(p * vec2(123.34, 456.21));
                    p += dot(p, p + 45.32);
                    return fract(p.x * p.y);
                }

                float vnoise(vec2 p) {
                    vec2 i = floor(p);
                    vec2 f = fract(p);
                    f = f * f * (3.0 - 2.0 * f);
                    float a = hash21(i);
                    float b = hash21(i + vec2(1.0, 0.0));
                    float c = hash21(i + vec2(0.0, 1.0));
                    float d = hash21(i + vec2(1.0, 1.0));
                    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
                }

                void vertex() {
                    v_iso_pos = VERTEX;
                    float wx = (VERTEX.x / 28.0 + VERTEX.y / 14.0) * 0.5;
                    float wz = (VERTEX.y / 14.0 - VERTEX.x / 28.0) * 0.5;
                    v_map_uv = (vec2(wx, wz) + vec2(ext)) / (2.0 * ext);
                }

                void fragment() {
                    // Subtle organic edge wobble (~0.6 cell amplitude)
                    vec2 n_coord = v_map_uv * (grid_dim * 0.45);
                    vec2 wobble = vec2(vnoise(n_coord) - 0.5, vnoise(n_coord + vec2(19.7, 7.3)) - 0.5) * (1.2 / max(1.0, grid_dim));
                    vec2 suv = clamp(v_map_uv + wobble, vec2(0.001), vec2(0.999));

                    vec4 w = texture(splat, suv);
                    vec4 w2 = texture(splat2, suv);
                    float wsum = max(w.r + w.g + w.b + w.a + w2.r + w2.g, 0.0001);
                    w /= wsum;
                    w2.rg /= wsum;

                    vec3 c_ground = texture(tex_ground, v_iso_pos / (512.0 * max(0.1, scale_ground))).rgb;
                    vec3 c_path = texture(tex_path, v_iso_pos / (512.0 * max(0.1, scale_path))).rgb;
                    vec3 c_stone = texture(tex_stone, v_iso_pos / (512.0 * max(0.1, scale_stone))).rgb;
                    vec3 c_ground_b = texture(tex_ground_b, v_iso_pos / (512.0 * max(0.1, scale_ground_b))).rgb;
                    vec3 c_ground_c = texture(tex_ground_c, v_iso_pos / (512.0 * max(0.1, scale_ground_c))).rgb;

                    vec2 wuv = v_iso_pos / (512.0 * max(0.1, scale_water)) + TIME * water_scroll;
                    float wave = sin(wuv.y * 28.0 + TIME * 2.4) * 0.008;
                    vec3 c_water_raw = texture(tex_water, vec2(wuv.x + wave, wuv.y)).rgb;
                    float sparkle = smoothstep(0.72, 0.98, sin((wuv.x * 18.0 + wuv.y * 10.0) + TIME * 3.1) * 0.5 + 0.5) * 0.16;
                    vec3 c_water = c_water_raw * vec3(0.75, 0.94, 0.98) + sparkle;

                    vec3 blended = c_ground * w.r + c_path * w.g + c_stone * w.b + c_water * w.a + c_ground_b * w2.r + c_ground_c * w2.g;
                    // Gentle shore foam/edge darkening where water mixes with land
                    float shore_band = smoothstep(0.08, 0.45, w.a) * (1.0 - smoothstep(0.45, 0.92, w.a));
                    blended = mix(blended, blended * vec3(0.86, 0.92, 0.92) + vec3(0.05, 0.08, 0.09), shore_band * 0.55);

                    blended *= tint.rgb;
                    float sh = texture(shade, suv).r;
                    blended = mix(blended, forest_shade_color.rgb, sh * 0.35);

                    COLOR = vec4(blended, 1.0);
                }
                """,
        };
        return _splatTerrainShader;
    }

    private void LoadPaintedGround(IsoMapData mapData)
    {
        var spec = mapData.Painted!;
        int dim = mapData.GridDim;
        int expectedLen = dim * dim;
        var terrain = GridCodec.Decode(spec.TerrainGrid, expectedLen);
        var splatRgba = PaintTerrain.BuildSplatRgba(terrain);
        var splat2Rgba = PaintTerrain.BuildSplat2Rgba(terrain);
        var shadeL8 = PaintTerrain.BuildShadeL8(terrain);

        var splatImg = Image.CreateFromData(dim, dim, false, Image.Format.Rgba8, splatRgba);
        var splatTex = ImageTexture.CreateFromImage(splatImg);
        var splat2Img = Image.CreateFromData(dim, dim, false, Image.Format.Rgba8, splat2Rgba);
        var splat2Tex = ImageTexture.CreateFromImage(splat2Img);
        var shadeImg = Image.CreateFromData(dim, dim, false, Image.Format.L8, shadeL8);
        var shadeTex = ImageTexture.CreateFromImage(shadeImg);

        var reg = IsoAssetRegistry.Shared;
        var gKey = string.IsNullOrEmpty(spec.Materials.Ground) ? "grass" : spec.Materials.Ground;
        var pKey = string.IsNullOrEmpty(spec.Materials.Path) ? "earth" : spec.Materials.Path;
        var sKey = string.IsNullOrEmpty(spec.Materials.Stone) ? "stone" : spec.Materials.Stone;
        var wKey = string.IsNullOrEmpty(spec.Materials.Water) ? "creek_water" : spec.Materials.Water;
        var gbKey = string.IsNullOrEmpty(spec.Materials.GroundB) ? gKey : spec.Materials.GroundB;
        var gcKey = string.IsNullOrEmpty(spec.Materials.GroundC) ? gKey : spec.Materials.GroundC;

        var texGround = reg.GetTileTexture(gKey) ?? reg.GetTileTexture("grass");
        var texPath = reg.GetTileTexture(pKey) ?? texGround;
        var texStone = reg.GetTileTexture(sKey) ?? texGround;
        var texWater = reg.GetTileTexture(wKey) ?? texGround;
        var texGroundB = (reg.TileDefs.ContainsKey(gbKey) ? reg.GetTileTexture(gbKey) : null) ?? texGround;
        var texGroundC = (reg.TileDefs.ContainsKey(gcKey) ? reg.GetTileTexture(gcKey) : null) ?? texGround;

        float ScaleOf(string key, float fallback) =>
            reg.TileDefs.TryGetValue(key, out var td) ? td.TileScale : fallback;
        float gScale = ScaleOf(gKey, 0.56f);

        var mat = new ShaderMaterial { Shader = GetSplatTerrainShader() };
        mat.SetShaderParameter("splat", splatTex);
        mat.SetShaderParameter("splat2", splat2Tex);
        mat.SetShaderParameter("shade", shadeTex);
        if (texGround is not null) mat.SetShaderParameter("tex_ground", texGround);
        if (texPath is not null) mat.SetShaderParameter("tex_path", texPath);
        if (texStone is not null) mat.SetShaderParameter("tex_stone", texStone);
        if (texWater is not null) mat.SetShaderParameter("tex_water", texWater);
        if (texGroundB is not null) mat.SetShaderParameter("tex_ground_b", texGroundB);
        if (texGroundC is not null) mat.SetShaderParameter("tex_ground_c", texGroundC);
        mat.SetShaderParameter("scale_ground", gScale);
        mat.SetShaderParameter("scale_path", ScaleOf(pKey, 0.52f));
        mat.SetShaderParameter("scale_stone", ScaleOf(sKey, 0.42f));
        mat.SetShaderParameter("scale_water", ScaleOf(wKey, 0.65f));
        mat.SetShaderParameter("scale_ground_b", reg.TileDefs.ContainsKey(gbKey) ? ScaleOf(gbKey, gScale) : gScale);
        mat.SetShaderParameter("scale_ground_c", reg.TileDefs.ContainsKey(gcKey) ? ScaleOf(gcKey, gScale) : gScale);
        mat.SetShaderParameter("ext", (float)mapData.HalfExtent);
        mat.SetShaderParameter("grid_dim", (float)dim);
        mat.SetShaderParameter("tint", Color.FromHtml(string.IsNullOrEmpty(spec.TintHex) ? "#ffffff" : spec.TintHex));
        mat.SetShaderParameter("forest_shade_color", Color.FromHtml(string.IsNullOrEmpty(spec.ForestShadeHex) ? "#2f5d3a" : spec.ForestShadeHex));

        var ext = (float)mapData.HalfExtent;
        Vector2[] corners =
        [
            ToIso(-ext, -ext),
            ToIso(ext, -ext),
            ToIso(ext, ext),
            ToIso(-ext, ext),
        ];
        var poly = new Polygon2D
        {
            Name = "PaintedTerrainSplat",
            Polygon = corners,
            Material = mat,
            TextureFilter = TextureFilterEnum.Linear,
        };
        GroundLayer.AddChild(poly);
    }
}
