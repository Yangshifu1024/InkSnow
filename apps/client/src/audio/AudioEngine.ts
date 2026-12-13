const STORAGE_KEY = 'inksnow_audio_v1';

export interface AudioSettings {
  muted: boolean;
  volume: number;
  bgmEnabled: boolean;
}

const PENTATONIC_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
const BGM_MELODY = [0, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 2, 0, 3, 4, 2];

function loadInitialSettings(): AudioSettings {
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

class WuxiaAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private settings: AudioSettings = loadInitialSettings();
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private lastChannelAt = new Map<string, number>();

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  private saveSettings(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore storage quota or restricted iframe errors
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        const ctx = new AudioCtx();
        const master = ctx.createGain();
        master.gain.value = this.settings.muted ? 0 : this.settings.volume;
        master.connect(ctx.destination);

        const bgmGain = ctx.createGain();
        bgmGain.gain.value = this.settings.bgmEnabled ? 0.16 : 0;
        bgmGain.connect(master);

        this.ctx = ctx;
        this.masterGain = master;
        this.bgmGain = bgmGain;
      } catch {
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && this.settings.bgmEnabled && this.bgmTimer === null) {
      this.startBgmLoop();
    }
  }

  toggleMute(): AudioSettings {
    this.settings.muted = !this.settings.muted;
    this.saveSettings();
    const ctx = this.ensureContext();
    if (ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.settings.muted ? 0 : this.settings.volume,
        ctx.currentTime,
        0.04,
      );
    }
    return this.getSettings();
  }

  toggleBgm(): AudioSettings {
    this.settings.bgmEnabled = !this.settings.bgmEnabled;
    this.saveSettings();
    const ctx = this.ensureContext();
    if (ctx && this.bgmGain) {
      this.bgmGain.gain.setTargetAtTime(
        this.settings.bgmEnabled ? 0.16 : 0,
        ctx.currentTime,
        0.25,
      );
    }
    if (this.settings.bgmEnabled) {
      this.startBgmLoop();
    } else {
      this.stopBgmLoop();
    }
    return this.getSettings();
  }

  private startBgmLoop(): void {
    if (this.bgmTimer !== null) return;
    this.bgmTimer = window.setInterval(() => {
      if (!this.settings.bgmEnabled || this.settings.muted) return;
      const ctx = this.ctx;
      if (!ctx || ctx.state !== 'running' || !this.bgmGain) return;
      const noteIdx = BGM_MELODY[this.bgmStep % BGM_MELODY.length];
      this.bgmStep++;
      const freq = PENTATONIC_HZ[noteIdx] ?? 329.63;
      this.playToneOnBus(freq, 'triangle', 0.65, 0.25, this.bgmGain, 0);
      if (this.bgmStep % 4 === 1) {
        this.playToneOnBus(freq * 0.5, 'sine', 0.9, 0.18, this.bgmGain, 0);
      }
    }, 680);
  }

  private stopBgmLoop(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  private canPlay(channel: string, minIntervalMs = 60): boolean {
    if (this.settings.muted) return false;
    const now = performance.now();
    const prev = this.lastChannelAt.get(channel) ?? 0;
    if (now - prev < minIntervalMs) return false;
    this.lastChannelAt.set(channel, now);
    return true;
  }

  private playToneOnBus(
    freq: number,
    type: OscillatorType,
    durationSec: number,
    peakGain: number,
    bus: AudioNode,
    delaySec = 0,
    endFreq?: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const start = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain), start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  }

  playSlash(comboIdx = 0): void {
    if (!this.canPlay('slash', 80)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const baseFreq = 260 + (comboIdx % 3) * 55;
    this.playToneOnBus(baseFreq, 'sawtooth', 0.14, 0.16, this.masterGain, 0, 95);
    this.playToneOnBus(baseFreq * 2.2, 'triangle', 0.11, 0.12, this.masterGain, 0.015, 420);
  }

  playHit(isCrit = false): void {
    if (!this.canPlay(isCrit ? 'crit' : 'hit', 65)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.playToneOnBus(135, 'triangle', 0.11, 0.28, this.masterGain, 0, 48);
    if (isCrit) {
      this.playToneOnBus(660, 'sine', 0.22, 0.24, this.masterGain, 0.01, 988);
    }
  }

  playHeal(): void {
    if (!this.canPlay('heal', 140)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.playToneOnBus(392, 'sine', 0.18, 0.18, this.masterGain, 0);
    this.playToneOnBus(523.25, 'sine', 0.22, 0.18, this.masterGain, 0.07);
  }

  playLoot(): void {
    if (!this.canPlay('loot', 90)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.playToneOnBus(880, 'sine', 0.13, 0.2, this.masterGain, 0);
    this.playToneOnBus(1174.66, 'sine', 0.18, 0.2, this.masterGain, 0.06);
  }

  playLevelUp(): void {
    if (!this.canPlay('levelup', 250)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    [261.63, 329.63, 392.0, 523.25, 659.25].forEach((freq, i) => {
      if (this.masterGain) {
        this.playToneOnBus(freq, 'triangle', 0.28, 0.22, this.masterGain, i * 0.065);
      }
    });
  }

  playEnhance(success: boolean): void {
    if (!this.canPlay('enhance', 120)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (success) {
      this.playToneOnBus(523.25, 'triangle', 0.22, 0.24, this.masterGain, 0);
      this.playToneOnBus(783.99, 'sine', 0.3, 0.24, this.masterGain, 0.08);
    } else {
      this.playToneOnBus(196, 'sawtooth', 0.18, 0.2, this.masterGain, 0, 92);
    }
  }

  playTrade(): void {
    if (!this.canPlay('trade', 100)) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.playToneOnBus(783.99, 'sine', 0.14, 0.2, this.masterGain, 0);
    this.playToneOnBus(1046.5, 'sine', 0.2, 0.22, this.masterGain, 0.065);
  }
}

export const audioEngine = new WuxiaAudioEngine();
