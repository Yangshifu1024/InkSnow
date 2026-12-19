import { Howl, Howler } from 'howler';

const STORAGE_KEY = 'inksnow_audio_v1';
const SAMPLE_RATE = 22050;

export interface AudioSettings {
  muted: boolean;
  volume: number;
  bgmEnabled: boolean;
}

export type SfxKey =
  | 'slash_0'
  | 'slash_1'
  | 'slash_2'
  | 'heavy_cleave'
  | 'duanxue_liedi'
  | 'jifeng_sanlian'
  | 'jingxue_tuci'
  | 'zhenyue_zhanhou'
  | 'moxue_xuanfeng'
  | 'moyan_feixue'
  | 'hit'
  | 'crit'
  | 'heal'
  | 'loot'
  | 'levelup'
  | 'enhance_ok'
  | 'enhance_fail'
  | 'trade';

const PENTATONIC_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
const BGM_MELODY = [0, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 2, 0, 3, 4, 2];

/**
 * CC0 开源真实采样音效注册表（存放于 public/assets/audio/，运行时预加载解码至 Web Audio RAM 缓存）
 */
export const STATIC_AUDIO_URLS: Partial<Record<SfxKey | 'bgm', string[]>> = {
  slash_0: ['/assets/audio/slash_0.ogg'],
  slash_1: ['/assets/audio/slash_1.ogg'],
  slash_2: ['/assets/audio/slash_2.ogg'],
  heavy_cleave: ['/assets/audio/heavy_cleave.ogg'],
  hit: ['/assets/audio/hit.ogg'],
  crit: ['/assets/audio/crit.ogg'],
  heal: ['/assets/audio/heal.ogg'],
  loot: ['/assets/audio/loot.ogg'],
  levelup: ['/assets/audio/levelup.ogg'],
  enhance_ok: ['/assets/audio/enhance_ok.ogg'],
  enhance_fail: ['/assets/audio/enhance_fail.ogg'],
  trade: ['/assets/audio/trade.ogg'],
};

function loadInitialSettings(): AudioSettings {
  if (typeof window === 'undefined') {
    return { muted: false, volume: 0.65, bgmEnabled: false };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { muted: false, volume: 0.65, bgmEnabled: false };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muted: Boolean(parsed.muted),
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : 0.65,
      bgmEnabled: Boolean(parsed.bgmEnabled),
    };
  } catch {
    return { muted: false, volume: 0.65, bgmEnabled: false };
  }
}

function sampleOscillator(
  phase: number,
  type: 'sine' | 'triangle' | 'sawtooth',
): number {
  const frac = phase - Math.floor(phase);
  if (type === 'sine') {
    return Math.sin(phase * Math.PI * 2);
  }
  if (type === 'triangle') {
    return 1 - 4 * Math.abs(Math.round(frac - 0.25) - (frac - 0.25));
  }
  return 2 * frac - 1;
}

function mixTone(
  buffer: Float32Array,
  sampleRate: number,
  options: {
    startSec: number;
    durationSec: number;
    freq: number;
    endFreq?: number;
    type: 'sine' | 'triangle' | 'sawtooth';
    peakGain: number;
  },
): void {
  const startIdx = Math.max(0, Math.floor(options.startSec * sampleRate));
  const length = Math.max(1, Math.floor(options.durationSec * sampleRate));
  const attackSamples = Math.max(1, Math.floor(0.012 * sampleRate));
  const endIdx = Math.min(buffer.length, startIdx + length);

  let phase = 0;
  for (let i = startIdx; i < endIdx; i++) {
    const localIdx = i - startIdx;
    const t = localIdx / length;
    const freq =
      options.endFreq !== undefined
        ? options.freq * Math.pow(Math.max(20, options.endFreq) / options.freq, t)
        : options.freq;
    phase += freq / sampleRate;

    const env =
      localIdx < attackSamples
        ? localIdx / attackSamples
        : Math.max(0, Math.pow(1 - (localIdx - attackSamples) / Math.max(1, length - attackSamples), 1.8));
    buffer[i] += sampleOscillator(phase, options.type) * options.peakGain * env;
  }
}

