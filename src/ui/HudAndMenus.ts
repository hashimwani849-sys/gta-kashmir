import type { EndingId, GraphicsQuality, KashmirItemId, KashmirMapData, SaveState, SeasonMode, WeaponId, WeatherMode } from '../types/game';
import { PROTAGONISTS, WEAPONS, type PlayerController } from '../player/PlayerController';
import type { WantedSystem } from '../police/WantedSystem';
import { CAMPAIGN_MISSIONS, type CampaignManager } from '../missions/CampaignManager';
import type { RoadPathfinder } from '../world/Pathfinder';
import type { WorldBuilder } from '../world/WorldBuilder';
import type { AudioEngine } from '../audio/AudioEngine';
import type { KashmirMemesEngine } from '../kashmir/KashmiriMemes';
import type { KashmirWorldEvents } from '../kashmir/KashmirWorldEvents';
import type { PickupsAndProperties } from '../world/PickupsAndProperties';

export class HudAndMenus {
  public isPaused = false;
  public isTitleOpen = true;
  public isPhoneOpen = false;
  public isWheelOpen = false;
  public slangToastMsg = '';
  private slangTimer = 0;
  private radioTimer = 0;
  private gpsRoute: [number, number][] = [];
  private lastRouteKey = '';

  private minimap!: HTMLCanvasElement;
  private fullmap!: HTMLCanvasElement;
  private locHeader!: HTMLElement;
  private hpBar!: HTMLElement;
  private armorBar!: HTMLElement;
  private specBar!: HTMLElement;
  private cashEl!: HTMLElement;
  private weaponIcon!: HTMLImageElement;
  private weaponAmmo!: HTMLElement;
  private speedEl!: HTMLElement;
  private streetEl!: HTMLElement;
  private starsRow!: HTMLElement;
  private missionBanner!: HTMLElement;
  private slangEl!: HTMLElement;
  private radioEl!: HTMLElement;
  private actionEl!: HTMLElement;
  private lockEl!: HTMLElement;
  private lbTop!: HTMLElement;
  private lbBot!: HTMLElement;
  private subtitleEl!: HTMLElement;
  private pauseModal!: HTMLElement;
  private phoneShell!: HTMLElement;
  private wheelOverlay!: HTMLElement;
  private statusOverlay!: HTMLElement;
  private endingOverlay!: HTMLElement;
  private creditsOverlay!: HTMLElement;
  private touchLayer!: HTMLElement;

  constructor(
    private root: HTMLElement,
    private map: KashmirMapData,
    private pathfinder: RoadPathfinder,
    private world: WorldBuilder,
    private audio: AudioEngine,
    private save: SaveState,
    private campaign: CampaignManager,
    private wanted: WantedSystem,
    private memes: KashmirMemesEngine,
    private events: KashmirWorldEvents,
    private player: PlayerController,
    private properties: PickupsAndProperties,
    private onSave: () => void,
    private onStartPlay: (mode: 'new' | 'continue' | 'freeroam') => void,
    private onQualityChange: (q: GraphicsQuality) => void,
    private onCheat: (code: string) => string,
    private onBuyProperty: () => void
  ) {
    this.renderShell();
  }

