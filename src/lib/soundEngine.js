class SoundEngine {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.ambientNode = null;
    this.ambientGain = null;
  }

  ensureCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  async loadBuffer(url) {
    if (!url) return null;
    if (this.buffers.has(url)) return this.buffers.get(url);
    try {
      const ctx = this.ensureCtx();
      const res = await fetch(url);
      const ab = await res.arrayBuffer();
      const buf = await ctx.decodeAudioData(ab);
      this.buffers.set(url, buf);
      return buf;
    } catch {
      return null;
    }
  }

  async playOneShot(url, volume = 0.75) {
    const ctx = this.ensureCtx();
    if (url) {
      const buf = await this.loadBuffer(url);
      if (buf) {
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        gain.gain.value = volume;
        src.buffer = buf;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start(0);
        return;
      }
    }
    // Synthesized subtle tactile wooden click fallback
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.045);
    gain.gain.setValueAtTime(volume * 0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  async toggleAmbient(url, enabled, volume = 0.32) {
    this.stopAmbient();
    if (!enabled || !url) return;
    const ctx = this.ensureCtx();
    const buf = await this.loadBuffer(url);
    if (!buf) return;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buf;
    src.loop = true;
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);
    this.ambientNode = src;
    this.ambientGain = gain;
  }

  stopAmbient() {
    if (this.ambientNode) {
      try {
        this.ambientNode.stop();
      } catch {
        // ignore
      }
      this.ambientNode = null;
      this.ambientGain = null;
    }
  }
}

export const soundEngine = new SoundEngine();
