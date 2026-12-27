import * as THREE from 'three';
import type { EndingId, ProtagonistId } from '../types/game';
import type { PlayerController } from '../player/PlayerController';
import type { WantedSystem } from '../police/WantedSystem';
import type { AudioEngine } from '../audio/AudioEngine';
import type { KashmirMemesEngine } from '../kashmir/KashmiriMemes';
import type { KashmirWorldEvents } from '../kashmir/KashmirWorldEvents';

export interface MissionStep {
  text: string;
  subtitle: string;
  x: number;
  z: number;
  requireVehicle?: boolean;
  requireSumoOverload?: number;
  switchTo?: ProtagonistId;
  wanted?: number;
  timerSec?: number;
  triggerBlackout?: boolean;
}

export interface CampaignMission {
  id: string;
  act: string;
  title: string;
  reward: number;
  steps: MissionStep[];
}

export const CAMPAIGN_MISSIONS: CampaignMission[] = [
  {
    id: 'm0_prologue',
    act: 'PROLOGUE',
    title: 'Chillai Kalan Morning',
    reward: 8000,
    steps: [
      { text: 'Grab hot Lavasa & Noon Chai at the Kandur Bakery', subtitle: 'Ayaan: Chillai Kalan snow is heavy! Let us grab Lavasa at the Kandur before heading to the stand.', x: 24, z: 242 },
      { text: 'Take Uncle\'s Tata Sumo to Jehangir Chowk', subtitle: 'Farooq Mir\'s goons smashed the cab stand! Get in a Tata Sumo and reach Jehangir Chowk.', x: -460, z: 295, requireVehicle: true, wanted: 1 },
      { text: 'Escape Farooq\'s goons to Dal Gate Safehouse', subtitle: 'Ayaan: Zaid & Tariq are waiting at Dal Gate — shake the heat!', x: 915, z: -120, requireVehicle: true },
    ],
  },
  {
    id: 'm1_lal_chowk',
    act: 'ACT 1',
    title: 'Welcome to Lal Chowk',
    reward: 15000,
    steps: [
      { text: 'Visit Kashmir Customs Garage near Residency Road', subtitle: 'Tariq: Tune up that Sumo at Kashmir Customs before we hit the streets.', x: 310, z: 225, requireVehicle: true },
      { text: 'Meet crew at Ghanta Ghar (Lal Chowk)', subtitle: 'Ayaan: Everybody watches Ghanta Ghar — show them we run this city now.', x: 0, z: 260, requireVehicle: true },
    ],
  },
  {
    id: 'm2_sumo_overload',
    act: 'ACT 1',
    title: 'Agaa Baih, Jagah Chhi! (Sumo Overload)',
    reward: 25000,
    steps: [
      { text: 'Board a Tata Sumo & load 12 passengers at Lal Chowk', subtitle: 'Driver: "Agaa baih, jagah chhi!" Pack all 12 passengers onto the rear suspension!', x: 14, z: 248, requireVehicle: true, requireSumoOverload: 12 },
      { text: 'Navigate the Jehangir Chowk jam to Rajbagh', subtitle: 'Rear bumper is sparking! Deliver all 12 passengers across Zero Bridge to Rajbagh.', x: -220, z: 745, requireVehicle: true, timerSec: 75 },
    ],
  },
  {
    id: 'm3_harissa_race',
    act: 'ACT 1',
    title: '6 AM Harissa & Midnight Boulevard',
    reward: 35000,
    steps: [
      { text: 'Line up on Boulevard Road beside Dal Lake', subtitle: 'Ayaan: Beat the Syndicate racer along Boulevard before the 6 AM Harissa shop sells out!', x: 1020, z: -420, requireVehicle: true },
      { text: 'Full throttle past the Houseboats to northern Boulevard', subtitle: 'Walah, gaddi chha zabardast! Push the clearcoat to the limit!', x: 1320, z: -880, requireVehicle: true, timerSec: 55 },
    ],
  },
  {
    id: 'm4_shikara_relative',
    act: 'ACT 2',
    title: 'Shikara Smuggle & Relative Ambush',
    reward: 45000,
    steps: [
      { text: 'Dodge Nosy Relatives in Lal Chowk & reach Dal Ghat', subtitle: 'Uncle: "Beta, Board result kya aaw?" — Sprint away and grab a Dal Lake Motor-Shikara!', x: 1025, z: -165 },
      { text: 'Intercept Syndicate cargo boat at Floating Market', subtitle: 'Zaid: Police boats are sweeping Dal Lake! Grab the crate and vanish!', x: 1480, z: -720, requireVehicle: true, wanted: 2 },
    ],
  },
  {
    id: 'm5_turf_war',
    act: 'ACT 2',
    title: 'Turf War: Zero Bridge & Rajbagh',
    reward: 65000,
    steps: [
      { text: 'Switch to Zaid & hold overwatch on Zero Bridge', subtitle: 'Zaid: Moving into overwatch above the Jhelum River — weapons hot!', x: -255, z: 620, switchTo: 'zaid' },
      { text: 'Switch to Tariq & storm the Rajbagh riverfront warehouse', subtitle: 'Tariq: Time for Fury Rampage! Clear the Syndicate depot!', x: -230, z: 740, switchTo: 'tariq', wanted: 3 },
      { text: 'Switch to Ayaan & extract the crew to TRC Safehouse', subtitle: 'Ayaan: Everybody in — cutting across Residency Road!', x: 460, z: 245, switchTo: 'ayaan', requireVehicle: true },
    ],
  },
  {
    id: 'm6_heist_prep',
    act: 'ACT 2',
    title: 'Heist Prep — The PDD Insider',
    reward: 80000,
    steps: [
      { text: 'Hack the city substation near SMHS Hospital', subtitle: 'Zaid: Tap into the PDD transformer so we can black out Srinagar on command.', x: -880, z: -180, triggerBlackout: true },
      { text: 'Steal the Armored Cash Van near Zero Bridge', subtitle: 'Tariq: Grab the Armored Van and stash it at our Dal Gate Planning Board!', x: 915, z: -120, requireVehicle: true },
    ],
  },
  {
    id: 'm7_vault_heist',
    act: 'ACT 3',
    title: 'The Grand Lal Chowk Vault Heist',
    reward: 250000,
    steps: [
      { text: 'Breach the Lal Chowk Syndicate Vault (Stealth Blackout / Loud)', subtitle: 'PDD Blackout engaged! Grab the syndicate gold reserves inside Lal Chowk!', x: 0, z: 260, triggerBlackout: true, wanted: 4 },
      { text: 'Survive 4★ SWAT & Police Chopper to Dal Lake Escape', subtitle: 'SWAT Tactical Vans on Residency Road! Reach the Dal Lake extraction dock!', x: 1025, z: -165, requireVehicle: true },
    ],
  },
  {
    id: 'm8_finale',
    act: 'ACT 3 FINALE',
    title: 'Zindabad Kashmir — Final Showdown',
    reward: 10000000,
    steps: [
      { text: 'Stage 1: Ambush Farooq Mir\'s convoy at Zero Bridge', subtitle: 'All three protagonists unite! Cut off Farooq Mir across Zero Bridge!', x: -255, z: 620, requireVehicle: true, wanted: 4 },
      { text: 'Stage 2: High-speed Dal Lake speedboat shootout', subtitle: 'Farooq fled onto Dal Lake! Chase his yacht past the houseboats!', x: 1480, z: -720, requireVehicle: true },
      { text: 'Stage 3: Helicopter assault over Zabarwan Foothills', subtitle: 'Take off from Zabarwan Helipad and bring down Farooq\'s chopper to liberate Srinagar!', x: 850, z: 260 },
    ],
  },
];

