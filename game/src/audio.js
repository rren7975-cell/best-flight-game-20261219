// Synthesized WebAudio: engine hum, ring chimes, slow-mo sweep, hits.
// Zero audio files. Created/resumed only after a user gesture.
export class Sound {
  constructor() { this.ctx = null; this.muted = false; this.master = null; this.hum = null; }
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    // Engine hum: two detuned saws through a lowpass, gain follows speed.
    const o1 = this.ctx.createOscillator(), o2 = this.ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'triangle';
    o1.frequency.value = 55; o2.frequency.value = 110.5;
    const filt = this.ctx.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 420;
    const g = this.ctx.createGain(); g.gain.value = 0;
    o1.connect(filt); o2.connect(filt); filt.connect(g); g.connect(this.master);
    o1.start(); o2.start();
    this.hum = { o1, o2, g, filt };
  }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  }
  engine(speedNorm, slowmo) {
    if (!this.hum) return;
    const t = this.ctx.currentTime;
    const f = (48 + speedNorm * 70) * (slowmo ? 0.55 : 1);
    this.hum.o1.frequency.setTargetAtTime(f, t, 0.08);
    this.hum.o2.frequency.setTargetAtTime(f * 2.01, t, 0.08);
    this.hum.filt.frequency.setTargetAtTime(320 + speedNorm * 900, t, 0.1);
    this.hum.g.gain.setTargetAtTime(0.05 + speedNorm * 0.05, t, 0.1);
  }
  engineOff() { if (this.hum) this.hum.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1); }
  tone(freq, dur, type = 'sine', vol = 0.22, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }
  ring(combo, perfect) {
    const base = 523 * Math.pow(2, Math.min(combo, 16) / 12);
    this.tone(base, 0.22, 'sine', 0.24);
    this.tone(base * 1.5, 0.3, 'sine', 0.16, null, 0.05);
    if (perfect) { this.tone(base * 2, 0.42, 'triangle', 0.2, null, 0.1); this.tone(base * 3, 0.3, 'sine', 0.1, null, 0.16); }
  }
  graze() { this.tone(880, 0.14, 'triangle', 0.12, 1320); }
  orb() { this.tone(660, 0.35, 'sine', 0.2, 990); this.tone(990, 0.4, 'sine', 0.14, 1480, 0.08); }
  slowmo(on) { this.tone(on ? 900 : 300, 0.45, 'sine', 0.16, on ? 240 : 900); }
  hit() {
    this.tone(140, 0.35, 'sawtooth', 0.3, 45);
    if (!this.ctx || this.muted) return;
    const n = this.ctx.sampleRate * 0.25, buf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = 0.32;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    src.connect(f); f.connect(g); g.connect(this.master); src.start();
  }
  ui() { this.tone(740, 0.08, 'triangle', 0.12); }
  unlockShip() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.18, null, i * 0.09)); }
  gameOver() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.4, 'triangle', 0.18, null, i * 0.16)); }
}