function mixNoiseBurst(
  buffer: Float32Array,
  sampleRate: number,
  options: {
    startSec: number;
    durationSec: number;
    peakGain: number;
    seed?: number;
  },
): void {
  const startIdx = Math.max(0, Math.floor(options.startSec * sampleRate));
  const length = Math.max(1, Math.floor(options.durationSec * sampleRate));
  const attackSamples = Math.max(1, Math.floor(0.006 * sampleRate));
  const endIdx = Math.min(buffer.length, startIdx + length);

  let state = (options.seed ?? 1337) >>> 0;
  let lp = 0;
  for (let i = startIdx; i < endIdx; i++) {
    const localIdx = i - startIdx;
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const white = (state / 0xffffffff) * 2 - 1;
    lp = lp * 0.55 + white * 0.45;
    const env =
      localIdx < attackSamples
        ? localIdx / attackSamples
        : Math.max(
            0,
            Math.pow(
              1 - (localIdx - attackSamples) / Math.max(1, length - attackSamples),
              1.6,
            ),
          );
    buffer[i] += lp * options.peakGain * env;
  }
}

export function encodePcm16MonoWav(
  samples: Float32Array,
  sampleRate = SAMPLE_RATE,
): Uint8Array {
  const dataSize = samples.length * 2;
  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);

  const writeStr = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      bytes[offset + i] = text.charCodeAt(i);
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return bytes;
}