  private renderShell() {
    this.root.innerHTML = `
      <div class="crosshair"></div>
      <div class="lock-reticle" id="lock-reticle" style="display:none"></div>
      <div class="letterbox-bar letterbox-top" id="lb-top" style="display:none"></div>
      <div class="letterbox-bar letterbox-bottom" id="lb-bot" style="display:none"></div>

      <div class="hud-top-left">
        <div class="loc-header" id="loc-header">Lal Chowk <span>• 15:10 • Autumn</span></div>
        <div class="top-icon-bar">
          <button class="ico-btn" id="ic-map" title="Map & Menu"><svg viewBox="0 0 24 24"><polygon points="1 6 8 2 16 6 23 2 23 18 16 22 8 18 1 22"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg></button>
          <button class="ico-btn" id="ic-day" title="Day / Night"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg></button>
          <button class="ico-btn" id="ic-season" title="Season"><svg viewBox="0 0 24 24"><path d="M12 2L9 9l-7 2 5 5-1 7 6-3 6 3-1-7 5-5-7-2z"/></svg></button>
          <button class="ico-btn" id="ic-veh" title="Cycle Kashmir Vehicle"><svg viewBox="0 0 24 24"><path d="M5 17h14v-5l-2-5H7L5 12z"/><circle cx="7.5" cy="17" r="2"/><circle cx="16.5" cy="17" r="2"/></svg></button>
          <button class="ico-btn" id="ic-cam" title="Camera Mode"><svg viewBox="0 0 24 24"><path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg></button>
          <button class="ico-btn" id="ic-fs" title="Fullscreen"><svg viewBox="0 0 24 24"><path d="M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3"/></svg></button>
        </div>
      </div>

      <div class="mission-banner" id="mission-banner" style="display:none"></div>
      <div class="radio-toast" id="radio-toast" style="display:none"></div>
      <div class="action-prompt" id="action-prompt" style="display:none"></div>
      <div class="slang-toast" id="slang-toast" style="display:none"></div>
      <div class="subtitle-box" id="subtitle-box" style="display:none"></div>

      <div class="hud-bottom-left">
        <div class="minimap-wrap"><canvas id="minimap-canvas" width="224" height="152"></canvas></div>
        <div class="stat-bars">
          <div class="bar-bg"><div class="bar-fill bar-hp" id="bar-hp" style="width:100%"></div></div>
          <div class="bar-bg"><div class="bar-fill bar-armor" id="bar-armor" style="width:65%"></div></div>
          <div class="bar-bg"><div class="bar-fill bar-spec" id="bar-spec" style="width:100%"></div></div>
        </div>
      </div>

      <div class="hud-top-right">
        <div class="wanted-row" id="wanted-row"></div>
        <div class="cash-box" id="cash-box">₹${this.save.cash.toLocaleString()}</div>
        <div class="weapon-box">
          <img id="weapon-icon" src="./assets/icons/pistol.svg" alt="weapon" />
          <div class="ammo-txt" id="weapon-ammo">Ayaan • 9mm Pistol</div>
        </div>
      </div>

      <div class="hud-bottom-right">
        <div class="street-toast" id="street-toast">Lal Chowk (Ghanta Ghar)</div>
        <div class="speedo-box" id="speedo-box">0 <span>KM/H</span></div>
      </div>

      <div class="touch-controls" id="touch-controls" style="display:${this.save.touchControls ? 'block' : 'none'}">
        <div class="touch-pad" id="touch-pad"><div class="touch-knob" id="touch-knob"></div></div>
        <div class="touch-look" id="touch-look"></div>
        <div class="touch-btns">
          <button class="touch-btn" id="tb-fire">FIRE</button>
          <button class="touch-btn" id="tb-enter">CAR</button>
          <button class="touch-btn" id="tb-jump">JUMP</button>
          <button class="touch-btn" id="tb-wheel">WHEEL</button>
          <button class="touch-btn" id="tb-phone">PHONE</button>
          <button class="touch-btn" id="tb-map">MAP</button>
        </div>
      </div>

      <div class="phone-shell" id="phone-shell" style="display:none"></div>
      <div class="wheel-overlay" id="wheel-overlay" style="display:none"></div>
      <div class="status-overlay" id="status-overlay" style="display:none"></div>
      <div class="modal-overlay" id="ending-overlay" style="display:none"></div>
      <div class="credits-overlay" id="credits-overlay" style="display:none"></div>

      <div class="modal-overlay" id="pause-modal" style="display:none">
        <div class="modal-card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
            <div style="font-family:Impact,sans-serif;font-size:28px">SRINAGAR GPS • SETTINGS • CAMPAIGN</div>
            <button class="btn-gta" id="btn-resume">RESUME</button>
          </div>
          <div class="modal-grid">
            <div>
              <div style="font-size:12px;color:#f59e0b;font-weight:800;margin-bottom:6px">KASHMIR MAP (TAP TO SET GPS WAYPOINT)</div>
              <canvas id="fullmap-canvas" width="520" height="340"></canvas>
            </div>
            <div style="display:flex;flex-direction:column;gap:10px">
              <div style="display:flex;flex-wrap:wrap;gap:6px">
                ${(['mobile', 'low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map(q => `<button class="btn-ghost" data-qual="${q}">${q.toUpperCase()}</button>`).join('')}
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px">
                <button class="btn-ghost" data-weather="clear">Clear</button>
                <button class="btn-ghost" data-weather="golden">Golden Hr</button>
                <button class="btn-ghost" data-weather="rain">Rain</button>
                <button class="btn-ghost" data-weather="snow">Chillai Snow</button>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:6px">
                <button class="btn-ghost" id="btn-toggle-slang">English Slang: ${this.save.englishSlangMeanings ? 'ON' : 'OFF'}</button>
                <button class="btn-ghost" id="btn-toggle-touch">Touch UI: ${this.save.touchControls ? 'ON' : 'OFF'}</button>
                <button class="btn-ghost" id="btn-radio">Radio</button>
                <button class="btn-ghost" id="btn-switch-hero">Switch Hero (Alt)</button>
              </div>
              <div id="mission-list" style="max-height:175px;overflow-y:auto"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.minimap = this.root.querySelector('#minimap-canvas')!;
    this.fullmap = this.root.querySelector('#fullmap-canvas')!;
    this.locHeader = this.root.querySelector('#loc-header')!;
    this.hpBar = this.root.querySelector('#bar-hp')!;
    this.armorBar = this.root.querySelector('#bar-armor')!;
    this.specBar = this.root.querySelector('#bar-spec')!;
    this.cashEl = this.root.querySelector('#cash-box')!;
    this.weaponIcon = this.root.querySelector('#weapon-icon')!;
    this.weaponAmmo = this.root.querySelector('#weapon-ammo')!;
    this.speedEl = this.root.querySelector('#speedo-box')!;
    this.streetEl = this.root.querySelector('#street-toast')!;
    this.starsRow = this.root.querySelector('#wanted-row')!;
    this.missionBanner = this.root.querySelector('#mission-banner')!;
    this.slangEl = this.root.querySelector('#slang-toast')!;
    this.radioEl = this.root.querySelector('#radio-toast')!;
    this.actionEl = this.root.querySelector('#action-prompt')!;
    this.lockEl = this.root.querySelector('#lock-reticle')!;
    this.lbTop = this.root.querySelector('#lb-top')!;
    this.lbBot = this.root.querySelector('#lb-bot')!;
    this.subtitleEl = this.root.querySelector('#subtitle-box')!;
    this.pauseModal = this.root.querySelector('#pause-modal')!;
    this.phoneShell = this.root.querySelector('#phone-shell')!;
    this.wheelOverlay = this.root.querySelector('#wheel-overlay')!;
    this.statusOverlay = this.root.querySelector('#status-overlay')!;
    this.endingOverlay = this.root.querySelector('#ending-overlay')!;
    this.creditsOverlay = this.root.querySelector('#credits-overlay')!;
    this.touchLayer = this.root.querySelector('#touch-controls')!;

    for (let i = 0; i < 5; i++) {
      const img = document.createElement('img');
      img.src = './assets/icons/star.svg';
      img.className = 'star-icon';
      this.starsRow.appendChild(img);
    }

    this.bindEvents();
  }

  private bindEvents() {
    this.root.querySelector('#ic-map')!.addEventListener('click', () => this.setPaused(!this.isPaused));
    this.root.querySelector('#ic-day')!.addEventListener('click', () => {
      this.save.timeOfDay = this.save.timeOfDay > 19 || this.save.timeOfDay < 6 ? 15.2 : 21.5;
      this.world.setTimeAndWeather(this.save.timeOfDay, this.save.weather);
      this.onSave();
    });
    this.root.querySelector('#ic-season')!.addEventListener('click', () => {
      const order: SeasonMode[] = ['spring', 'summer', 'autumn', 'winter'];
      const cur = (this.save.season || 'autumn') as SeasonMode;
      const next = order[(order.indexOf(cur) + 1) % order.length];
      this.save.season = next;
      this.world.setSeason(next);
      this.showSlangToast(`Season: ${next.toUpperCase()}`);
      this.onSave();
    });
    this.root.querySelector('#ic-veh')!.addEventListener('click', () => {
      const codes = ['AMBASSADOR', 'SUMO', 'SPLENDOR', 'EAUTO', 'SMARTBUS', 'TONGA', 'SNOWMOBILE'];
      const pick = codes[Math.floor(Math.random() * codes.length)];
      this.showSlangToast(this.onCheat(pick));
    });
    this.root.querySelector('#ic-cam')!.addEventListener('click', () => {
      this.player.camMode = ((this.player.camMode + 1) % 3) as 0 | 1 | 2;
      const labels = ['Third-Person Cam', 'First-Person Cam', 'Cinematic Film Cam'];
      this.showSlangToast(labels[this.player.camMode]);
    });
    this.root.querySelector('#ic-fs')!.addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
      else document.exitFullscreen?.().catch(() => {});
    });
    this.root.querySelector('#btn-resume')!.addEventListener('click', () => this.setPaused(false));
    this.root.querySelectorAll('[data-qual]').forEach(b => b.addEventListener('click', () => {
      const q = b.getAttribute('data-qual') as GraphicsQuality;
      this.save.quality = q; this.onQualityChange(q); this.onSave();
    }));
    this.root.querySelectorAll('[data-weather]').forEach(b => b.addEventListener('click', () => {
      const w = b.getAttribute('data-weather') as WeatherMode;
      this.save.weather = w;
      this.world.setTimeAndWeather(w === 'golden' ? 17.6 : 15.0, w);
      this.onSave();
    }));
    this.root.querySelector('#btn-toggle-slang')!.addEventListener('click', (e) => {
      this.save.englishSlangMeanings = !this.save.englishSlangMeanings;
      (e.target as HTMLElement).textContent = `English Slang: ${this.save.englishSlangMeanings ? 'ON' : 'OFF'}`;
      this.onSave();
    });
    this.root.querySelector('#btn-toggle-touch')!.addEventListener('click', (e) => {
      this.save.touchControls = !this.save.touchControls;
      this.touchLayer.style.display = this.save.touchControls ? 'block' : 'none';
      (e.target as HTMLElement).textContent = `Touch UI: ${this.save.touchControls ? 'ON' : 'OFF'}`;
      this.onSave();
    });
    this.root.querySelector('#btn-radio')!.addEventListener('click', () => this.showSlangToast(`♪ ${this.audio.cycleRadio()}`));
    this.root.querySelector('#btn-switch-hero')!.addEventListener('click', () => {
      this.player.switchProtagonist();
      this.setPaused(false);
    });

    this.fullmap.addEventListener('click', (ev) => {
      const r = this.fullmap.getBoundingClientRect();
      const wx = (((ev.clientX - r.left) / r.width) - 0.5) * 3200;
      const wz = (((ev.clientY - r.top) / r.height) - 0.5) * 2400;
      this.campaign.waypoint = [wx, wz];
      this.lastRouteKey = '';
      this.drawFullMap();
    });

    // Touch controls
    const pad = this.root.querySelector('#touch-pad') as HTMLElement;
    const knob = this.root.querySelector('#touch-knob') as HTMLElement;
    pad.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const r = pad.getBoundingClientRect();
      const t = e.touches[0];
      const dx = Math.max(-1, Math.min(1, (t.clientX - (r.left + r.width / 2)) / 36));
      const dy = Math.max(-1, Math.min(1, (t.clientY - (r.top + r.height / 2)) / 36));
      this.player.touchMove = { x: dx, y: dy };
      knob.style.transform = `translate(${dx * 24}px, ${dy * 24}px)`;
    }, { passive: false });
    pad.addEventListener('touchend', () => { this.player.touchMove = { x: 0, y: 0 }; knob.style.transform = 'translate(0,0)'; });

    let prevTouchX = 0, prevTouchY = 0;
    const lookArea = this.root.querySelector('#touch-look') as HTMLElement;
    lookArea.addEventListener('touchstart', (e) => { prevTouchX = e.touches[0].clientX; prevTouchY = e.touches[0].clientY; }, { passive: true });
    lookArea.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const t = e.touches[0];
      this.player.camYaw -= (t.clientX - prevTouchX) * 0.006;
      this.player.camPitch = Math.max(-0.4, Math.min(0.8, this.player.camPitch + (t.clientY - prevTouchY) * 0.004));
      prevTouchX = t.clientX; prevTouchY = t.clientY;
    }, { passive: false });

    this.root.querySelector('#tb-fire')!.addEventListener('touchstart', () => { this.audio.unlock(); this.player.mouseDown = true; });
    this.root.querySelector('#tb-fire')!.addEventListener('touchend', () => { this.player.mouseDown = false; });
    this.root.querySelector('#tb-enter')!.addEventListener('click', () => { this.audio.unlock(); this.player.toggleVehicle(); });
    this.root.querySelector('#tb-jump')!.addEventListener('touchstart', () => this.player.keys.add('Space'));
    this.root.querySelector('#tb-jump')!.addEventListener('touchend', () => this.player.keys.delete('Space'));
    this.root.querySelector('#tb-phone')!.addEventListener('click', () => this.togglePhone());
    this.root.querySelector('#tb-wheel')!.addEventListener('click', () => this.toggleWeaponWheel());
    this.root.querySelector('#tb-map')!.addEventListener('click', () => this.setPaused(!this.isPaused));
  }

  public showRadioToast(label: string) {
    this.radioTimer = 3.5;
    this.radioEl.textContent = `♪ ${label}`;
    this.radioEl.style.display = 'block';
  }

  public setActionPrompt(msg: string | null) {
    this.actionEl.style.display = msg ? 'block' : 'none';
    if (msg) this.actionEl.textContent = msg;
  }

  public setLockReticle(sx: number | null, sy: number | null) {
    if (sx === null || sy === null) { this.lockEl.style.display = 'none'; return; }
    this.lockEl.style.display = 'block';
    this.lockEl.style.left = `${sx}px`;
    this.lockEl.style.top = `${sy}px`;
  }

  public setLetterbox(on: boolean) {
    this.lbTop.style.display = on ? 'block' : 'none';
    this.lbBot.style.display = on ? 'block' : 'none';
  }

  public showSlangToast(msg: string) {
    this.slangToastMsg = msg;
    this.slangTimer = 4.2;
    this.slangEl.textContent = msg;
    this.slangEl.style.display = 'block';
  }

  public togglePhone() {
    this.isPhoneOpen = !this.isPhoneOpen;
    this.phoneShell.style.display = this.isPhoneOpen ? 'block' : 'none';
    if (this.isPhoneOpen) {
      if (document.pointerLockElement) document.exitPointerLock();
      this.renderPhone();
    }
  }

  private renderPhone() {
    this.phoneShell.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
        <strong style="color:#e5a93c;letter-spacing:0.8px">KASHPHONE</strong>
        <button class="btn-ghost" id="ph-close" style="padding:3px 8px;font-size:11px">X</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:10px">
        <button class="btn-ghost" id="ph-pdd" style="padding:5px 8px;font-size:11px">PDD Curtailment</button>
        <button class="btn-ghost" id="ph-sumo" style="padding:5px 8px;font-size:11px">Request Sumo</button>
        <button class="btn-ghost" id="ph-snap" style="padding:5px 8px;font-size:11px">Snapmatic</button>
      </div>
      <div style="display:flex;gap:4px;margin-bottom:10px">
        <input id="ph-cheat-inp" placeholder="Cheat: SUMO, SPLENDOR, TONGA..." style="flex:1;padding:6px;border-radius:4px;border:1px solid #334155;background:#101419;color:#fff;font-size:12px"/>
        <button class="btn-gta" id="ph-cheat-go" style="padding:5px 10px;font-size:11px">DIAL</button>
      </div>
      <div style="font-size:11px;font-weight:800;color:#e5a93c;margin-bottom:6px">KASHGRAM MEMEFEED</div>
      ${this.memes.feed.slice(0, 5).map(m => `
        <div class="meme-card" style="border-left-color:#e5a93c">
          <div style="font-weight:800;color:#fde68a">${m.title} <span style="color:#94a3b8">${m.tag}</span></div>
          <div style="color:#cbd5e1;margin-top:3px">${m.caption}</div>
        </div>
      `).join('')}
    `;
    this.phoneShell.querySelector('#ph-close')!.addEventListener('click', () => this.togglePhone());
    this.phoneShell.querySelector('#ph-pdd')!.addEventListener('click', () => this.events.triggerPddBlackout(m => this.showSlangToast(m)));
    this.phoneShell.querySelector('#ph-sumo')!.addEventListener('click', () => {
      const msg = this.onCheat('SUMO');
      this.showSlangToast(msg);
    });
    this.phoneShell.querySelector('#ph-snap')!.addEventListener('click', () => {
      this.memes.pushDynamicMeme('SNAPMATIC SRINAGAR', `Captured at ${this.world.nearestStreetName(this.player.pos.x, this.player.pos.z)}!`, '#Snapmatic', '#e5a93c');
      this.renderPhone();
    });
    this.phoneShell.querySelector('#ph-cheat-go')!.addEventListener('click', () => {
      const val = (this.phoneShell.querySelector('#ph-cheat-inp') as HTMLInputElement).value.trim().toUpperCase();
      if (val) this.showSlangToast(this.onCheat(val));
    });
  }

