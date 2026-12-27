import * as THREE from 'three';
import type { WorldBuilder } from '../world/WorldBuilder';
import type { KashmiriHumanFactory, RiggedHumanInstance } from '../characters/KashmiriHumanFactory';
import type { KashmirMemesEngine } from './KashmiriMemes';
import { pickSlang, formatSlang } from './KashmiriSlang';

export interface StreetEventMarker {
  id: string;
  label: string;
  x: number;
  z: number;
  kind: 'kandur' | 'samovar' | 'cricket' | 'wazwan' | 'floating_market' | 'sunday_market' | 'customs' | 'ammu';
}

export class KashmirWorldEvents {
  public pddCutActive = false;
  private pddTimer = 48;
  public warmth = 100;
  public relativeCooldown = 25;
  private challanCooldown = 14;
  public kangriBossNpc: RiggedHumanInstance | null = null;
  public kangriBossActive = false;
  public relativeNpc: RiggedHumanInstance | null = null;
  public cricketBoys: RiggedHumanInstance[] = [];
  private cricketScattered = false;
  private eventGroup = new THREE.Group();
  public markers: StreetEventMarker[] = [
    { id: 'kandur_lc', label: 'Kandur Bakery (Lavasa & Girda)', x: 38, z: 232, kind: 'kandur' },
    { id: 'samovar_dg', label: 'Samovar Noon Chai & Kahwa Stall', x: 905, z: -115, kind: 'samovar' },
    { id: 'cricket_alley', label: 'Gully Cricket Pitch', x: -135, z: 280, kind: 'cricket' },
    { id: 'wazwan_tent', label: 'Kashmiri Wazwan Shamiyana', x: -245, z: 730, kind: 'wazwan' },
    { id: 'floating_mkt', label: 'Dal Lake Floating Vegetable Market', x: 1180, z: -380, kind: 'floating_market' },
    { id: 'sunday_mkt', label: 'Residency Rd Sunday Market', x: 455, z: 245, kind: 'sunday_market' },
    { id: 'customs_garage', label: 'Kashmir Customs Mod Garage', x: 310, z: 225, kind: 'customs' },
    { id: 'ammu_nation', label: 'Ammu-Nation Srinagar', x: -180, z: 245, kind: 'ammu' },
  ];

  constructor(
    private scene: THREE.Scene,
    private world: WorldBuilder,
    private humans: KashmiriHumanFactory,
    private memes: KashmirMemesEngine
  ) {
    this.scene.add(this.eventGroup);
    this.buildStreetScenes();
  }