function buildSfxBuffer(key: SfxKey): Float32Array {
  const makeBuf = (sec: number) => new Float32Array(Math.ceil(sec * SAMPLE_RATE));

  if (key === 'slash_0' || key === 'slash_1' || key === 'slash_2') {
    const combo = Number(key.slice(-1));
    const buf = makeBuf(0.2);
    const baseFreq = 260 + combo * 55;
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0,
      durationSec: 0.14,
      freq: baseFreq,
      endFreq: 95,
      type: 'sawtooth',
      peakGain: 0.24,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.015,
      durationSec: 0.11,
      freq: baseFreq * 2.2,
      endFreq: 420,
      type: 'triangle',
      peakGain: 0.18,
    });
    return buf;
  }

  if (key === 'heavy_cleave') {
    const buf = makeBuf(0.4);
    // Sharp heavy blade wind whoosh + air-slash noise
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0,
      durationSec: 0.16,
      freq: 280,
      endFreq: 85,
      type: 'sawtooth',
      peakGain: 0.34,
    });
    mixNoiseBurst(buf, SAMPLE_RATE, {
      startSec: 0.01,
      durationSec: 0.1,
      peakGain: 0.24,
      seed: 4099,
    });
    // Sharp metallic blade ring
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.03,
      durationSec: 0.11,
      freq: 640,
      endFreq: 240,
      type: 'triangle',
      peakGain: 0.28,
    });
    // Punchy mid-low rock-splitting ground impact + stone crackle
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.11,
      durationSec: 0.23,
      freq: 190,
      endFreq: 52,
      type: 'triangle',
      peakGain: 0.52,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.11,
      durationSec: 0.19,
      freq: 95,
      endFreq: 36,
      type: 'sine',
      peakGain: 0.38,
    });
    mixNoiseBurst(buf, SAMPLE_RATE, {
      startSec: 0.11,
      durationSec: 0.1,
      peakGain: 0.28,
      seed: 7919,
    });
    return buf;
  }

  if (key === 'duanxue_liedi') {
    const buf = makeBuf(1.05);
    // Beat 1: fast blade whoosh + metallic glint
    mixNoiseBurst(buf, SAMPLE_RATE, {
      startSec: 0.01,
      durationSec: 0.12,
      peakGain: 0.24,
      seed: 4211,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.04,
      durationSec: 0.12,
      freq: 760,
      endFreq: 280,
      type: 'triangle',
      peakGain: 0.26,
    });
    // Beat 2 (0.11s): stage-1 ground slam + radial fissure crack
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.11,
      durationSec: 0.26,
      freq: 175,
      endFreq: 48,
      type: 'triangle',
      peakGain: 0.48,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.11,
      durationSec: 0.22,
      freq: 92,
      endFreq: 34,
      type: 'sine',
      peakGain: 0.36,
    });
    mixNoiseBurst(buf, SAMPLE_RATE, {
      startSec: 0.11,
      durationSec: 0.12,
      peakGain: 0.28,
      seed: 7919,
    });
    // Beat 3 (0.40s): stage-2 deeper shatter + crystalline / flame burst sweep
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.4,
      durationSec: 0.38,
      freq: 145,
      endFreq: 32,
      type: 'triangle',
      peakGain: 0.56,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.4,
      durationSec: 0.34,
      freq: 74,
      endFreq: 28,
      type: 'sine',
      peakGain: 0.44,
    });
    mixNoiseBurst(buf, SAMPLE_RATE, {
      startSec: 0.4,
      durationSec: 0.22,
      peakGain: 0.34,
      seed: 9173,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.41,
      durationSec: 0.28,
      freq: 523.25,
      endFreq: 1046.5,
      type: 'sine',
      peakGain: 0.22,
    });
    return buf;
  }

  if (key === 'jifeng_sanlian') {
    const buf = makeBuf(0.56);
    [0.01, 0.15, 0.29].forEach((t, idx) => {
      mixNoiseBurst(buf, SAMPLE_RATE, {
        startSec: t,
        durationSec: 0.11,
        peakGain: 0.24 + idx * 0.04,
        seed: 5100 + idx * 97,
      });
      mixTone(buf, SAMPLE_RATE, {
        startSec: t,
        durationSec: 0.13,
        freq: 440 + idx * 140,
        endFreq: 210 + idx * 60,
        type: 'triangle',
        peakGain: 0.28 + idx * 0.05,
      });
    });
    return buf;
  }

  if (key === 'jingxue_tuci') {
    const buf = makeBuf(0.46);
    mixNoiseBurst(buf, SAMPLE_RATE, {
      startSec: 0.0,
      durationSec: 0.14,
      peakGain: 0.3,
      seed: 6011,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.06,
      durationSec: 0.24,
      freq: 880,
      endFreq: 310,
      type: 'triangle',
      peakGain: 0.34,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.08,
      durationSec: 0.28,
      freq: 1320,
      endFreq: 1760,
      type: 'sine',
      peakGain: 0.18,
    });
    return buf;
  }

  if (key === 'zhenyue_zhanhou') {
    const buf = makeBuf(0.68);
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.0,
      durationSec: 0.45,
      freq: 155,
      endFreq: 52,
      type: 'triangle',
      peakGain: 0.5,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.02,
      durationSec: 0.55,
      freq: 293.66,
      endFreq: 196,
      type: 'sine',
      peakGain: 0.3,
    });
    mixNoiseBurst(buf, SAMPLE_RATE, {
      startSec: 0.0,
      durationSec: 0.18,
      peakGain: 0.25,
      seed: 7023,
    });
    return buf;
  }

  if (key === 'moxue_xuanfeng') {
    const buf = makeBuf(0.7);
    [0.02, 0.24, 0.46].forEach((t, idx) => {
      mixNoiseBurst(buf, SAMPLE_RATE, {
        startSec: t,
        durationSec: 0.18,
        peakGain: 0.26,
        seed: 8100 + idx * 53,
      });
      mixTone(buf, SAMPLE_RATE, {
        startSec: t,
        durationSec: 0.2,
        freq: 360 + idx * 60,
        endFreq: 220 + idx * 40,
        type: 'triangle',
        peakGain: 0.26,
      });
    });
    return buf;
  }

  if (key === 'moyan_feixue') {
    const buf = makeBuf(0.78);
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.0,
      durationSec: 0.34,
      freq: 120,
      endFreq: 42,
      type: 'triangle',
      peakGain: 0.48,
    });
    mixNoiseBurst(buf, SAMPLE_RATE, {
      startSec: 0.02,
      durationSec: 0.26,
      peakGain: 0.32,
      seed: 9301,
    });
    [392.0, 523.25, 659.25].forEach((f, i) => {
      mixTone(buf, SAMPLE_RATE, {
        startSec: 0.06 + i * 0.07,
        durationSec: 0.32,
        freq: f,
        type: 'sine',
        peakGain: 0.2,
      });
    });
    return buf;
  }

  if (key === 'hit' || key === 'crit') {
    const buf = makeBuf(key === 'crit' ? 0.28 : 0.16);
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0,
      durationSec: 0.11,
      freq: 135,
      endFreq: 48,
      type: 'triangle',
      peakGain: 0.36,
    });
    if (key === 'crit') {
      mixTone(buf, SAMPLE_RATE, {
        startSec: 0.01,
        durationSec: 0.22,
        freq: 660,
        endFreq: 988,
        type: 'sine',
        peakGain: 0.32,
      });
    }
    return buf;
  }

  if (key === 'heal') {
    const buf = makeBuf(0.32);
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0,
      durationSec: 0.18,
      freq: 392,
      type: 'sine',
      peakGain: 0.26,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.07,
      durationSec: 0.22,
      freq: 523.25,
      type: 'sine',
      peakGain: 0.26,
    });
    return buf;
  }

  if (key === 'loot') {
    const buf = makeBuf(0.28);
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0,
      durationSec: 0.13,
      freq: 880,
      type: 'sine',
      peakGain: 0.28,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.06,
      durationSec: 0.18,
      freq: 1174.66,
      type: 'sine',
      peakGain: 0.28,
    });
    return buf;
  }

  if (key === 'levelup') {
    const buf = makeBuf(0.62);
    [261.63, 329.63, 392.0, 523.25, 659.25].forEach((freq, i) => {
      mixTone(buf, SAMPLE_RATE, {
        startSec: i * 0.065,
        durationSec: 0.28,
        freq,
        type: 'triangle',
        peakGain: 0.28,
      });
    });
    return buf;
  }

  if (key === 'enhance_ok') {
    const buf = makeBuf(0.42);
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0,
      durationSec: 0.22,
      freq: 523.25,
      type: 'triangle',
      peakGain: 0.32,
    });
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0.08,
      durationSec: 0.3,
      freq: 783.99,
      type: 'sine',
      peakGain: 0.32,
    });
    return buf;
  }

  if (key === 'enhance_fail') {
    const buf = makeBuf(0.24);
    mixTone(buf, SAMPLE_RATE, {
      startSec: 0,
      durationSec: 0.18,
      freq: 196,
      endFreq: 92,
      type: 'sawtooth',
      peakGain: 0.28,
    });
    return buf;
  }

  const buf = makeBuf(0.3);
  mixTone(buf, SAMPLE_RATE, {
    startSec: 0,
    durationSec: 0.14,
    freq: 783.99,
    type: 'sine',
    peakGain: 0.28,
  });
  mixTone(buf, SAMPLE_RATE, {
    startSec: 0.065,
    durationSec: 0.2,
    freq: 1046.5,
    type: 'sine',
    peakGain: 0.3,
  });
  return buf;
}

