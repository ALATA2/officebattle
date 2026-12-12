class SoundManager {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.08, endFreq?: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), ctx.currentTime + dur);
    }
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + dur);
  }

  public playThrow() {
    this.tone(420, 0.12, 'triangle', 0.09, 180);
  }

  public playHit() {
    this.tone(180, 0.14, 'square', 0.11, 70);
  }

  public playBounce() {
    this.tone(360, 0.11, 'sine', 0.1, 740);
  }

  public playSplash() {
    this.tone(240, 0.18, 'sawtooth', 0.07, 90);
  }

  public playBossAlarm() {
    this.tone(660, 0.14, 'square', 0.1, 440);
    setTimeout(() => this.tone(660, 0.16, 'square', 0.1, 440), 150);
  }

  public playChime() {
    this.tone(523, 0.1, 'triangle', 0.09);
    setTimeout(() => this.tone(659, 0.12, 'triangle', 0.09), 90);
    setTimeout(() => this.tone(784, 0.16, 'triangle', 0.09), 180);
  }

  public playPhoneBuzz() {
    this.tone(220, 0.08, 'sine', 0.08);
    setTimeout(() => this.tone(280, 0.08, 'sine', 0.08), 100);
  }
}

export const sound = new SoundManager();