  public toggleWeaponWheel(forceOpen?: boolean) {
    this.isWheelOpen = forceOpen !== undefined ? forceOpen : !this.isWheelOpen;
    this.wheelOverlay.style.display = this.isWheelOpen ? 'flex' : 'none';
    if (this.isWheelOpen) {
      if (document.pointerLockElement) document.exitPointerLock();
      const ids = Object.keys(WEAPONS) as WeaponId[];
      const cur = WEAPONS[this.player.weapon];
      const dmgPct = Math.min(100, Math.round((cur.damage / 150) * 100));
      const ratePct = Math.min(100, Math.round(((1.05 - Math.min(0.95, cur.fireRate)) / 0.96) * 100));
      const rangePct = Math.min(100, Math.round((cur.range / 320) * 100));
      const slots = ids.map((id, i) => {
        const w = WEAPONS[id];
        const locked = id === 'grappler' && !this.player.grapplerUnlocked;
        const ang = (i / ids.length) * Math.PI * 2 - Math.PI / 2;
        const rx = 50 + Math.cos(ang) * 38;
        const ry = 50 + Math.sin(ang) * 38;
        return `<button class="wheel-slot ${this.player.weapon === id ? 'active' : ''}" data-weap="${id}" ${locked ? 'disabled' : ''} style="left:${rx.toFixed(1)}%;top:${ry.toFixed(1)}%">
          <img src="${w.icon}" alt="${w.name}" />
          <span>${w.name.split(' ').slice(-1)[0]}</span>
        </button>`;
      }).join('');

      const items: { id: KashmirItemId; label: string }[] = [
        { id: 'kangri', label: 'Kangri' },
        { id: 'noonchai', label: 'Noon Chai' },
        { id: 'umbrella', label: 'Umbrella' },
        { id: 'torch', label: 'Torch' },
      ];

      this.wheelOverlay.innerHTML = `<div class="wheel-panel">
        <div class="wheel-title">WEAPONS &amp; KASHMIRI ITEMS</div>
        <div class="wheel-ring">
          ${slots}
          <div class="wheel-hub">
            <div style="font-weight:800;color:#f4f1ea;font-size:13px">${cur.name}</div>
            <div style="font-size:10px;color:#cbd5e1;margin-bottom:4px">${cur.magSize > 0 ? `${this.player.ammo[this.player.weapon]}/${this.player.reserveAmmo[this.player.weapon]}` : 'MELEE / GADGET'}</div>
            <div class="wheel-stat"><span>DMG</span><div><i style="width:${dmgPct}%"></i></div></div>
            <div class="wheel-stat"><span>RPM</span><div><i style="width:${ratePct}%"></i></div></div>
            <div class="wheel-stat"><span>RNG</span><div><i style="width:${rangePct}%"></i></div></div>
          </div>
        </div>
        <div class="wheel-items-bar">
          ${items.map(it => `<button class="btn-ghost ${this.player.activeItem === it.id ? 'active' : ''}" data-item="${it.id}">${it.label}</button>`).join('')}
        </div>
        <div class="wheel-radio-bar">
          <button class="btn-gta" id="wheel-radio-btn">${this.audio.getRadioLabel()}</button>
          <button class="btn-ghost" id="wheel-phone-btn">Phone</button>
          <button class="btn-ghost" id="wheel-close-btn">Resume [Tab]</button>
        </div>
      </div>`;
      this.wheelOverlay.querySelectorAll('[data-weap]').forEach(b => b.addEventListener('click', () => {
        this.player.weapon = b.getAttribute('data-weap') as WeaponId;
        this.toggleWeaponWheel(false);
      }));
      this.wheelOverlay.querySelectorAll('[data-item]').forEach(b => b.addEventListener('click', () => {
        const msg = this.player.useKashmirItem(b.getAttribute('data-item') as KashmirItemId);
        this.showSlangToast(msg);
        this.toggleWeaponWheel(false);
      }));
      this.wheelOverlay.querySelector('#wheel-phone-btn')!.addEventListener('click', () => {
        this.toggleWeaponWheel(false);
        this.togglePhone();
      });
      this.wheelOverlay.querySelector('#wheel-radio-btn')!.addEventListener('click', (e) => {
        const lbl = this.audio.cycleRadio(true);
        (e.target as HTMLElement).textContent = lbl;
        this.showRadioToast(lbl);
      });
      this.wheelOverlay.querySelector('#wheel-close-btn')!.addEventListener('click', () => this.toggleWeaponWheel(false));
    }
  }

