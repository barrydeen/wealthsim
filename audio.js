/**
 * Subtle, optional Web Audio sound design for interactive YouTube presentations.
 * Muted by default so it never surprises users; one click enables tactile
 * harmonic feedback when scrubbing sliders or hitting wealth milestones.
 */

class SoundEngine {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.lastTickTime = 0;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this._ensureCtx();
      this.playChime(523.25, 0.16); // Gentle C5 confirmation
    }
    return this.enabled;
  }

  _ensureCtx() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  /**
   * Subtle crystalline tick mapped smoothly to normalized slider value (0..1).
   */
  playTick(norm = 0.5) {
    if (!this.enabled) return;
    const now = performance.now();
    if (now - this.lastTickTime < 42) return;
    this.lastTickTime = now;

    this._ensureCtx();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    // Soft pentatonic-leaning pitch curve
    const freq = 260 + Math.max(0, Math.min(1, norm)) * 380;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.06, t + 0.045);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.032, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  /**
   * Warm harmonic chord chime for milestone crossings or presets.
   */
  playChime(baseFreq = 440, duration = 0.45) {
    if (!this.enabled) return;
    this._ensureCtx();
    if (!this.ctx) return;

    const t = this.ctx.currentTime;
    const ratios = [1, 1.5, 2];

    ratios.forEach((r, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * r, t + idx * 0.03);

      gain.gain.setValueAtTime(0.0001, t + idx * 0.03);
      gain.gain.linearRampToValueAtTime(0.035 / (idx + 1), t + idx * 0.03 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + idx * 0.03 + duration);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t + idx * 0.03);
      osc.stop(t + idx * 0.03 + duration + 0.02);
    });
  }
}

export const sound = new SoundEngine();
