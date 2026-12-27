import type { WeaponId } from '../types/game';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSub: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private inverterOsc: OscillatorNode | null = null;
  private inverterGain: GainNode | null = null;
  private radioTimer: number | null = null;

  public radioStation = 0; // 0=Off, 1=Radio Kashmir, 2=Dal LoFi, 3=Srinagar HipHop, 4=Retro Koshur
  public muted = false;

  public unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.initContinuousNodes();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private initContinuousNodes() {
    if (!this.ctx) return;
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 52;

    this.engineSub = this.ctx.createOscillator();
    this.engineSub.type = 'triangle';
    this.engineSub.frequency.value = 26;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(lp);
    this.engineSub.connect(lp);
    lp.connect(this.engineGain).connect(this.ctx.destination);
    this.engineOsc.start();
    this.engineSub.start();

    this.sirenOsc = this.ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenGain = this.ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.sirenOsc.connect(this.sirenGain).connect(this.ctx.destination);
    this.sirenOsc.start();

    this.inverterOsc = this.ctx.createOscillator();
    this.inverterOsc.type = 'sine';
    this.inverterOsc.frequency.value = 100;
    this.inverterGain = this.ctx.createGain();
    this.inverterGain.gain.value = 0;
    this.inverterOsc.connect(this.inverterGain).connect(this.ctx.destination);
    this.inverterOsc.start();
  }

  public updateVehicleAudio(
    speedMs: number,
    inVehicle: boolean,
    sirenActive: boolean,
    isBulletBike: boolean,
    pddBlackout: boolean,
    timeSec: number
  ) {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineSub || !this.sirenGain || !this.sirenOsc || !this.inverterGain) return;
    const now = this.ctx.currentTime;
    if (this.muted || !inVehicle) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
    } else if (isBulletBike) {
      // Iconic Royal Enfield dug-dug-dug thump
      const thumpHz = 28 + Math.min(85, Math.abs(speedMs) * 2.2);
      const pulse = 0.65 + 0.35 * Math.sin(timeSec * (16 + Math.abs(speedMs) * 1.4));
      this.engineOsc.frequency.setTargetAtTime(thumpHz * 2, now, 0.04);
      this.engineSub.frequency.setTargetAtTime(thumpHz, now, 0.04);
      this.engineGain.gain.setTargetAtTime(0.075 * pulse, now, 0.04);
    } else {
      const rpm = 48 + Math.min(185, Math.abs(speedMs) * 4.5);
      this.engineOsc.frequency.setTargetAtTime(rpm, now, 0.06);
      this.engineSub.frequency.setTargetAtTime(rpm * 0.5, now, 0.06);
      this.engineGain.gain.setTargetAtTime(0.05 + Math.min(0.06, Math.abs(speedMs) * 0.002), now, 0.06);
    }

    if (this.muted || !sirenActive) {
      this.sirenGain.gain.setTargetAtTime(0, now, 0.08);
    } else {
      const wail = 650 + Math.sin(timeSec * 4.6) * 240;
      this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.04);
      this.sirenGain.gain.setTargetAtTime(0.045, now, 0.05);
    }

    this.inverterGain.gain.setTargetAtTime(pddBlackout && !this.muted ? 0.014 : 0, now, 0.25);
  }

  public playWeapon(id: WeaponId) {
    if (this.muted || !this.ctx || id === 'grappler') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = id === 'fists' ? 'sine' : 'sawtooth';
    const startFreq = id === 'shotgun' ? 140 : id === 'sniper' ? 310 : id === 'rifle' ? 220 : id === 'fists' ? 120 : 270;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + (id === 'shotgun' ? 0.22 : 0.12));
    g.gain.setValueAtTime(id === 'fists' ? 0.09 : 0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (id === 'shotgun' ? 0.24 : 0.14));
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playExplosion() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const bufSize = Math.floor(this.ctx.sampleRate * 0.65);
    const buf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.25));
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 320;
    const g = this.ctx.createGain();
    g.gain.value = 0.38;
    src.connect(lp).connect(g).connect(this.ctx.destination);
    src.start(now);
  }

  public playCrash() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(95, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playDriftScreech() {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 920 + Math.random() * 190;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.018, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playChime() {
    if (this.muted || !this.ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime + idx * 0.09;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  public getRadioLabel(): string {
    const labels = [
      'Radio Off',
      'Santoor Classics FM • Dal Sunset (Abhay Rustum)',
      'Downtown FM 98.3 • Lal Chowk Cypher (MC Kash)',
      'Gulmarg Beats • Chillai Kalan Synth',
      'Retro Koshur • Habba Khatoon Lo-Fi',
    ];
    return labels[this.radioStation] || labels[0];
  }

  public cycleRadio(advance = true): string {
    this.unlock();
    if (advance) this.radioStation = (this.radioStation + 1) % 5;
    else if (this.radioStation === 0) this.radioStation = 1;
    if (this.radioTimer !== null) {
      window.clearInterval(this.radioTimer);
      this.radioTimer = null;
    }
    const label = this.getRadioLabel();
    if (this.radioStation === 0) return label;

    const scales = [
      [],
      [293.66, 329.63, 392.0, 440.0, 523.25, 587.33],
      [110.0, 130.81, 146.83, 164.81, 196.0],
      [220.0, 261.63, 329.63, 349.23, 392.0],
      [261.63, 311.13, 349.23, 392.0, 466.16],
    ];
    const scale = scales[this.radioStation];
    let step = 0;
    this.radioTimer = window.setInterval(() => {
      if (this.muted || !this.ctx || this.radioStation === 0) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = this.radioStation === 2 ? 'sawtooth' : this.radioStation === 1 ? 'triangle' : 'sine';
      osc.frequency.value = scale[(step * 3 + (step % 2)) % scale.length];
      g.gain.setValueAtTime(0.03, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + 0.3);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.32);

      // Add subtle sub pulse on beat 0 & 2 for hip-hop / beats stations
      if ((this.radioStation === 2 || this.radioStation === 3) && step % 2 === 0) {
        const sub = this.ctx.createOscillator();
        const sg = this.ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(115, now);
        sub.frequency.exponentialRampToValueAtTime(38, now + 0.14);
        sg.gain.setValueAtTime(0.055, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        sub.connect(sg).connect(this.ctx.destination);
        sub.start(now);
        sub.stop(now + 0.16);
      }
      step++;
    }, this.radioStation === 4 ? 410 : 260);
    return label;
  }
}
