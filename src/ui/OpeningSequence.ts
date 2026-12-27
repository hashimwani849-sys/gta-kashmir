import { LoadingThemeAudio } from '../audio/LoadingTheme';
import { LOADING_MEME_TIPS } from '../kashmir/KashmiriMemes';

interface OpeningSlideEntry {
  id: string;
  clean: string;
  parallax: boolean;
  fg?: string;
  bg?: string;
}

export class OpeningSequence {
  private root: HTMLElement;
  private theme = new LoadingThemeAudio();
  private stage: 'badge' | 'legal' | 'slides' | 'done' = 'badge';
  private stageStart = performance.now();
  private progress = 0;
  private stageLabel = 'Loading Srinagar Map...';
  private readyToPlay = false;
  private slides: OpeningSlideEntry[] = [
    { id: 'slide1', clean: './assets/opening/slide1_clean.webp', parallax: false },
    { id: 'slide2', clean: './assets/opening/slide2_clean.webp', parallax: false },
    { id: 'slide3', clean: './assets/opening/slide3_clean.webp', parallax: false },
    { id: 'slide4', clean: './assets/opening/slide4_clean.webp', parallax: false },
  ];
  private activeSlideIdx = 0;
  private slideElapsed = 0;
  private tipIdx = 0;
  private pointerOffset = { x: 0, y: 0 };
  private isRepeat = false;
  private rafId = 0;
  private grainCanvas!: HTMLCanvasElement;
  private audioBadge!: HTMLElement;

  constructor(
    container: HTMLElement,
    private onLaunch: (mode: 'new' | 'continue' | 'freeroam') => void,
    private onOpenSettings: () => void
  ) {
    this.root = document.createElement('div');
    this.root.id = 'gta-opening-root';
    this.root.className = 'opening-root';
    container.appendChild(this.root);
    this.isRepeat = localStorage.getItem('gta_kashmir_opening_seen') === '1';
    this.loadManifestAndRender();
  }

