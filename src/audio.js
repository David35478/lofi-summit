// Chiptune Web Audio synthesizer — zero external audio files needed!
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.4;
  }

  ensure() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, dur = 0.1, type = 'square', gainScale = 0.18, delay = 0, slideTo = null) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gainScale * this.volume, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  blip() {
    this.tone(620, 0.045, 'triangle', 0.12, 0, 740);
  }

  taskUp(isCrit = false) {
    if (isCrit) {
      this.tone(523.25, 0.08, 'square', 0.15, 0);
      this.tone(659.25, 0.08, 'square', 0.15, 0.06);
      this.tone(783.99, 0.09, 'square', 0.16, 0.12);
      this.tone(1046.5, 0.18, 'triangle', 0.22, 0.18);
    } else {
      this.tone(587.33, 0.07, 'triangle', 0.18, 0);
      this.tone(880, 0.12, 'triangle', 0.18, 0.06);
    }
  }

  taskDown() {
    this.tone(240, 0.14, 'sawtooth', 0.14, 0, 120);
    this.tone(160, 0.18, 'sawtooth', 0.12, 0.09, 85);
  }

  coin() {
    this.tone(987.77, 0.07, 'square', 0.12, 0);
    this.tone(1318.5, 0.18, 'square', 0.12, 0.06);
  }

  levelUp() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, i) => this.tone(n, i === notes.length - 1 ? 0.34 : 0.09, 'triangle', 0.2, i * 0.075));
  }

  hatch() {
    this.tone(330, 0.06, 'square', 0.12, 0);
    this.tone(440, 0.06, 'square', 0.12, 0.08);
    this.tone(660, 0.12, 'triangle', 0.18, 0.16);
    this.tone(880, 0.24, 'triangle', 0.18, 0.24);
  }

  heal() {
    this.tone(440, 0.09, 'sine', 0.16, 0);
    this.tone(554.37, 0.09, 'sine', 0.16, 0.06);
    this.tone(659.25, 0.16, 'sine', 0.16, 0.12);
  }

  cron() {
    this.tone(392, 0.18, 'triangle', 0.14, 0);
    this.tone(493.88, 0.22, 'triangle', 0.14, 0.14);
    this.tone(587.33, 0.35, 'triangle', 0.16, 0.28);
  }

  hit() {
    this.tone(180, 0.09, 'square', 0.16, 0, 75);
  }
}

export const sound = new SoundEngine();