export class CampaignManager {
  public missionIndex = 0;
  public activeMission: CampaignMission | null = null;
  public stepIndex = 0;
  public timer = 0;
  public subtitle = '';
  public completed = new Set<string>();
  public waypoint: [number, number] | null = null;
  public campaignPhase: 'title' | 'cutscene' | 'playing' | 'ending_choice' | 'credits' | 'freeroam' = 'title';
  public creditsTimer = 0;
  public onCutsceneStart?: (shot: { subtitle: string; x: number; z: number; duration: number }) => void;
  private marker: THREE.Group;

  constructor(private scene: THREE.Scene, completedIds: string[], missionIndex: number) {
    completedIds.forEach(id => this.completed.add(id));
    this.missionIndex = missionIndex;
    this.marker = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.9, 1.9, 5.2, 18, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    beam.position.y = 2.6;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.55, 24),
      new THREE.MeshBasicMaterial({ color: 0xff4fd8, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.25;
    this.marker.add(beam, ring);
    this.marker.visible = false;
    this.scene.add(this.marker);
  }

  public startMissionById(id: string, player: PlayerController, wanted: WantedSystem, events: KashmirWorldEvents) {
    const idx = CAMPAIGN_MISSIONS.findIndex(m => m.id === id);
    if (idx < 0) return;
    this.missionIndex = idx;
    this.activeMission = CAMPAIGN_MISSIONS[idx];
    this.stepIndex = 0;
    this.applyStep(player, wanted, events);
  }

  public startNextCampaignMission(player: PlayerController, wanted: WantedSystem, events: KashmirWorldEvents) {
    const next = CAMPAIGN_MISSIONS[Math.min(this.missionIndex, CAMPAIGN_MISSIONS.length - 1)];
    this.startMissionById(next.id, player, wanted, events);
  }

  public retryCheckpoint(player: PlayerController, wanted: WantedSystem, events: KashmirWorldEvents) {
    if (this.activeMission) this.applyStep(player, wanted, events);
  }

  private applyStep(player: PlayerController, wanted: WantedSystem, events: KashmirWorldEvents) {
    if (!this.activeMission) return;
    const st = this.activeMission.steps[this.stepIndex];
    this.subtitle = st.subtitle;
    this.timer = st.timerSec || 0;
    this.waypoint = [st.x, st.z];
    this.marker.position.set(st.x, 0.05, st.z);
    this.marker.visible = true;
    if (st.switchTo) player.switchProtagonist(st.switchTo);
    if (st.wanted) wanted.addCrime(st.wanted);
    if (st.triggerBlackout && !events.pddCutActive) events.triggerPddBlackout(() => {});
    if (st.requireSumoOverload && player.activeVehicle?.kind === 'sumo') {
      player.activeVehicle.passengers = st.requireSumoOverload;
    }
    if (this.stepIndex === 0 && this.onCutsceneStart) {
      this.onCutsceneStart({ subtitle: st.subtitle, x: st.x, z: st.z, duration: 2.6 });
    }
  }

  public triggerEnding(
    ending: EndingId,
    player: PlayerController,
    wanted: WantedSystem,
    audio: AudioEngine,
    memes: KashmirMemesEngine,
    onFinish: (reward: number, ending: EndingId) => void
  ) {
    wanted.clearWanted();
    this.activeMission = null;
    this.waypoint = null;
    this.marker.visible = false;
    player.grapplerUnlocked = true;
    audio.playChime();
    const titles: Record<EndingId, string> = {
      cold_snow: 'ENDING A — COLD SNOW: Ayaan vanished into Gulmarg with the gold.',
      the_deal: 'ENDING B — THE DEAL: A tense truce rules Dal Gate tonight.',
      zindabad_kashmir: 'ENDING C — ZINDABAD KASHMIR: All 3 heroes liberated Srinagar!',
    };
    this.subtitle = titles[ending];
    memes.pushDynamicMeme('SRINAGAR FINALE COMPLETE', titles[ending], '#ZindabadKashmir', '#facc15');
    this.campaignPhase = 'credits';
    this.creditsTimer = 14;
    onFinish(10000000, ending);
  }

  public update(
    dt: number,
    elapsed: number,
    player: PlayerController,
    wanted: WantedSystem,
    audio: AudioEngine,
    events: KashmirWorldEvents,
    memes: KashmirMemesEngine,
    onCash: (amt: number, missionId: string) => void,
    onReachEndingChoice: () => void
  ) {
    if (this.campaignPhase === 'credits') {
      this.creditsTimer -= dt;
      if (this.creditsTimer <= 0) {
        this.campaignPhase = 'freeroam';
        this.subtitle = 'POST-GAME FREE ROAM UNLOCKED — Grappler Gadget & ₹10,000,000 Awarded!';
      }
      return;
    }

    if (!this.activeMission) {
      this.marker.visible = false;
      return;
    }

    this.marker.rotation.y = elapsed * 1.8;
    const st = this.activeMission.steps[this.stepIndex];
    if (st.requireSumoOverload && player.activeVehicle?.kind === 'sumo') {
      player.activeVehicle.passengers = st.requireSumoOverload;
    }

    if (this.timer > 0) {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.subtitle = 'Mission Failed — Retrying Checkpoint...';
        this.applyStep(player, wanted, events);
        return;
      }
    }

    const dist = Math.hypot(player.pos.x - st.x, player.pos.z - st.z);
    const vehicleOk = !st.requireVehicle || player.activeVehicle !== null;
    if (dist < 13 && vehicleOk) {
      this.stepIndex++;
      if (this.stepIndex >= this.activeMission.steps.length) {
        const finished = this.activeMission;
        this.completed.add(finished.id);
        this.activeMission = null;
        this.waypoint = null;
        this.marker.visible = false;
        audio.playChime();

        if (finished.id === 'm8_finale') {
          this.campaignPhase = 'ending_choice';
          onReachEndingChoice();
        } else {
          this.missionIndex = Math.min(CAMPAIGN_MISSIONS.length - 1, this.missionIndex + 1);
          this.subtitle = `MISSION PASSED: ${finished.title} (+₹${finished.reward.toLocaleString()})`;
          memes.pushDynamicMeme(`PASSED: ${finished.title.toUpperCase()}`, `Earned ₹${finished.reward.toLocaleString()} in Srinagar!`, '#MissionPassed');
          onCash(finished.reward, finished.id);
          window.setTimeout(() => {
            if (!this.activeMission && this.campaignPhase === 'playing') {
              this.startNextCampaignMission(player, wanted, events);
            }
          }, 3200);
        }
      } else {
        audio.playChime();
        this.applyStep(player, wanted, events);
      }
    }
  }
}