  private async loadManifestAndRender() {
    try {
      const res = await fetch('./assets/opening/opening_manifest.json');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.slides) && data.slides.length > 0) this.slides = data.slides;
      }
    } catch { /* fallback defaults */ }

    this.renderDOM();
    try { localStorage.setItem('gta_kashmir_opening_seen', '1'); } catch { /* ignore */ }
    this.bindGestureAudio();
    this.loop(performance.now());
  }

  private bindGestureAudio() {
    const unlockAll = () => {
      if (!this.theme.unlocked) {
        this.theme.unlock();
        if (this.stage === 'badge') this.theme.playPoliceBadgeIntro();
        if (this.stage === 'slides') this.theme.startLoadingTheme();
        if (this.audioBadge) this.audioBadge.style.display = 'none';
      }
    };
    window.addEventListener('pointerdown', unlockAll, { once: true });
    window.addEventListener('keydown', unlockAll, { once: true });
    window.addEventListener('pointermove', (e) => {
      this.pointerOffset.x = (e.clientX / window.innerWidth - 0.5) * 2;
      this.pointerOffset.y = (e.clientY / window.innerHeight - 0.5) * 2;
    });
    window.addEventListener('keydown', (e) => {
      if (this.stage !== 'slides' || !this.readyToPlay) return;
      if (e.code === 'Enter') this.triggerPlay('new');
      else if (e.code === 'KeyF') this.triggerPlay('freeroam');
      else if (e.code === 'KeyS') this.onOpenSettings();
    });
  }

  private renderDOM() {
    this.root.innerHTML = `
      <div class="op-stage op-badge" id="op-badge">
        <div class="op-strobe-left"></div>
        <div class="op-strobe-right"></div>
        <div class="op-studio-box">
          <div class="op-studio-k">K</div>
          <div class="op-studio-title">KASHMIR INTERACTIVE</div>
          <div class="op-studio-sub">INDEPENDENT TRIBUTE EDITION</div>
        </div>
      </div>

      <div class="op-stage op-legal" id="op-legal" style="display:none">
        <div class="op-legal-text">
          GRAND THEFT AUTO: KASHMIR IS AN INDEPENDENT OPEN-WORLD TRIBUTE PROJECT BUILT ON REAL SRINAGAR MAP DATA. ALL CHARACTERS, STORYLINES, AND VEHICLES ARE FICTIONAL.
        </div>
        <div class="op-autosave">
          <span class="op-ring-sm"></span>
          <span>This game features an autosave feature. Do not close the browser tab while this icon is displayed.</span>
        </div>
      </div>

      <div class="op-stage op-slides" id="op-slides" style="display:none">
        <div class="op-slide-layer" id="op-slide-layer"></div>
        <canvas class="op-grain" id="op-grain" width="320" height="180"></canvas>
        <div class="op-tip-bar" id="op-tip-bar">${LOADING_MEME_TIPS[0]}</div>
        <div class="op-prompts" id="op-prompts" style="display:none">
          <button class="op-prompt-btn primary" id="op-play-story">[ENTER / TAP] PLAY STORY MODE</button>
          <button class="op-prompt-btn" id="op-play-free">[F] FREE ROAM</button>
          <button class="op-prompt-btn" id="op-settings">[S] SETTINGS / GRAPHICS</button>
        </div>
        <div class="op-loading-bar" id="op-loading-bar">
          <span id="op-stage-text">Loading Srinagar Map...</span>
          <strong id="op-pct">0%</strong>
          <span class="op-ring"></span>
        </div>
        <button class="op-skip-btn" id="op-skip-btn" style="display:none">[SKIP]</button>
      </div>

      <div class="op-audio-hint" id="op-audio-hint">TAP OR PRESS ANY KEY FOR AUDIO</div>
    `;

    this.grainCanvas = this.root.querySelector('#op-grain')!;
    this.audioBadge = this.root.querySelector('#op-audio-hint')!;
    this.root.querySelector('#op-play-story')!.addEventListener('click', () => this.triggerPlay('new'));
    this.root.querySelector('#op-play-free')!.addEventListener('click', () => this.triggerPlay('freeroam'));
    this.root.querySelector('#op-settings')!.addEventListener('click', () => this.onOpenSettings());
    this.root.querySelector('#op-skip-btn')!.addEventListener('click', () => this.triggerPlay('new'));
    this.mountSlideDOM(0, true);
  }

  private mountSlideDOM(idx: number, instant = false) {
    const s = this.slides[idx % this.slides.length];
    const layer = this.root.querySelector('#op-slide-layer') as HTMLElement;
    const rawFallback = `./assets/opening/raw/${s.id}.png`;
    const frame = document.createElement('div');
    frame.className = instant ? 'op-slide-frame active' : 'op-slide-frame';
    if (s.parallax && s.bg && s.fg) {
      frame.innerHTML = `
        <img class="op-img-bg" src="${s.bg}" onerror="this.src='${s.clean}'" alt="Kashmir BG" />
        <img class="op-img-fg" src="${s.fg}" onerror="this.style.display='none'" alt="Kashmir FG" />
      `;
    } else {
      frame.innerHTML = `<img class="op-img-clean" src="${s.clean}" onerror="this.src='${rawFallback}'" alt="GTA Kashmir Slide" />`;
    }
    const prev = Array.from(layer.children);
    layer.appendChild(frame);
    if (instant) {
      prev.forEach(p => p.remove());
    } else {
      requestAnimationFrame(() => frame.classList.add('active'));
      window.setTimeout(() => prev.forEach(p => p.remove()), 1250);
    }
  }

  public setProgress(pct: number, label: string) {
    this.progress = Math.max(this.progress, Math.min(100, Math.round(pct)));
    this.stageLabel = label;
    const pctEl = this.root.querySelector('#op-pct');
    const txtEl = this.root.querySelector('#op-stage-text');
    if (pctEl) pctEl.textContent = `${this.progress}%`;
    if (txtEl) txtEl.textContent = this.progress >= 100 ? 'Ready in Srinagar' : this.stageLabel;

    if (this.progress >= 100 && !this.readyToPlay) {
      this.readyToPlay = true;
      const prompts = this.root.querySelector('#op-prompts') as HTMLElement;
      const skip = this.root.querySelector('#op-skip-btn') as HTMLElement;
      if (prompts) prompts.style.display = 'flex';
      if (skip) skip.style.display = 'block';
    }
  }

  public get isFinished(): boolean {
    return this.stage === 'done';
  }

  public jumpToSlidesForQA(slideIndex = 0) {
    this.stage = 'slides';
    this.activeSlideIdx = slideIndex;
    this.slideElapsed = 0;
    cancelAnimationFrame(this.rafId);
    (this.root.querySelector('#op-badge') as HTMLElement).style.display = 'none';
    (this.root.querySelector('#op-legal') as HTMLElement).style.display = 'none';
    (this.root.querySelector('#op-slides') as HTMLElement).style.display = 'block';
    this.mountSlideDOM(slideIndex, true);
    this.setProgress(100, 'Loading Story Mode...');
  }

  public triggerPlay(mode: 'new' | 'continue' | 'freeroam', immediate = false) {
    if (this.stage === 'done') return;
    this.stage = 'done';
    this.theme.fadeOutAndStop();
    cancelAnimationFrame(this.rafId);
    if (immediate) {
      this.root.style.display = 'none';
      this.onLaunch(mode);
      return;
    }
    this.root.style.transition = 'opacity 0.55s ease';
    this.root.style.opacity = '0';
    window.setTimeout(() => {
      this.root.style.display = 'none';
      this.onLaunch(mode);
    }, 550);
  }

  public playDropStepAudio() {
    this.theme.playDropBoom();
  }

  private drawFilmGrain() {
    const ctx = this.grainCanvas?.getContext('2d');
    if (!ctx) return;
    const w = this.grainCanvas.width, h = this.grainCanvas.height;
    const img = ctx.createImageData(w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = (Math.random() * 255) | 0;
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 15;
    }
    ctx.putImageData(img, 0, 0);
  }

  private loop = (now: number) => {
    if (this.stage === 'done') return;
    this.rafId = requestAnimationFrame(this.loop);
    const sec = (now - this.stageStart) / 1000;

    if (this.stage === 'badge') {
      if (sec > 5.0) {
        this.stage = 'legal';
        this.stageStart = now;
        (this.root.querySelector('#op-badge') as HTMLElement).style.display = 'none';
        (this.root.querySelector('#op-legal') as HTMLElement).style.display = 'flex';
      }
      return;
    }

    if (this.stage === 'legal') {
      if (sec > 3.5) {
        this.stage = 'slides';
        this.stageStart = now;
        (this.root.querySelector('#op-legal') as HTMLElement).style.display = 'none';
        (this.root.querySelector('#op-slides') as HTMLElement).style.display = 'block';
        if (this.theme.unlocked) this.theme.startLoadingTheme();
      }
      return;
    }

    // Stage 3: 2.5D Parallax Slideshow (6.5s per slide)
    this.slideElapsed += 0.016;
    if (this.slideElapsed >= 6.5) {
      this.slideElapsed = 0;
      this.activeSlideIdx = (this.activeSlideIdx + 1) % this.slides.length;
      this.tipIdx = (this.tipIdx + 1) % LOADING_MEME_TIPS.length;
      this.mountSlideDOM(this.activeSlideIdx);
      const tipEl = this.root.querySelector('#op-tip-bar');
      if (tipEl) tipEl.textContent = LOADING_MEME_TIPS[this.tipIdx];
    }

    // Returning players can skip straight in after 4 seconds.
    if (this.isRepeat && this.slideElapsed >= 4.0) {
      const skip = this.root.querySelector('#op-skip-btn') as HTMLElement | null;
      if (skip) skip.style.display = 'block';
    }

    const t = Math.min(1, this.slideElapsed / 6.5);
    const bg = this.root.querySelector('.op-img-bg') as HTMLElement | null;
    const fg = this.root.querySelector('.op-img-fg') as HTMLElement | null;
    const clean = this.root.querySelector('.op-img-clean') as HTMLElement | null;

    if (bg && fg) {
      const bgX = (1.2 - 2.4 * t) + this.pointerOffset.x * 0.8;
      const bgS = 1.08 - 0.05 * t;
      const fgX = (-1.8 + 3.6 * t) - this.pointerOffset.x * 1.4;
      const fgS = 1.02 + 0.04 * t;
      bg.style.transform = `translate3d(${bgX}%, ${this.pointerOffset.y * 0.5}%, 0) scale(${bgS})`;
      fg.style.transform = `translate3d(${fgX}%, ${-this.pointerOffset.y * 0.8}%, 0) scale(${fgS})`;
    } else if (clean) {
      const kbX = (-1.2 + 2.4 * t) + this.pointerOffset.x * 0.9;
      const kbS = 1.02 + 0.05 * t;
      clean.style.transform = `translate3d(${kbX}%, ${this.pointerOffset.y * 0.6}%, 0) scale(${kbS})`;
    }

    if (Math.random() < 0.35) this.drawFilmGrain();
  };
}
