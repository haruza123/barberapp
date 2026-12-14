import { Platform, Vibration } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const SOUND_FX_KEY = '@barberease_sound_enabled';

class SoundService {
  private audioCtx: any = null;
  private soundEnabled: boolean = true;
  private initialized: boolean = false;

  constructor() {
    this.loadSettings();
  }

  private async loadSettings() {
    try {
      const stored = await AsyncStorage.getItem(SOUND_FX_KEY);
      if (stored !== null) {
        this.soundEnabled = stored === 'true';
      }
      this.initialized = true;
    } catch {
      this.soundEnabled = true;
    }
  }

  public isEnabled(): boolean {
    return this.soundEnabled;
  }

  public async setEnabled(enabled: boolean) {
    this.soundEnabled = enabled;
    try {
      await AsyncStorage.setItem(SOUND_FX_KEY, enabled ? 'true' : 'false');
    } catch {
      // ignore
    }
  }

  private getAudioContext(): any {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
    const AudioContextClass = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return null;

    if (!this.audioCtx) {
      this.audioCtx = new AudioContextClass();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  /**
   * Suara tap / tambah ke keranjang belanja:
   * Nada "pop" akustik cepat (600Hz -> 900Hz) lembut dan renyah.
   */
  public playCartAdd() {
    if (!this.soundEnabled) return;

    // Haptic feedback untuk HP Android/iOS
    try {
      Vibration.vibrate(15);
    } catch {
      // ignore
    }

    const ctx = this.getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(650, now);
      osc.frequency.exponentialRampToValueAtTime(950, now + 0.05);

      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.07);
    } catch {
      // AudioContext fallback
    }
  }

  /**
   * Suara hapus item dari keranjang:
   * Nada "woosh/descending" lembut.
   */
  public playCartRemove() {
    if (!this.soundEnabled) return;

    try {
      Vibration.vibrate(20);
    } catch {
      // ignore
    }

    const ctx = this.getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(700, now);
      osc.frequency.exponentialRampToValueAtTime(350, now + 0.06);

      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.07);
    } catch {
      // ignore
    }
  }

  /**
   * Suara Kasir "Cha-Ching / Register Bell" 🔔 saat transaksi berhasil:
   * Mensintesiskan bunyi mekanisme laci kasir + gemerincing koin + lonceng bel merdu.
   */
  public playChaChing() {
    if (!this.soundEnabled) return;

    try {
      Vibration.vibrate([0, 50, 40, 70]);
    } catch {
      // ignore
    }

    const ctx = this.getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;

      // 1. Nada Pembuka Koin (Crisp coin clicks)
      const coin1 = ctx.createOscillator();
      const coinGain1 = ctx.createGain();
      coin1.type = 'triangle';
      coin1.frequency.setValueAtTime(1480, now);
      coinGain1.gain.setValueAtTime(0.25, now);
      coinGain1.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      coin1.connect(coinGain1);
      coinGain1.connect(ctx.destination);
      coin1.start(now);
      coin1.stop(now + 0.08);

      const coin2 = ctx.createOscillator();
      const coinGain2 = ctx.createGain();
      coin2.type = 'triangle';
      coin2.frequency.setValueAtTime(1980, now + 0.06);
      coinGain2.gain.setValueAtTime(0.28, now + 0.06);
      coinGain2.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      coin2.connect(coinGain2);
      coinGain2.connect(ctx.destination);
      coin2.start(now + 0.06);
      coin2.stop(now + 0.16);

      // 2. Resonansi Lonceng Kasir (Bell Ding - G6 & C7 Harmony)
      const bell1 = ctx.createOscillator();
      const bellGain1 = ctx.createGain();
      bell1.type = 'sine';
      bell1.frequency.setValueAtTime(1568, now + 0.12); // G6
      bellGain1.gain.setValueAtTime(0.35, now + 0.12);
      bellGain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
      bell1.connect(bellGain1);
      bellGain1.connect(ctx.destination);
      bell1.start(now + 0.12);
      bell1.stop(now + 0.85);

      const bell2 = ctx.createOscillator();
      const bellGain2 = ctx.createGain();
      bell2.type = 'sine';
      bell2.frequency.setValueAtTime(2093, now + 0.12); // C7 (High harmony)
      bellGain2.gain.setValueAtTime(0.28, now + 0.12);
      bellGain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
      bell2.connect(bellGain2);
      bellGain2.connect(ctx.destination);
      bell2.start(now + 0.12);
      bell2.stop(now + 0.95);
    } catch {
      // ignore
    }
  }

  /**
   * Suara Peringatan / Uang Kurang
   */
  public playWarning() {
    if (!this.soundEnabled) return;

    try {
      Vibration.vibrate(60);
    } catch {
      // ignore
    }

    const ctx = this.getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.linearRampToValueAtTime(220, now + 0.15);

      gain.gain.setValueAtTime(0.12, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.18);
    } catch {
      // ignore
    }
  }
}

export const soundService = new SoundService();
