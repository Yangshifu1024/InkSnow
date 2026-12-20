using Godot;

namespace InkSnow.Client.Audio;

public sealed partial class AudioManager : Node
{
    public static AudioManager? Instance { get; private set; }
    private AudioStreamPlayer _bgmPlayer = null!;
    private readonly List<AudioStreamPlayer> _sfxPool = [];
    private readonly Dictionary<string, AudioStream> _cache = new(StringComparer.Ordinal);

    public bool BgmEnabled { get; private set; } = true;
    public bool SfxEnabled { get; private set; } = true;
    public float BgmVolumeDb { get; private set; } = -12f;
    public float SfxVolumeDb { get; private set; } = -6f;

    public override void _Ready()
    {
        Instance = this;
        _bgmPlayer = new AudioStreamPlayer { VolumeDb = BgmVolumeDb, Bus = "Master" };
        AddChild(_bgmPlayer);
        for (int i = 0; i < 6; i++)
        {
            var p = new AudioStreamPlayer { VolumeDb = SfxVolumeDb, Bus = "Master" };
            AddChild(p);
            _sfxPool.Add(p);
        }
    }

    public void ToggleBgm()
    {
        BgmEnabled = !BgmEnabled;
        _bgmPlayer.StreamPaused = !BgmEnabled;
    }

    public void ToggleSfx() => SfxEnabled = !SfxEnabled;

    public void PlayBgm(string fileName)
    {
        var stream = LoadAudio(fileName);
        if (stream is null) return;
        if (_bgmPlayer.Stream == stream && _bgmPlayer.Playing) return;
        _bgmPlayer.Stream = stream;
        _bgmPlayer.VolumeDb = BgmVolumeDb;
        _bgmPlayer.Play();
        _bgmPlayer.StreamPaused = !BgmEnabled;
    }

    public void PlaySfx(string fileName)
    {
        if (!SfxEnabled) return;
        var stream = LoadAudio(fileName);
        if (stream is null) return;
        var free = _sfxPool.FirstOrDefault(p => !p.Playing) ?? _sfxPool[0];
        free.Stream = stream;
        free.VolumeDb = SfxVolumeDb;
        free.Play();
    }

    private AudioStream? LoadAudio(string fileName)
    {
        if (_cache.TryGetValue(fileName, out var cached)) return cached;
        var path = ProjectSettings.GlobalizePath($"res://assets/audio/{fileName}");
        if (!File.Exists(path)) return null;
        try
        {
            if (fileName.EndsWith(".wav", StringComparison.OrdinalIgnoreCase))
            {
                var wav = AudioStreamWav.LoadFromFile(path);
                if (wav is not null) _cache[fileName] = wav;
                return wav;
            }
            if (fileName.EndsWith(".mp3", StringComparison.OrdinalIgnoreCase))
            {
                var mp3 = AudioStreamMP3.LoadFromFile(path);
                if (mp3 is not null) _cache[fileName] = mp3;
                return mp3;
            }
            if (fileName.EndsWith(".ogg", StringComparison.OrdinalIgnoreCase))
            {
                var ogg = AudioStreamOggVorbis.LoadFromFile(path);
                if (ogg is not null) _cache[fileName] = ogg;
                return ogg;
            }
        }
        catch { }
        return null;
    }
}