function buildBgmBuffer(): Float32Array {
  const stepSec = 0.68;
  const totalSec = BGM_MELODY.length * stepSec;
  const buf = new Float32Array(Math.ceil(totalSec * SAMPLE_RATE));

  BGM_MELODY.forEach((noteIdx, step) => {
    const startSec = step * stepSec;
    const freq = PENTATONIC_HZ[noteIdx] ?? 329.63;
    mixTone(buf, SAMPLE_RATE, {
      startSec,
      durationSec: 0.62,
      freq,
      type: 'triangle',
      peakGain: 0.22,
    });
    if (step % 4 === 0) {
      mixTone(buf, SAMPLE_RATE, {
        startSec,
        durationSec: 0.85,
        freq: freq * 0.5,
        type: 'sine',
        peakGain: 0.16,
      });
    }
  });

  return buf;
}

function samplesToWavBlobUrl(samples: Float32Array): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  const wavBytes = encodePcm16MonoWav(samples, SAMPLE_RATE);
  const copy = new Uint8Array(wavBytes.byteLength);
  copy.set(wavBytes);
  return URL.createObjectURL(new Blob([copy], { type: 'audio/wav' }));
}

class WuxiaAudioEngine {
  private settings: AudioSettings = loadInitialSettings();
  private webCtx: AudioContext | null = null;
  private sfxBuffers = new Map<SfxKey, AudioBuffer>();
  private staticBufferPromises = new Map<SfxKey, Promise<AudioBuffer | null>>();
  private staticDecodedKeys = new Set<SfxKey>();
  private preloadedStatic = false;
  private bgmBuffer: AudioBuffer | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxHowls = new Map<SfxKey, Howl>();
  private bgmHowl: Howl | null = null;
  private blobUrls: string[] = [];
  private lastChannelAt = new Map<string, number>();
  private unlocked = false;