  public showEndingChoice(onPick: (e: EndingId) => void) {
    if (document.pointerLockElement) document.exitPointerLock();
    this.endingOverlay.style.display = 'flex';
    this.endingOverlay.innerHTML = `
      <div class="modal-card" style="max-width:560px">
        <div style="font-family:Impact,sans-serif;font-size:32px;color:#f59e0b">FINAL CHOICE — FAROOQ MIR CORNERED</div>
        <p style="font-size:13px;color:#cbd5e1">Farooq Mir and Commissioner Bhat have Dal Gate surrounded. Choose Srinagar's fate on Ayaan's KashPhone:</p>
        <button class="btn-ghost" id="end-a">Ending A: "Cold Snow" — Take the gold alone and vanish into Gulmarg.</button>
        <button class="btn-ghost" id="end-b">Ending B: "The Deal" — Cut a secret truce with Commissioner Bhat.</button>
        <button class="btn-gta" id="end-c">Ending C: "Zindabad Kashmir" (Recommended True Finale) — Unite all 3 Heroes & liberate Srinagar!</button>
      </div>
    `;
    const pick = (id: EndingId) => { this.endingOverlay.style.display = 'none'; onPick(id); };
    this.endingOverlay.querySelector('#end-a')!.addEventListener('click', () => pick('cold_snow'));
    this.endingOverlay.querySelector('#end-b')!.addEventListener('click', () => pick('the_deal'));
    this.endingOverlay.querySelector('#end-c')!.addEventListener('click', () => pick('zindabad_kashmir'));
  }

