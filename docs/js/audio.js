/**
 * Lightweight procedural Web Audio API soundscape for Waldpfote.
 * Unlocked on first user tap/click; degrades silently if AudioContext is unavailable.
 */

export class ProceduralAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.unlocked = false;
    this.windGain = null;
    this.trafficGain = null;
    this.birdTimer = 3.0;
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.55 : 0, this.ctx.currentTime, 0.08);
    }
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.55 : 0;
      this.masterGain.connect(this.ctx.destination);

      // Filtered noise buffer for forest wind & distant road hum
      const bufferSize = this.ctx.sampleRate * 2;
      const noiseBuf = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = data[i];
      }

      // Forest wind / rustling leaves
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = noiseBuf;
      windSrc.loop = true;
      const windFilter = this.ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 520;
      windFilter.Q.value = 0.7;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0.14;
      windSrc.connect(windFilter).connect(this.windGain).connect(this.masterGain);
      windSrc.start();

      // Distant traffic hum (louder near z = 30.5)
      const trafficSrc = this.ctx.createBufferSource();
      trafficSrc.buffer = noiseBuf;
      trafficSrc.loop = true;
      const trafficFilter = this.ctx.createBiquadFilter();
      trafficFilter.type = 'lowpass';
      trafficFilter.frequency.value = 160;
      this.trafficGain = this.ctx.createGain();
      this.trafficGain.gain.value = 0.02;
      trafficSrc.connect(trafficFilter).connect(this.trafficGain).connect(this.masterGain);
      trafficSrc.start();

      this.unlocked = true;
    } catch {
      // Headless or blocked audio
    }
  }

  updateAmbience(dt, zPos) {
    if (!this.unlocked || !this.enabled || !this.ctx) return;
    const distRoad = Math.abs(zPos - 30.5);
    const trafficVol = Math.max(0.015, Math.min(0.32, 0.34 - distRoad * 0.0085));
    const windVol = zPos < 18 ? 0.18 : 0.09;
    this.trafficGain.gain.setTargetAtTime(trafficVol, this.ctx.currentTime, 0.25);
    this.windGain.gain.setTargetAtTime(windVol, this.ctx.currentTime, 0.25);

    // Occasional birdsong in forest
    if (zPos < 18) {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0) {
        this._playBirdChirp();
        this.birdTimer = 4.5 + Math.random() * 6.5;
      }
    }
  }

  _playBirdChirp() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 2400 + Math.random() * 1400;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.28, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(base * 0.92, now + 0.16);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  playStep() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160 + Math.random() * 50, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.045);
    g.gain.setValueAtTime(0.055, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  playJump() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.12);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playPickup() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    [520, 740].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      g.gain.setValueAtTime(0.11, now + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.12);
      osc.connect(g).connect(this.masterGain);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.13);
    });
  }

  playBury() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    [220, 180, 310].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.07);
      g.gain.setValueAtTime(0.12, now + i * 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.1);
      osc.connect(g).connect(this.masterGain);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.11);
    });
  }

  playScentPulse() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.35);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  playHawkScreech() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(2100, now);
    osc.frequency.exponentialRampToValueAtTime(1150, now + 0.42);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.46);
  }

  playCatHiss() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(320, now + 0.28);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  playCarHorn() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    [340, 425].forEach((freq) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.07, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g).connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.3);
    });
  }

  playHeartbeat(intensity = 0.6) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.24, 0.08 + intensity * 0.16);
    [0, 0.14].forEach((delay) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(72, now + delay);
      osc.frequency.exponentialRampToValueAtTime(36, now + delay + 0.1);
      g.gain.setValueAtTime(vol, now + delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.12);
      osc.connect(g).connect(this.masterGain);
      osc.start(now + delay);
      osc.stop(now + delay + 0.13);
    });
  }
}
