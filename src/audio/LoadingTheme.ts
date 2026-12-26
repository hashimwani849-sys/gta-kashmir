export class LoadingThemeAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private loopTimer: number | null = null;
  public unlocked = false;

  public unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.72;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
  }

  public playPoliceBadgeIntro() {
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;

    // Siren wail sweep
    const siren = this.ctx.createOscillator();
    const sGain = this.ctx.createGain();
    siren.type = 'triangle';
    siren.frequency.setValueAtTime(540, now);
    siren.frequency.linearRampToValueAtTime(920, now + 0.9);
    siren.frequency.linearRampToValueAtTime(580, now + 1.8);
    siren.frequency.linearRampToValueAtTime(880, now + 2.7);
    sGain.gain.setValueAtTime(0.01, now);
    sGain.gain.linearRampToValueAtTime(0.09, now + 0.4);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 3.2);
    siren.connect(sGain).connect(this.master);
    siren.start(now);
    siren.stop(now + 3.25);

    // Radio crackle burst + metallic badge hit at 1.2s
    const hit = this.ctx.createOscillator();
    const hGain = this.ctx.createGain();
    hit.type = 'sine';
    hit.frequency.setValueAtTime(140, now + 1.2);
    hit.frequency.exponentialRampToValueAtTime(38, now + 1.65);
    hGain.gain.setValueAtTime(0.32, now + 1.2);
    hGain.gain.exponentialRampToValueAtTime(0.001, now + 1.75);
    hit.connect(hGain).connect(this.master);
    hit.start(now + 1.2);
    hit.stop(now + 1.8);
  }

  public startLoadingTheme() {
    if (!this.ctx || !this.master || this.loopTimer !== null) return;
    const chords = [
      [196.0, 246.94, 293.66, 369.99], // Gmaj7
      [164.81, 196.0, 246.94, 293.66], // Em7
      [130.81, 164.81, 196.0, 246.94], // Cmaj7
      [146.83, 174.61, 220.0, 261.63], // Dm7
    ];
    const santoor = [392.0, 440.0, 493.88, 587.33, 659.25, 493.88, 440.0, 392.0];
    let step = 0;

    this.loopTimer = window.setInterval(() => {
      if (!this.ctx || !this.master) return;
      const now = this.ctx.currentTime;

      // Warm Rhodes chord every 4 beats
      if (step % 4 === 0) {
        const ch = chords[Math.floor(step / 4) % chords.length];
        ch.forEach(freq => {
          if (!this.ctx || !this.master) return;
          const o = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          o.type = 'sine';
          o.frequency.value = freq;
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.05, now + 0.08);
          g.gain.exponentialRampToValueAtTime(0.001, now + 1.55);
          o.connect(g).connect(this.master);
          o.start(now);
          o.stop(now + 1.6);
        });
        // Deep analog sub-bass pulse
        const bass = this.ctx.createOscillator();
        const bg = this.ctx.createGain();
        bass.type = 'triangle';
        bass.frequency.value = ch[0] * 0.5;
        bg.gain.setValueAtTime(0.14, now);
        bg.gain.exponentialRampToValueAtTime(0.001, now + 1.1);
        bass.connect(bg).connect(this.master);
        bass.start(now);
        bass.stop(now + 1.15);
      }

      // Boom-bap hi-hat tick
      const hatBuf = this.ctx.createBuffer(1, 1400, this.ctx.sampleRate);
      const d = hatBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 220);
      const hat = this.ctx.createBufferSource();
      hat.buffer = hatBuf;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 6500;
      const hg = this.ctx.createGain();
      hg.gain.value = step % 2 === 0 ? 0.035 : 0.018;
      hat.connect(hp).connect(hg).connect(this.master);
      hat.start(now);

      // Haunting Kashmiri Santoor/Rabab motif
      if (step % 2 === 1) {
        const s = this.ctx.createOscillator();
        const sg = this.ctx.createGain();
        s.type = 'triangle';
        s.frequency.value = santoor[step % santoor.length];
        sg.gain.setValueAtTime(0.032, now);
        sg.gain.exponentialRampToValueAtTime(0.0008, now + 0.52);
        s.connect(sg).connect(this.master);
        s.start(now);
        s.stop(now + 0.55);
      }
      step++;
    }, 390);
  }

  public fadeOutAndStop() {
    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.35);
    }
  }

  public playDropBoom() {
    if (!this.ctx || !this.master) return;
    this.master.gain.setValueAtTime(0.7, this.ctx.currentTime);
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(115, now);
    o.frequency.exponentialRampToValueAtTime(34, now + 0.24);
    g.gain.setValueAtTime(0.38, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    o.connect(g).connect(this.master);
    o.start(now);
    o.stop(now + 0.3);
  }
}
