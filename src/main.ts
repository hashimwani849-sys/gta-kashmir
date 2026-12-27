import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { BloomEffect, EffectComposer, EffectPass, RenderPass } from 'postprocessing';
import './style.css';
import type { GraphicsQuality, KashmirHeightmap, KashmirMapData, SaveState } from './types/game';
import { AudioEngine } from './audio/AudioEngine';
import { WorldBuilder } from './world/WorldBuilder';
import { RoadPathfinder } from './world/Pathfinder';
import { KashmiriHumanFactory } from './characters/KashmiriHumanFactory';
import { VehicleManager } from './vehicles/VehicleManager';
import { PlayerController } from './player/PlayerController';
import { TrafficAndPeds } from './ai/TrafficAndPeds';
import { WantedSystem } from './police/WantedSystem';
import { CampaignManager } from './missions/CampaignManager';
import { KashmirMemesEngine } from './kashmir/KashmiriMemes';
import { KashmirWorldEvents } from './kashmir/KashmirWorldEvents';
import { HudAndMenus } from './ui/HudAndMenus';
import { CinematicCamera } from './ui/CinematicCamera';
import { OpeningSequence } from './ui/OpeningSequence';
import { ParticleEffects } from './vfx/ParticleEffects';
import { PickupsAndProperties } from './world/PickupsAndProperties';
import { SrinagarLandmarks } from './world/SrinagarLandmarks';

const SAVE_KEY = 'gta_kashmir_complete_save_v1';

function loadSave(): SaveState {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) return JSON.parse(raw) as SaveState;
  } catch { /* ignore */ }
  const isMobile = window.innerWidth < 900 || navigator.maxTouchPoints > 0;
  return {
    cash: 5000, protagonist: 'ayaan', missionIndex: 0, completedMissions: [],
    endingChosen: null, grapplerUnlocked: false, propertiesOwned: [], stuntsLanded: 0,
    maxStarsSurvived: 0, totalPlaySec: 0, quality: isMobile ? 'mobile' : 'medium',
    weather: 'clear', season: 'autumn', timeOfDay: 15.2, touchControls: isMobile, englishSlangMeanings: true,
    customPlate: 'JK-01 T 4921', sumoColor: 0xf8fafc, sumoNeon: false, stocks: { CHINAR: 0, JHELUM_TECH: 0 },
  };
}