  private buildStreetScenes() {
    // 1. Kandur Bakery + Copper Samovar Stalls + Wazwan Wedding Shamiyana
    for (const m of this.markers) {
      const stall = new THREE.Group();
      stall.position.set(m.x, 0, m.z);
      const color =
        m.kind === 'wazwan' ? 0x991b1b :
        m.kind === 'samovar' ? 0xb45309 :
        m.kind === 'customs' ? 0x1d4ed8 :
        m.kind === 'ammu' ? 0x374151 : 0x065f46;

      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(m.kind === 'wazwan' ? 12 : 4.5, 0.3, m.kind === 'wazwan' ? 9 : 3.5),
        new THREE.MeshStandardMaterial({ color, roughness: 0.7 })
      );
      canopy.position.y = 3.2;
      stall.add(canopy);

      if (m.kind === 'samovar') {
        const samovar = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.42, 1.1, 12),
          new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.85, roughness: 0.25 })
        );
        samovar.position.y = 1.4;
        stall.add(samovar);
      }
      if (m.kind === 'wazwan') {
        // Fairy lights ring
        const lights = new THREE.Mesh(
          new THREE.BoxGeometry(12.2, 0.14, 9.2),
          new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 2.0 })
        );
        lights.position.y = 3.0;
        stall.add(lights);
      }
      this.eventGroup.add(stall);
    }

    // 2. Gully Cricket NPCs
    for (let i = 0; i < 4; i++) {
      const boy = this.humans.spawnHuman(20 + i, { hasKarakuli: false, hasKangri: false });
      boy.group.position.set(-135 + (i - 1.5) * 4, 0, 280 + (i % 2) * 5);
      boy.group.rotation.y = i % 2 === 0 ? 0 : Math.PI;
      this.eventGroup.add(boy.group);
      this.cricketBoys.push(boy);
    }

    // 3. Nosy Relative NPC near Lal Chowk
    this.relativeNpc = this.humans.spawnHuman(77, { fabricColor: 0x6b1d28, hasKarakuli: true, hasShawl: true });
    this.relativeNpc.group.position.set(-25, 0, 255);
    this.eventGroup.add(this.relativeNpc.group);

    // 4. Traffic Police Naka Booths (Jehangir Chowk & Boulevard Entry)
    for (const [nx, nz] of [[-445, 295], [990, -340]]) {
      const barrier = new THREE.Mesh(
        new THREE.BoxGeometry(8.5, 0.9, 0.45),
        new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.7 })
      );
      barrier.position.set(nx, 0.45, nz);
      this.eventGroup.add(barrier);
    }

    // 5. Kangri Jang Rival Champion near Lal Chowk South Corner
    this.kangriBossNpc = this.humans.spawnHuman(91, { fabricColor: 0x6b1d28, hasKarakuli: true, hasKangri: true });
    this.kangriBossNpc.group.position.set(-30, 0, 290);
    this.eventGroup.add(this.kangriBossNpc.group);
  }

  public triggerPddBlackout(onMsg: (msg: string) => void) {
    this.pddCutActive = !this.pddCutActive;
    this.world.setBlackout(this.pddCutActive);
    this.pddTimer = 26;
    if (this.pddCutActive) {
      onMsg('⚡ PDD CURTAILMENT ACTIVE — Streetlights down, Police night vision reduced!');
      this.memes.pushDynamicMeme('PDD POWER CUT LIVE', 'Inverter humming! Cops lost visual in Lal Chowk!', '#PDDBlackout', '#38bdf8');
    } else {
      onMsg('⚡ PDD Power Restored across Srinagar!');
    }
  }

  public update(
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    inVehicle: boolean,
    winterMode: boolean,
    showEnglish: boolean,
    onHeal: (hp: number, stam: number) => void,
    onToast: (msg: string) => void,
    onRelativeAmbush: (msg: string) => void
  ) {
    // Periodic PDD power cut cycle
    this.pddTimer -= dt;
    if (this.pddTimer <= 0) {
      this.triggerPddBlackout(onToast);
      this.pddTimer = this.pddCutActive ? 22 : 65;
    }

    // Chillai Kalan warmth
    if (winterMode) {
      this.warmth = Math.max(15, this.warmth - dt * 1.4);
    } else {
      this.warmth = Math.min(100, this.warmth + dt * 4);
    }

    // Gully Cricket scatter if player drives onto pitch
    const dCricket = Math.hypot(playerPos.x + 135, playerPos.z - 280);
    if (inVehicle && dCricket < 11 && !this.cricketScattered) {
      this.cricketScattered = true;
      onToast(formatSlang({ kashmiri: 'Hata ball gayi!', english: 'Hey, the cricket ball is gone!', category: 'traffic' }, showEnglish));
      this.cricketBoys.forEach(b => b.setAnim('run'));
    } else if (!inVehicle && dCricket > 35 && this.cricketScattered) {
      this.cricketScattered = false;
      this.cricketBoys.forEach(b => b.setAnim('idle'));
    }
    this.cricketBoys.forEach((b, i) => {
      b.updateVisuals(dt, elapsed, false, winterMode);
      if (this.cricketScattered) {
        b.group.position.x += (i % 2 === 0 ? 1 : -1) * 4.5 * dt;
      }
    });

    // Nosy Relative random ambush
    if (this.relativeNpc) {
      this.relativeNpc.updateVisuals(dt, elapsed, true, winterMode);
      this.relativeCooldown -= dt;
      const dr = Math.hypot(playerPos.x - this.relativeNpc.group.position.x, playerPos.z - this.relativeNpc.group.position.z);
      if (dr < 14 && this.relativeCooldown <= 0) {
        this.relativeCooldown = 35;
        onRelativeAmbush(formatSlang(pickSlang('relative'), showEnglish));
      }
    }

    // Check Kandur / Samovar proximity heal
    for (const m of this.markers) {
      if ((m.kind === 'kandur' || m.kind === 'samovar') && Math.hypot(playerPos.x - m.x, playerPos.z - m.z) < 5.5) {
        this.warmth = 100;
        onHeal(0.8 * dt * 15, 25 * dt);
      }
    }

    // Traffic Police Naka speed Challan
    this.challanCooldown = Math.max(0, this.challanCooldown - dt);
    if (inVehicle && this.challanCooldown <= 0) {
      for (const [nx, nz] of [[-445, 295], [990, -340]]) {
        if (Math.hypot(playerPos.x - nx, playerPos.z - nz) < 8.5) {
          this.challanCooldown = 28;
          onToast('J&K Traffic Police Naka: Overspeeding Challan ₹500 issued!');
          break;
        }
      }
    }

    // Kangri Jang Boss encounter
    if (this.kangriBossNpc) {
      this.kangriBossNpc.updateVisuals(dt, elapsed, this.kangriBossActive, winterMode);
      const dk = Math.hypot(playerPos.x - this.kangriBossNpc.group.position.x, playerPos.z - this.kangriBossNpc.group.position.z);
      if (dk < 9 && !this.kangriBossActive) {
        this.kangriBossActive = true;
        this.kangriBossNpc.setAnim('run');
        onToast('Kangri Jang Duel! Rival challenger in Lal Chowk!');
      } else if (dk > 26 && this.kangriBossActive) {
        this.kangriBossActive = false;
        this.kangriBossNpc.setAnim('idle');
      }
    }
  }
}