  public setPaused(p: boolean) {
    this.isPaused = p;
    this.pauseModal.style.display = p ? 'flex' : 'none';
    if (p) {
      if (document.pointerLockElement) document.exitPointerLock();
      const list = this.root.querySelector('#mission-list')!;
      list.innerHTML = CAMPAIGN_MISSIONS.map(m => {
        const done = this.campaign.completed.has(m.id);
        return `<div style="display:flex;justify-content:space-between;align-items:center;padding:5px 0;border-bottom:1px solid rgba(255,255,255,0.08);font-size:12px">
          <span>${done ? '✓ ' : ''}[${m.act}] ${m.title}</span>
          <button class="btn-ghost" data-mis="${m.id}" style="padding:3px 8px;font-size:11px">Play</button>
        </div>`;
      }).join('');
      list.querySelectorAll('[data-mis]').forEach(b => b.addEventListener('click', () => {
        this.campaign.startMissionById(b.getAttribute('data-mis')!, this.player, this.wanted, this.events);
        this.setPaused(false);
      }));
      this.drawFullMap();
    }
  }

  private drawFullMap() {
    const ctx = this.fullmap.getContext('2d');
    if (!ctx) return;
    const W = this.fullmap.width, H = this.fullmap.height;
    ctx.fillStyle = '#09101c'; ctx.fillRect(0, 0, W, H);
    const toPx = (x: number, z: number): [number, number] => [((x / 3200) + 0.5) * W, ((z / 2400) + 0.5) * H];
    ctx.fillStyle = '#124e66';
    for (const w of this.map.water) {
      ctx.beginPath();
      w.poly.forEach(([x, z], i) => { const [px, py] = toPx(x, z); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.6;
    for (const r of this.map.roads) {
      ctx.beginPath();
      r.pts.forEach(([x, z], i) => { const [px, py] = toPx(x, z); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
      ctx.stroke();
    }
    ctx.font = '10px sans-serif';
    for (const p of this.map.pois.slice(0, 10)) {
      const [px, py] = toPx(p.x, p.z);
      ctx.fillStyle = '#f59e0b'; ctx.beginPath(); ctx.arc(px, py, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e2e8f0'; ctx.fillText(p.name, px + 5, py + 3);
    }
    if (this.campaign.waypoint) {
      const [wx, wy] = toPx(this.campaign.waypoint[0], this.campaign.waypoint[1]);
      ctx.fillStyle = '#a855f7'; ctx.beginPath(); ctx.arc(wx, wy, 5.5, 0, Math.PI * 2); ctx.fill();
    }
  }

  public update(dt: number) {
    if (this.slangTimer > 0) {
      this.slangTimer -= dt;
      if (this.slangTimer <= 0) this.slangEl.style.display = 'none';
    }
    if (this.radioTimer > 0) {
      this.radioTimer -= dt;
      if (this.radioTimer <= 0) this.radioEl.style.display = 'none';
    }

    this.hpBar.style.width = `${Math.max(0, this.player.hp)}%`;
    this.armorBar.style.width = `${Math.max(0, this.player.armor)}%`;
    this.specBar.style.width = `${Math.max(0, this.player.specialEnergy)}%`;
    this.cashEl.textContent = `₹${this.save.cash.toLocaleString()}`;

    const hero = PROTAGONISTS[this.player.protagonistId];
    const spec = WEAPONS[this.player.weapon];
    this.weaponIcon.src = spec.icon;
    this.weaponAmmo.textContent = spec.magSize > 0
      ? `${hero.name} • ${spec.name} (${this.player.ammo[this.player.weapon]}/${this.player.reserveAmmo[this.player.weapon]})`
      : `${hero.name} • ${spec.name}`;

    const kmh = this.player.activeVehicle ? Math.round(Math.abs(this.player.activeVehicle.speed) * 3.6) : 0;
    const overloadTxt = this.player.activeVehicle?.kind === 'sumo' ? ` • ${this.player.activeVehicle.passengers}/12 PAX` : '';
    this.speedEl.innerHTML = `${kmh} <span>KM/H${overloadTxt}</span>`;
    const street = this.world.nearestStreetName(this.player.pos.x, this.player.pos.z);
    const hr = Math.floor(this.save.timeOfDay) % 24;
    const min = Math.floor((this.save.timeOfDay % 1) * 60);
    const hhmm = `${String(hr).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    const seasonLbl = (this.save.season || 'autumn').replace(/^\w/, c => c.toUpperCase());
    this.locHeader.innerHTML = `${street} <span>• ${hhmm} • ${seasonLbl}</span>`;
    this.streetEl.textContent = `${street}${this.events.pddCutActive ? ' | PDD CURTAILMENT' : ''}`;

    const starImgs = this.starsRow.querySelectorAll('img');
    starImgs.forEach((img, i) => {
      img.className = 'star-icon' + (i < this.wanted.stars ? ' lit' + (this.wanted.flashing ? ' flashing' : '') : '');
    });

    if (this.campaign.activeMission) {
      const st = this.campaign.activeMission.steps[this.campaign.stepIndex];
      const tTxt = this.campaign.timer > 0 ? ` • ${Math.ceil(this.campaign.timer)}s` : '';
      this.missionBanner.style.display = 'flex';
      this.missionBanner.textContent = `[${this.campaign.activeMission.act}] ${st.text}${tTxt}`;
    } else {
      this.missionBanner.style.display = 'none';
    }

    if (this.campaign.subtitle) {
      this.subtitleEl.style.display = 'block';
      this.subtitleEl.textContent = this.campaign.subtitle;
    } else {
      this.subtitleEl.style.display = 'none';
    }

    if (this.wanted.statusBanner !== 'none') {
      this.statusOverlay.style.display = 'flex';
      this.statusOverlay.innerHTML = `<div class="status-word" style="color:${this.wanted.statusBanner === 'busted' ? '#38bdf8' : '#ef4444'}">${this.wanted.statusBanner.toUpperCase()}</div>
        <div>${this.wanted.statusBanner === 'busted' ? 'Escorted to Central Jail Srinagar...' : 'Admitted to SMHS Hospital Srinagar...'}</div>`;
    } else {
      this.statusOverlay.style.display = 'none';
    }

    if (this.campaign.campaignPhase === 'credits') {
      this.creditsOverlay.style.display = 'flex';
      this.creditsOverlay.innerHTML = `
        <div style="font-family:Impact,sans-serif;font-size:48px;color:#f59e0b">ZINDABAD KASHMIR — CREDITS</div>
        <div>Directed &amp; Built for Srinagar, Kashmir</div>
        <div>Campaign Stats: ₹${this.save.cash.toLocaleString()} • Missions Completed: ${this.campaign.completed.size}/9 • Max Stars Survived: ${this.wanted.maxStarsSurvived}★</div>
        <div style="color:#fde68a">Aerial Flyover over Ghanta Ghar, Dal Lake &amp; Zabarwan Peaks... (${Math.ceil(this.campaign.creditsTimer)}s)</div>
      `;
    } else {
      this.creditsOverlay.style.display = 'none';
    }

    this.drawMinimap();
  }

  private drawMinimap() {
    const ctx = this.minimap.getContext('2d');
    if (!ctx) return;
    const W = this.minimap.width, H = this.minimap.height;
    ctx.fillStyle = '#0d1522'; ctx.fillRect(0, 0, W, H);
    const scale = 0.28;
    const toMini = (x: number, z: number): [number, number] => [W / 2 + (x - this.player.pos.x) * scale, H / 2 + (z - this.player.pos.z) * scale];

    ctx.fillStyle = '#124e66';
    for (const w of this.map.water) {
      ctx.beginPath();
      w.poly.forEach(([x, z], i) => { const [mx, my] = toMini(x, z); if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my); });
      ctx.closePath(); ctx.fill();
    }
    ctx.strokeStyle = '#64748b'; ctx.lineWidth = 2.4;
    for (const r of this.map.roads) {
      ctx.beginPath();
      r.pts.forEach(([x, z], i) => { const [mx, my] = toMini(x, z); if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my); });
      ctx.stroke();
    }
    if (this.campaign.waypoint) {
      const key = `${Math.round(this.player.pos.x / 25)},${Math.round(this.player.pos.z / 25)}->${Math.round(this.campaign.waypoint[0])},${Math.round(this.campaign.waypoint[1])}`;
      if (key !== this.lastRouteKey) {
        this.lastRouteKey = key;
        this.gpsRoute = this.pathfinder.findRoute(this.player.pos.x, this.player.pos.z, this.campaign.waypoint[0], this.campaign.waypoint[1]);
      }
      if (this.gpsRoute.length > 1) {
        ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2.8;
        ctx.beginPath();
        this.gpsRoute.forEach(([x, z], i) => { const [mx, my] = toMini(x, z); if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my); });
        ctx.stroke();
      }
    }
    // Property ownership markers
    for (const prop of this.properties.properties) {
      const [px, py] = toMini(prop.x, prop.z);
      ctx.fillStyle = prop.owned ? '#4d9c68' : '#e5a93c';
      ctx.fillRect(px - 3, py - 3, 6, 6);
    }
    // Active J&K Police Flashing Red/Blue Vision Cones, Boats & Chopper Sweeps
    const flashRed = Math.sin(performance.now() * 0.014) > 0;
    for (const u of this.wanted.units) {
      if (!u.active) continue;
      const [ux, uy] = toMini(u.pos.x, u.pos.z);
      ctx.save();
      ctx.translate(ux, uy);
      if (u.kind === 'chopper') {
        ctx.strokeStyle = flashRed ? 'rgba(239, 68, 68, 0.85)' : 'rgba(56, 189, 248, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#fde047';
        ctx.fillRect(-2.5, -2.5, 5, 5);
      } else {
        ctx.rotate(-u.yaw + Math.PI / 2);
        ctx.fillStyle = flashRed ? 'rgba(239, 68, 68, 0.34)' : 'rgba(59, 130, 246, 0.34)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, 22, -0.48, 0.48);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = flashRed ? '#ef4444' : '#38bdf8';
        ctx.beginPath(); ctx.arc(0, 0, 2.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-this.player.yaw + Math.PI);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4.5, 5); ctx.lineTo(-4.5, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