async function boot() {
  const hudRoot = document.getElementById('hud-root')!;
  let pendingPlayMode: 'new' | 'continue' | 'freeroam' | null = null;
  let hudRef: HudAndMenus | null = null;

  const opening = new OpeningSequence(
    document.body,
    (mode) => { pendingPlayMode = mode; },
    () => { if (hudRef) hudRef.setPaused(true); }
  );
  opening.setProgress(8, 'Initializing Physics & Srinagar Map...');

  try { await RAPIER.init(); } catch { /* fallback */ }
  const [mapRes, hmRes] = await Promise.all([
    fetch('./data/kashmir_map.json'),
    fetch('./data/kashmir_heightmap.json'),
  ]);
  const mapData = (await mapRes.json()) as KashmirMapData;
  const hmData = (await hmRes.json()) as KashmirHeightmap;
  const save = loadSave();
  opening.setProgress(28, 'Streaming Dal Lake & Ghanta Ghar...');

  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); });

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: save.quality !== 'mobile' && save.quality !== 'low', powerPreference: 'high-performance' });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(64, window.innerWidth / window.innerHeight, 0.3, 4200);
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new EffectPass(camera, new BloomEffect({ luminanceThreshold: 0.96, mipmapBlur: true, intensity: 0.24 }));
  composer.addPass(bloomPass);

  const audio = new AudioEngine();
  const world = new WorldBuilder(scene, renderer, mapData, hmData);
  await world.buildAll();
  world.setTimeAndWeather(save.timeOfDay, save.weather);
  world.setSeason(save.season || 'autumn');
  const landmarks = new SrinagarLandmarks(scene, world);
  opening.setProgress(54, 'Sculpting Kashmiri Faces & Pherans...');

  const humans = new KashmiriHumanFactory();
  await humans.loadModels();
  opening.setProgress(76, 'Tuning Ambassador, Sumo & Snowmobile...');

  const pathfinder = new RoadPathfinder(mapData);
  const vfx = new ParticleEffects(scene);
  const vehicles = new VehicleManager(scene, world, audio);
  vehicles.vfx = vfx;
  await vehicles.initFleet();
  opening.setProgress(92, 'Populating Lal Chowk & Dal Gate...');

  const memes = new KashmirMemesEngine();
  const events = new KashmirWorldEvents(scene, world, humans, memes);
  const properties = new PickupsAndProperties(scene, world, save.propertiesOwned);
  const traffic = new TrafficAndPeds(scene, mapData, world, humans);
  const wanted = new WantedSystem(scene, world);
  const campaign = new CampaignManager(scene, save.completedMissions, save.missionIndex);

  const persist = () => {
    save.completedMissions = Array.from(campaign.completed);
    save.missionIndex = campaign.missionIndex;
    save.maxStarsSurvived = Math.max(save.maxStarsSurvived, wanted.maxStarsSurvived);
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  };

  const player = new PlayerController(
    scene, world, vehicles, audio, humans,
    (origin, dir, spec) => {
      traffic.triggerPanic(origin.x, origin.z, 55, save.englishSlangMeanings, m => hud.showSlangToast(m));
      if (traffic.hitCheck(origin, dir, spec.range, spec.damage)) wanted.addCrime(1);
    },
    (impact) => {
      traffic.triggerPanic(impact.x, impact.z, 75, save.englishSlangMeanings, m => hud.showSlangToast(m));
      vfx.spawnExplosion(impact.x, impact.y, impact.z);
      player.trauma = Math.min(0.75, player.trauma + 0.55);
      wanted.addCrime(2);
    }
  );
  player.grapplerUnlocked = save.grapplerUnlocked;
  let hitstopTimer = 0;
  player.onMuzzleFlash = (p) => vfx.spawnMuzzleFlash(p.x, p.y, p.z);
  player.onHitstop = (s) => { hitstopTimer = Math.max(hitstopTimer, s); };
  player.onSkySwitchStep = () => opening.playDropStepAudio();
  vehicles.onHitstop = (s) => { hitstopTimer = Math.max(hitstopTimer, s); };
  vehicles.onImpactShake = (amt) => { player.trauma = Math.min(0.65, player.trauma + amt); };
  vehicles.onStuntBonus = (amt) => {
    save.cash += amt;
    save.stuntsLanded++;
    persist();
    traffic.recordStuntNear(player.pos.x, player.pos.z);
    hud.showSlangToast(`UNIQUE STUNT BONUS +₹${amt.toLocaleString()}`);
  };

  const gl = renderer.getContext();
  const isSwiftShader = /SwiftShader|llvmpipe/i.test(String(gl?.getParameter(gl.RENDERER) || ''));
  const applyQuality = (q: GraphicsQuality) => {
    save.quality = q;
    const dpr = isSwiftShader ? 1 : q === 'ultra' ? 2 : q === 'high' ? 1.5 : q === 'medium' ? 1.15 : 1;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, dpr));
    renderer.shadowMap.enabled = !isSwiftShader && q !== 'mobile' && q !== 'low';
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    bloomPass.enabled = !isSwiftShader && (q === 'high' || q === 'ultra');
  };
  applyQuality(save.quality);

  const executeCheat = (code: string): string => {
    if (code === 'AMBASSADOR') { vehicles.spawnVehicle('ambassador', 'Black Ambassador', player.pos.x + 4, player.pos.z + 4, 0, 0x111827); return 'CHEAT: Black Hindustan Ambassador Spawned!'; }
    if (code === 'SPLENDOR') { vehicles.spawnVehicle('splendor', 'Hero Splendor Kashmir', player.pos.x + 3, player.pos.z + 3, 0, 0x1f2937); return 'CHEAT: Hero Splendor Spawned!'; }
    if (code === 'EAUTO') { vehicles.spawnVehicle('eauto', 'Srinagar E-Auto', player.pos.x + 4, player.pos.z + 4, 0, 0x15803d); return 'CHEAT: Srinagar E-Auto Spawned!'; }
    if (code === 'SMARTBUS') { vehicles.spawnVehicle('smartbus', 'Srinagar Smart Bus', player.pos.x + 6, player.pos.z + 6, 0, 0x0f766e); return 'CHEAT: Srinagar Smart City Bus Spawned!'; }
    if (code === 'TONGA') { vehicles.spawnVehicle('tonga', 'Kashmiri Tonga Cart', player.pos.x + 5, player.pos.z + 5, 0, 0x991b1b); return 'CHEAT: Kashmiri Heritage Tonga Spawned!'; }
    if (code === 'SNOWMOBILE') { vehicles.spawnVehicle('snowmobile', 'Camo Snowmobile', player.pos.x + 4, player.pos.z + 4, 0, 0x3f4a3c); return 'CHEAT: Gulmarg Snowmobile Spawned!'; }
    if (code === 'AUTO') { vehicles.spawnVehicle('auto', 'Kashmir Auto-Rickshaw', player.pos.x + 4, player.pos.z + 4, 0, 0xfacc15); return 'CHEAT: Yellow/Black Auto-Rickshaw Spawned!'; }
    if (code === 'SUMO') { const v = vehicles.spawnVehicle('sumo', 'Custom Tata Sumo', player.pos.x + 4, player.pos.z + 4, 0, 0xfacc15); v.passengers = 12; return 'CHEAT: Overloaded Tata Sumo Spawned!'; }
    if (code === 'CHOPPER') { vehicles.spawnVehicle('chopper', 'Zabarwan Chopper', player.pos.x + 6, player.pos.z + 6, 0, 0x1d4ed8); return 'CHEAT: Helicopter Spawned!'; }
    if (code === 'SUPERCAR') { vehicles.spawnVehicle('supercar', 'Ferrari GT', player.pos.x + 5, player.pos.z + 5, 0, 0xdc2626); return 'CHEAT: Supercar Spawned!'; }
    if (code === 'BLACKOUT') { events.triggerPddBlackout(() => {}); return 'CHEAT: PDD Power Grid Toggled!'; }
    if (code === 'SNOW') { world.setTimeAndWeather(15, 'snow'); save.weather = 'snow'; return 'CHEAT: Chillai Kalan Snow Activated!'; }
    if (code === 'NOONCHAI') { player.hp = 100; player.armor = 100; return 'CHEAT: Samovar Noon Chai Restored HP + Armor!'; }
    if (code === 'PHERAN') { player.armor = 100; return 'CHEAT: Pashmina Pheran Armor Equipped!'; }
    if (code === 'GODMODE') { player.godMode = !player.godMode; return `CHEAT: God Mode ${player.godMode ? 'ON' : 'OFF'}`; }
    if (code === 'CASH') { save.cash += 100000; persist(); return 'CHEAT: +₹100,000 Added!'; }
    if (code === 'CLEARSTARS') { wanted.clearWanted(); return 'CHEAT: Wanted Level Cleared!'; }
    if (code === 'GRAPPLER') { player.grapplerUnlocked = true; save.grapplerUnlocked = true; return 'CHEAT: Grappler Hook Unlocked!'; }
    return `Unknown Cheat: ${code}`;
  };

  const buyNearestProp = () => {
    const msg = properties.tryBuyNearest(player, save.cash, (cost, propId) => {
      save.cash -= cost;
      if (!save.propertiesOwned.includes(propId)) save.propertiesOwned.push(propId);
      persist();
    });
    if (msg) hud.showSlangToast(msg);
  };

  const hud = new HudAndMenus(
    hudRoot, mapData, pathfinder, world, audio, save, campaign, wanted, memes, events, player, properties, persist,
    () => {}, applyQuality, executeCheat, buyNearestProp
  );
  hudRef = hud;
  const cinematic = new CinematicCamera();
  campaign.onCutsceneStart = (shot) => {
    const ground = world.sampleTerrainHeight(player.pos.x, player.pos.z);
    hud.setLetterbox(true);
    cinematic.start({
      focus: new THREE.Vector3(player.pos.x, ground + 1.4, player.pos.z),
      startPos: new THREE.Vector3(player.pos.x - 10, ground + 4.8, player.pos.z + 12),
      endPos: new THREE.Vector3(player.pos.x + 8, ground + 3.2, player.pos.z + 9),
      duration: shot.duration,
      subtitle: shot.subtitle,
    }, () => hud.setLetterbox(false));
  };
  player.onEnterVehicle = () => hud.showRadioToast(audio.cycleRadio(false));
  opening.setProgress(100, 'Loading Story Mode...');

  // 3-Step Satellite Sky-Drop state
  let skyDropActive = false;
  let skyDropTimer = 0;
  let skyDropStepSound = 0;

  const beginGameplay = (mode: 'new' | 'continue' | 'freeroam', skipDrop = false) => {
    audio.unlock();
    hud.isTitleOpen = false;
    campaign.campaignPhase = 'playing';
    if (mode === 'new') {
      save.missionIndex = 0; campaign.missionIndex = 0; campaign.completed.clear();
      campaign.startMissionById('m0_prologue', player, wanted, events);
    } else if (mode === 'continue') {
      campaign.startNextCampaignMission(player, wanted, events);
    }
    if (!skipDrop) {
      skyDropActive = true;
      skyDropTimer = 0;
      skyDropStepSound = 0;
      opening.playDropStepAudio();
    }
  };

  window.addEventListener('keydown', (e) => {
    if (hud.isTitleOpen) return;
    if (cinematic.active && (e.code === 'Space' || e.code === 'Enter')) { cinematic.skip(); return; }
    if (e.code === 'Escape' || e.code === 'KeyM') { hud.setPaused(!hud.isPaused); return; }
    if (e.code === 'KeyP') { hud.togglePhone(); return; }
    if (e.code === 'Tab') { e.preventDefault(); hud.toggleWeaponWheel(); return; }
    if (hud.isPaused || hud.isPhoneOpen || hud.isWheelOpen) return;
    player.keys.add(e.code);
    if (e.code === 'KeyF' || e.code === 'KeyE') player.toggleVehicle();
    if (e.code === 'KeyB') buyNearestProp();
    if (e.code === 'KeyR') player.reload();
    if (e.code === 'KeyV') player.camMode = ((player.camMode + 1) % 3) as 0 | 1 | 2;
    if (e.code === 'KeyQ') player.toggleSpecial();
    if (e.code === 'AltLeft' || e.code === 'KeyC') { e.preventDefault(); player.switchProtagonist(); }
    if (e.code === 'KeyH') {
      if (player.activeVehicle?.kind === 'police') player.activeVehicle.sirenOn = !player.activeVehicle.sirenOn;
      else hud.showSlangToast(`♪ ${audio.cycleRadio()}`);
    }
    const wMap: Record<string, typeof player.weapon> = {
      Digit1: 'fists', Digit2: 'pistol', Digit3: 'smg', Digit4: 'rifle',
      Digit5: 'shotgun', Digit6: 'sniper', Digit7: 'sticky', Digit8: 'grappler',
    };
    if (wMap[e.code]) player.weapon = wMap[e.code];
  });
  window.addEventListener('keyup', (e) => player.keys.delete(e.code));

  canvas.addEventListener('mousedown', (e) => {
    if (hud.isTitleOpen || hud.isPaused || hud.isPhoneOpen || hud.isWheelOpen) return;
    audio.unlock();
    if (e.button === 0) {
      player.mouseDown = true;
      if (document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
    } else if (e.button === 2) player.aiming = true;
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) player.mouseDown = false;
    if (e.button === 2) player.aiming = false;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas && !hud.isPaused && !hud.isTitleOpen) {
      player.camYaw -= e.movementX * 0.0024;
      player.camPitch = Math.max(-0.45, Math.min(0.85, player.camPitch + e.movementY * 0.002));
    }
  });
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
  });

  let qaRenderPaused = false;
  (window as unknown as Record<string, unknown>).__GTA_QA__ = {
    setRenderPaused(paused: boolean) { qaRenderPaused = paused; },
    jumpToOpeningSlide(idx: number) { opening.jumpToSlidesForQA(idx); },
    dropIntoLalChowk() {
      cinematic.skip();
      hud.setLetterbox(false);
      opening.triggerPlay('new', true);
      pendingPlayMode = null;
      beginGameplay('new', true);
      cinematic.skip();
      hud.setLetterbox(false);
      skyDropActive = false;
      player.switchProtagonist('ayaan');
      player.switchBlend = 0;
      player.activeVehicle = null;
      if (player.activeRig) player.activeRig.group.visible = true;
      const gh = mapData.pois.find(p => p.id === 'ghanta_ghar') || { x: 0, z: 260 };
      player.pos.set(gh.x + 10, 0.2, gh.z + 22);
      player.yaw = Math.PI + 0.28;
      player.camYaw = 0.28;
      player.camPitch = 0.14;
      const amb = vehicles.vehicles.find(v => v.kind === 'ambassador');
      if (amb) amb.pos.set(gh.x - 10, 0.2, gh.z + 14);
      const sumo = vehicles.vehicles.find(v => v.kind === 'sumo');
      if (sumo) sumo.pos.set(gh.x + 18, 0.2, gh.z + 12);
      player.update(0.016, performance.now() / 1000, camera, false);
    },
    openWeaponWheel() { hud.toggleWeaponWheel(true); },
    closeWeaponWheel() { hud.toggleWeaponWheel(false); },
    triggerWantedChase() {
      wanted.addCrime(4);
      wanted.update(0.016, performance.now() / 1000, player, true, m => hud.showSlangToast(m), () => {}, () => {});
    },
    testCharacterSwitch() {
      qaRenderPaused = true;
      player.switchProtagonist('ayaan');
      player.switchProtagonist('zaid');
      for (let i = 0; i < 4; i++) player.update(0.15, performance.now() / 1000, camera, false);
      renderer.render(scene, camera);
    },
    spawnAmbassadorAndSumo() {
      skyDropActive = false;
      const gh = mapData.pois.find(p => p.id === 'ghanta_ghar') || { x: 0, z: 260 };
      const amb = vehicles.vehicles.find(v => v.kind === 'ambassador');
      if (amb) {
        amb.pos.set(gh.x + 14, 0.2, gh.z + 16); amb.yaw = 0.65;
        player.activeVehicle = amb;
        if (player.activeRig) player.activeRig.group.visible = false;
        player.camYaw = amb.yaw + Math.PI;
        player.update(0.016, performance.now() / 1000, camera, false);
      }
    },
    spawnSmartBusAndSplendor() {
      skyDropActive = false;
      const gh = mapData.pois.find(p => p.id === 'ghanta_ghar') || { x: 0, z: 260 };
      const spl = vehicles.vehicles.find(v => v.kind === 'splendor');
      const bus = vehicles.vehicles.find(v => v.kind === 'smartbus');
      if (bus) { bus.pos.set(gh.x + 12, 0.2, gh.z + 10); bus.yaw = 0.8; }
      if (spl) {
        spl.pos.set(gh.x + 5, 0.2, gh.z + 14); spl.yaw = 0.45;
        player.activeVehicle = spl;
        if (player.activeRig) player.activeRig.group.visible = false;
        player.camYaw = spl.yaw + Math.PI;
        player.update(0.016, performance.now() / 1000, camera, false);
      }
    },
    spawnSnowmobileRidge() {
      skyDropActive = false;
      const sm = vehicles.vehicles.find(v => v.kind === 'snowmobile');
      if (sm) {
        sm.pos.set(1680, world.sampleTerrainHeight(1680, -1620), -1620);
        sm.yaw = 0.4;
        player.switchProtagonist('zaid');
        player.switchBlend = 0;
        player.activeVehicle = sm;
        if (player.activeRig) player.activeRig.group.visible = false;
        player.camYaw = sm.yaw + Math.PI;
        player.update(0.016, performance.now() / 1000, camera, true);
      }
    },
    viewDalLake() {
      skyDropActive = false;
      const boat = vehicles.vehicles.find(v => v.kind === 'shikara');
      if (boat) {
        boat.pos.set(1480, 0.08, -720); boat.yaw = 0.7;
        player.activeVehicle = boat;
        if (player.activeRig) player.activeRig.group.visible = false;
        player.camYaw = boat.yaw + Math.PI;
        player.update(0.016, performance.now() / 1000, camera, false);
      }
    },
    openPhone() { hud.togglePhone(); },
    triggerFinaleCredits() {
      qaRenderPaused = false;
      campaign.triggerEnding('zindabad_kashmir', player, wanted, audio, memes, (rew, end) => {
        save.cash += rew; save.endingChosen = end; save.grapplerUnlocked = true; persist();
      });
    },
  };

  let prev = performance.now();
  let fps = 60;

  function tick(now: number) {
    requestAnimationFrame(tick);
    if (qaRenderPaused) return;
    const rawDt = Math.min(0.05, (now - prev) / 1000);
    prev = now;
    if (rawDt > 0) fps = fps * 0.9 + (1 / rawDt) * 0.1;
    if (hitstopTimer > 0) hitstopTimer = Math.max(0, hitstopTimer - rawDt);
    const timeScale = hitstopTimer > 0 ? 0.02 : hud.isWheelOpen ? 0.25 : player.specialActive ? 0.45 : 1.0;
    const dt = rawDt * timeScale;
    const elapsed = now / 1000;
    const winterMode = save.weather === 'snow';

    if (pendingPlayMode) {
      const mode = pendingPlayMode;
      pendingPlayMode = null;
      beginGameplay(mode, false);
    }

    if (hud.isTitleOpen) {
      if (opening.isFinished) {
        const a = elapsed * 0.14;
        camera.position.set(Math.cos(a) * 110, 48, 260 + Math.sin(a) * 110);
        camera.lookAt(0, 12, 260);
        world.update(dt, elapsed, new THREE.Vector3(0, 0, 260));
      }
    } else if (skyDropActive) {
      // Exact GTA V 3-step downward satellite sky-drop over Srinagar
      skyDropTimer += rawDt;
      const alt = skyDropTimer < 0.45 ? 360
        : skyDropTimer < 0.85 ? 145
        : skyDropTimer < 1.25 ? 58
        : Math.max(2.6, 58 - (skyDropTimer - 1.25) * 90);
      if (skyDropTimer > 0.45 && skyDropStepSound < 1) { skyDropStepSound = 1; opening.playDropStepAudio(); }
      if (skyDropTimer > 0.85 && skyDropStepSound < 2) { skyDropStepSound = 2; opening.playDropStepAudio(); }
      camera.position.set(player.pos.x, alt, player.pos.z + Math.max(5.5, alt * 0.12));
      camera.lookAt(player.pos.x, player.pos.y + 1.5, player.pos.z);
      if (skyDropTimer >= 1.95) skyDropActive = false;
    } else if (cinematic.active) {
      cinematic.update(rawDt, camera);
      world.update(dt, elapsed, player.pos);
      hud.update(dt);
    } else if (campaign.campaignPhase === 'credits') {
      const a = elapsed * 0.18;
      camera.position.set(450 + Math.cos(a) * 650, 95, -150 + Math.sin(a) * 650);
      camera.lookAt(200, 12, 100);
      world.update(dt, elapsed, camera.position);
      campaign.update(dt, elapsed, player, wanted, audio, events, memes, () => {}, () => {});
      hud.update(dt);
    } else if (!hud.isPaused && campaign.campaignPhase !== 'ending_choice') {
      save.totalPlaySec += rawDt;
      // Soft arcade auto-aim lock-on to nearest target within 38m front cone
      let lockPos: THREE.Vector3 | null = null;
      if (!player.activeVehicle && player.weapon !== 'fists') {
        let bestD = 38 * 38;
        const camDir = new THREE.Vector3();
        camera.getWorldDirection(camDir);
        for (const p of traffic.peds) {
          if (p.hp <= 0) continue;
          const dx = p.x - player.pos.x, dz = p.z - player.pos.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD && (dx * camDir.x + dz * camDir.z) > 0) {
            bestD = d2;
            lockPos = new THREE.Vector3(p.x, player.pos.y + 1.25, p.z);
          }
        }
      }
      player.lockTarget = lockPos;
      if (lockPos) {
        const proj = lockPos.clone().project(camera);
        if (proj.z < 1) {
          hud.setLockReticle((proj.x * 0.5 + 0.5) * window.innerWidth, (-proj.y * 0.5 + 0.5) * window.innerHeight);
        } else hud.setLockReticle(null, null);
      } else hud.setLockReticle(null, null);

      player.update(dt, elapsed, camera, winterMode);
      vfx.update(dt);
      const nearProp = properties.update(dt, elapsed, player, audio, (amt, msg) => {
        if (amt > 0) { save.cash += amt; persist(); }
        if (msg) hud.showSlangToast(msg);
      });
      hud.setActionPrompt(
        nearProp
          ? nearProp.owned
            ? `[B] ${nearProp.name} (Owned)`
            : `[B] Buy ${nearProp.name} — ₹${nearProp.cost.toLocaleString()}`
          : null
      );
      vehicles.updateIdleVehicles(elapsed, player.activeVehicle?.id ?? null, player.pos);
      traffic.update(dt, elapsed, player.pos, winterMode, save.weather === 'rain', player.activeVehicle?.speed ?? 0, m => hud.showSlangToast(m));
      world.update(dt, elapsed, player.pos);
      landmarks.update(elapsed, save.season || 'autumn');
      events.update(
        dt, elapsed, player.pos, player.activeVehicle !== null, winterMode, save.englishSlangMeanings,
        (hp, st) => { player.hp = Math.min(100, player.hp + hp); player.stamina = Math.min(100, player.stamina + st); },
        m => hud.showSlangToast(m),
        m => hud.showSlangToast(`Relative: ${m}`)
      );
      wanted.update(
        dt, elapsed, player, save.englishSlangMeanings,
        m => hud.showSlangToast(m),
        () => { player.hp = 100; player.activeVehicle = null; if (player.activeRig) player.activeRig.group.visible = true; player.pos.set(-880, 0, -165); save.cash = Math.max(0, save.cash - 500); persist(); },
        () => { player.hp = 100; player.activeVehicle = null; if (player.activeRig) player.activeRig.group.visible = true; player.pos.set(-1150, 0, -660); save.cash = Math.max(0, save.cash - 1000); persist(); }
      );
      campaign.update(
        dt, elapsed, player, wanted, audio, events, memes,
        (amt) => { save.cash += amt; persist(); },
        () => hud.showEndingChoice((end) => {
          campaign.triggerEnding(end, player, wanted, audio, memes, (rew, e) => {
            save.cash += rew; save.endingChosen = e; save.grapplerUnlocked = true; persist();
          });
        })
      );
      hud.update(dt);
    }

    if (!hud.isTitleOpen || opening.isFinished) {
      if (!isSwiftShader && (save.quality === 'high' || save.quality === 'ultra')) composer.render();
      else renderer.render(scene, camera);
    }

    const hasNaN = Number.isNaN(player.pos.x) || Number.isNaN(player.pos.y) || Number.isNaN(player.pos.z);
    (window as unknown as Record<string, unknown>).__GTA_DEBUG__ = {
      fps: Math.round(fps),
      drawCalls: renderer.info.render.calls,
      playerPos: [Number(player.pos.x.toFixed(1)), Number(player.pos.y.toFixed(1)), Number(player.pos.z.toFixed(1))],
      protagonist: player.protagonistId,
      wantedStars: wanted.stars,
      campaignPhase: campaign.campaignPhase,
      missionId: campaign.activeMission?.id ?? null,
      pedsAnimated: traffic.peds.length,
      vehiclesCount: vehicles.vehicles.length,
      hasNaN,
    };
  }

  requestAnimationFrame(tick);
}

boot().catch(err => console.error('Boot error:', err));
