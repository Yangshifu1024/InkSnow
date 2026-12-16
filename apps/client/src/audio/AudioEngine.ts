import { Howl, Howler } from 'howler';

const STORAGE_KEY = 'inksnow_audio_v1';
const SAMPLE_RATE = 22050;

export interface AudioSettings {
  muted: boolean;
  volume: number;
  bgmEnabled: boolean;
}

type SfxKey =
  | 'slash_0'
  | 'slash_1'
  | 'slash_2'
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
 * 可选静态音频资源注册表（日后放置真实 .ogg/.mp3/.wav 到 public/assets/audio/ 后登记即可无缝覆盖合成音色）
 */
const STATIC_AUDIO_URLS: Partial<Record<SfxKey | 'bgm', string[]>> = {};

function loadInitialSettings(): AudioSettings {
  if (typeof window === 'undefined') {
    return { muted: false, volume: 0.45, bgmEnabled: false };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { muted: false, volume: 0.45, bgmEnabled: false };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      muted: Boolean(parsed.muted),
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : 0.45,
      bgmEnabled: Boolean(parsed.bgmEnabled),
    };
  } catch {
    return { muted: false, volume: 0.45, bgmEnabled: false };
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
    if (Howler.ctx && Howler.ctx.state === 'suspended') {
      void Howler.ctx.resume().catch(() => {});
    }
    if (this.settings.bgmEnabled) {
      const bgm = this.ensureBgmHowl();
      if (bgm && !bgm.playing()) {
        bgm.volume(0.16);
        bgm.play();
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
    const howl = this.ensureSfxHowl(key);
    howl?.play();
  }

  playSlash(comboIdx = 0): void {
    const key = `slash_${Math.abs(comboIdx) % 3}` as SfxKey;
    this.playCue(key, 'slash', 80);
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