  constructor() {
    this.syncHowlerGlobal();
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  isRunning(): boolean {
    return Boolean(this.webCtx && this.webCtx.state === 'running');
  }

  private saveSettings(): void {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore storage quota or restricted iframe errors
    }
  }

  private syncHowlerGlobal(): void {
    Howler.mute(this.settings.muted);
    Howler.volume(this.settings.volume);
    if (this.bgmGain) {
      this.bgmGain.gain.value =
        this.settings.muted || !this.settings.bgmEnabled ? 0 : this.settings.volume * 0.22;
    }
  }

  private ensureWebAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.webCtx && this.webCtx.state !== 'closed') {
      return this.webCtx;
    }
    const existingHowlerCtx = Howler.ctx as AudioContext | undefined | null;
    if (existingHowlerCtx && existingHowlerCtx.state !== 'closed') {
      this.webCtx = existingHowlerCtx;
      return this.webCtx;
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    this.webCtx = new AudioCtx();
    return this.webCtx;
  }

  private ensureSfxBuffer(ctx: AudioContext, key: SfxKey): AudioBuffer {
    const cached = this.sfxBuffers.get(key);
    if (cached) return cached;
    const samples = buildSfxBuffer(key);
    const buf = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
    buf.getChannelData(0).set(samples);
    this.sfxBuffers.set(key, buf);
    return buf;
  }

  private playWebBuffer(ctx: AudioContext, buf: AudioBuffer): void {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, this.settings.volume * 0.85));
    source.buffer = buf;
    source.connect(gain);
    gain.connect(ctx.destination);
    source.start(0);
  }

  private loadStaticSfxBuffer(ctx: AudioContext, key: SfxKey): Promise<AudioBuffer | null> {
    if (this.staticDecodedKeys.has(key)) {
      const existing = this.sfxBuffers.get(key);
      if (existing) return Promise.resolve(existing);
    }
    const inflight = this.staticBufferPromises.get(key);
    if (inflight) return inflight;

    const url = STATIC_AUDIO_URLS[key]?.[0];
    if (!url || typeof fetch !== 'function' || typeof ctx.decodeAudioData !== 'function') {
      return Promise.resolve(null);
    }

    const p = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((raw) => (raw ? ctx.decodeAudioData(raw) : null))
      .then((decoded) => {
        if (decoded) {
          this.sfxBuffers.set(key, decoded);
          this.staticDecodedKeys.add(key);
        }
        return decoded;
      })
      .catch(() => null);

    this.staticBufferPromises.set(key, p);
    return p;
  }

  private preloadAllStaticSfx(ctx: AudioContext): void {
    if (
      this.preloadedStatic ||
      typeof fetch !== 'function' ||
      typeof ctx.decodeAudioData !== 'function'
    ) {
      return;
    }
    this.preloadedStatic = true;
    for (const key of Object.keys(STATIC_AUDIO_URLS) as Array<SfxKey | 'bgm'>) {
      if (key !== 'bgm') {
        void this.loadStaticSfxBuffer(ctx, key);
      }
    }
  }

  private stopWebBgm(): void {
    if (this.bgmSource) {
      try {
        this.bgmSource.stop();
      } catch {
        // ignore if already stopped
      }
      try {
        this.bgmSource.disconnect();
      } catch {
        // ignore
      }
      this.bgmSource = null;
    }
    if (this.bgmGain) {
      try {
        this.bgmGain.disconnect();
      } catch {
        // ignore
      }
      this.bgmGain = null;
    }
  }

  private startWebBgm(): void {
    const ctx = this.ensureWebAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    this.stopWebBgm();
    if (!this.bgmBuffer) {
      const samples = buildBgmBuffer();
      const buf = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      buf.getChannelData(0).set(samples);
      this.bgmBuffer = buf;
    }
    const gain = ctx.createGain();
    gain.gain.value =
      this.settings.muted || !this.settings.bgmEnabled ? 0 : this.settings.volume * 0.22;
    gain.connect(ctx.destination);

    const source = ctx.createBufferSource();
    source.buffer = this.bgmBuffer;
    source.loop = true;
    source.connect(gain);
    source.start(0);

    this.bgmGain = gain;
    this.bgmSource = source;
  }

  private createHowlFromSamples(
    staticKey: SfxKey | 'bgm',
    samplesFactory: () => Float32Array,
    options: { loop?: boolean; volume: number },
  ): Howl | null {
    if (typeof window === 'undefined') return null;
    const customSrc = STATIC_AUDIO_URLS[staticKey];
    if (customSrc && customSrc.length > 0) {
      return new Howl({
        src: customSrc,
        loop: options.loop ?? false,
        volume: options.volume,
      });
    }
    const blobUrl = samplesToWavBlobUrl(samplesFactory());
    if (!blobUrl) return null;
    this.blobUrls.push(blobUrl);
    return new Howl({
      src: [blobUrl],
      format: ['wav'],
      loop: options.loop ?? false,
      volume: options.volume,
    });
  }

  private ensureSfxHowl(key: SfxKey): Howl | null {
    const cached = this.sfxHowls.get(key);
    if (cached) return cached;
    const howl = this.createHowlFromSamples(key, () => buildSfxBuffer(key), {
      loop: false,
      volume: 0.72,
    });
    if (howl) {
      this.sfxHowls.set(key, howl);
    }
    return howl;
  }

  private ensureBgmHowl(): Howl | null {
    if (this.bgmHowl) return this.bgmHowl;
    const howl = this.createHowlFromSamples('bgm', buildBgmBuffer, {
      loop: true,
      volume: this.settings.bgmEnabled ? 0.16 : 0,
    });
    if (howl) {
      this.bgmHowl = howl;
    }
    return howl;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    this.unlocked = true;
    this.syncHowlerGlobal();
    const ctx = this.ensureWebAudioContext();
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      this.preloadAllStaticSfx(ctx);
    }
    if (Howler.ctx && Howler.ctx.state === 'suspended') {
      void Howler.ctx.resume().catch(() => {});
    }
    if (this.settings.bgmEnabled && !this.settings.muted) {
      const customBgm = STATIC_AUDIO_URLS.bgm;
      if (customBgm && customBgm.length > 0) {
        const bgm = this.ensureBgmHowl();
        if (bgm && !bgm.playing()) {
          bgm.volume(0.16);
          bgm.play();
        }
      } else if (!this.bgmSource) {
        this.startWebBgm();
      }
    }
  }

  toggleMute(): AudioSettings {
    this.settings.muted = !this.settings.muted;
    this.saveSettings();
    this.syncHowlerGlobal();
    return this.getSettings();
  }

  toggleBgm(): AudioSettings {
    this.settings.bgmEnabled = !this.settings.bgmEnabled;
    this.saveSettings();
    this.unlocked = true;
    this.syncHowlerGlobal();
    const customBgm = STATIC_AUDIO_URLS.bgm;
    if (customBgm && customBgm.length > 0) {
      const bgm = this.ensureBgmHowl();
      if (bgm) {
        if (this.settings.bgmEnabled) {
          if (!bgm.playing()) {
            bgm.volume(0);
            bgm.play();
          }
          bgm.fade(bgm.volume(), 0.16, 250);
        } else if (bgm.playing()) {
          bgm.fade(bgm.volume(), 0, 220);
          window.setTimeout(() => {
            if (!this.settings.bgmEnabled) {
              bgm.pause();
            }
          }, 230);
        }
      }
    } else if (this.settings.bgmEnabled) {
      this.startWebBgm();
    } else {
      this.stopWebBgm();
    }
    return this.getSettings();
  }

  private canPlay(channel: string, minIntervalMs = 60): boolean {
    if (this.settings.muted || typeof window === 'undefined') return false;
    const now = performance.now();
    const prev = this.lastChannelAt.get(channel) ?? 0;
    if (now - prev < minIntervalMs) return false;
    this.lastChannelAt.set(channel, now);
    return true;
  }

  private playCue(key: SfxKey, channel: string, minIntervalMs: number): void {
    if (!this.canPlay(channel, minIntervalMs)) return;
    if (!this.unlocked) {
      this.unlocked = true;
      this.syncHowlerGlobal();
    }

    const ctx = this.ensureWebAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const customSrc = STATIC_AUDIO_URLS[key];
    if (
      customSrc &&
      customSrc.length > 0 &&
      typeof fetch === 'function' &&
      typeof ctx.decodeAudioData === 'function'
    ) {
      this.preloadAllStaticSfx(ctx);
      if (this.staticDecodedKeys.has(key)) {
        const cached = this.sfxBuffers.get(key);
        if (cached) {
          this.playWebBuffer(ctx, cached);
          return;
        }
      }
      void this.loadStaticSfxBuffer(ctx, key).then((buf) => {
        if (buf && !this.settings.muted && this.webCtx === ctx) {
          this.playWebBuffer(ctx, buf);
        }
      });
      return;
    }

    const buf = this.ensureSfxBuffer(ctx, key);
    this.playWebBuffer(ctx, buf);
  }

  playSlash(comboIdx = 0): void {
    const key = `slash_${Math.abs(comboIdx) % 3}` as SfxKey;
    this.playCue(key, 'slash', 80);
  }

  playHeavyCleave(): void {
    this.playCue('heavy_cleave', 'heavy_cleave', 140);
  }

  playDuanxueLiedi(): void {
    this.playCue('duanxue_liedi', 'duanxue_liedi', 260);
  }

  playJifengSanlian(): void {
    this.playCue('jifeng_sanlian', 'jifeng_sanlian', 160);
  }

  playJingxueTuci(): void {
    this.playCue('jingxue_tuci', 'jingxue_tuci', 160);
  }

  playZhenyueZhanhou(): void {
    this.playCue('zhenyue_zhanhou', 'zhenyue_zhanhou', 200);
  }

  playMoxueXuanfeng(): void {
    this.playCue('moxue_xuanfeng', 'moxue_xuanfeng', 200);
  }

  playMoyanFeixue(): void {
    this.playCue('moyan_feixue', 'moyan_feixue', 240);
  }

  playHit(isCrit = false): void {
    this.playCue(isCrit ? 'crit' : 'hit', isCrit ? 'crit' : 'hit', 65);
  }

  playHeal(): void {
    this.playCue('heal', 'heal', 140);
  }

  playLoot(): void {
    this.playCue('loot', 'loot', 90);
  }

  playLevelUp(): void {
    this.playCue('levelup', 'levelup', 250);
  }

  playEnhance(success: boolean): void {
    this.playCue(success ? 'enhance_ok' : 'enhance_fail', 'enhance', 120);
  }

  playTrade(): void {
    this.playCue('trade', 'trade', 100);
  }

  dispose(): void {
    this.stopWebBgm();
    this.sfxBuffers.clear();
    this.staticBufferPromises.clear();
    this.staticDecodedKeys.clear();
    this.preloadedStatic = false;
    this.bgmBuffer = null;
    this.webCtx = null;
    this.bgmHowl?.stop();
    this.bgmHowl?.unload();
    this.bgmHowl = null;
    for (const howl of this.sfxHowls.values()) {
      howl.stop();
      howl.unload();
    }
    this.sfxHowls.clear();
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of this.blobUrls) {
        URL.revokeObjectURL(url);
      }
    }
    this.blobUrls = [];
  }
}

export const audioEngine = new WuxiaAudioEngine();
