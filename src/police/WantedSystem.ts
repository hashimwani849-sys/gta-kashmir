import * as THREE from 'three';
import type { WorldBuilder } from '../world/WorldBuilder';
import type { PlayerController } from '../player/PlayerController';
import { VehicleFactory, type BuiltVehicleMeshes } from '../vehicles/VehicleFactory';
import { pickSlang, formatSlang } from '../kashmir/KashmiriSlang';

export interface PoliceUnit {
  built: BuiltVehicleMeshes;
  pos: THREE.Vector3;
  yaw: number;
  active: boolean;
  isChopper: boolean;
  isBoat: boolean;
  kind: 'police' | 'swat' | 'chopper' | 'boat';
  searchlight?: THREE.Mesh;
}

export class WantedSystem {
  public stars = 0;
  public flashing = false;
  public escapeTimer = 0;
  public maxStarsSurvived = 0;
  public statusBanner: 'none' | 'wasted' | 'busted' = 'none';
  public units: PoliceUnit[] = [];
  private roadblocks: THREE.Group[] = [];
  private reporterVan: { built: BuiltVehicleMeshes; pos: THREE.Vector3; yaw: number; active: boolean } | null = null;
  private reporterAnnounced = false;
  private barkTimer = 0;

  constructor(private scene: THREE.Scene, private world: WorldBuilder) {
    this.createPool();
    this.createRoadblocks();
  }

  private createPool() {
    const vf = new VehicleFactory(null);
    for (let i = 0; i < 7; i++) {
      const isChopper = i === 5;
      const isBoat = i === 6;
      const kind: PoliceUnit['kind'] = isChopper ? 'chopper' : isBoat ? 'boat' : i >= 3 ? 'swat' : 'police';
      const vKind = isChopper ? 'chopper' : isBoat ? 'shikara' : i >= 3 ? 'swat' : 'police';
      const built = vf.build(vKind, isChopper ? 0x1e3a8a : isBoat ? 0x0f172a : i >= 3 ? 0x0f172a : 0xf8fafc, `JKP-${100 + i}`);
      let searchlight: THREE.Mesh | undefined;
      if (isChopper) {
        searchlight = new THREE.Mesh(
          new THREE.ConeGeometry(8.5, 42, 16, 1, true),
          new THREE.MeshBasicMaterial({
            color: 0xfef9c3,
            transparent: true,
            opacity: 0.16,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        searchlight.position.y = -20;
        built.group.add(searchlight);
      }
      built.group.visible = false;
      this.scene.add(built.group);
      this.units.push({ built, pos: built.group.position, yaw: 0, active: false, isChopper, isBoat, kind, searchlight });
    }
    const pressBuilt = vf.build('suv', 0xd6cbb8, 'PRESS-01');
    pressBuilt.group.visible = false;
    this.scene.add(pressBuilt.group);
    this.reporterVan = { built: pressBuilt, pos: pressBuilt.group.position, yaw: 0, active: false };
  }

  private createRoadblocks() {
    const barMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
    const spots: [number, number, number][] = [
      [-255, 620, 0.25], // Zero Bridge
      [1020, -420, 0.6], // Boulevard Road
    ];
    for (const [x, z, yaw] of spots) {
      const grp = new THREE.Group();
      for (const ox of [-4.2, 4.2]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.05, 0.45), barMat);
        bar.position.set(ox, 0.52, 0);
        const top = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.28, 0.48), stripeMat);
        top.position.set(ox, 0.72, 0);
        grp.add(bar, top);
      }
      grp.position.set(x, this.world.sampleTerrainHeight(x, z), z);
      grp.rotation.y = yaw;
      grp.visible = false;
      this.scene.add(grp);
      this.roadblocks.push(grp);
    }
  }

  public addCrime(level = 1) {
    const target = Math.min(5, Math.max(this.stars, level));
    if (target > this.stars) this.stars = target;
    this.escapeTimer = 14 + this.stars * 4;
    this.flashing = false;
    this.syncPool();
  }

  public clearWanted() {
    if (this.stars > this.maxStarsSurvived) this.maxStarsSurvived = this.stars;
    this.stars = 0;
    this.flashing = false;
    this.escapeTimer = 0;
    this.reporterAnnounced = false;
    if (this.reporterVan) { this.reporterVan.active = false; this.reporterVan.built.group.visible = false; }
    for (const u of this.units) { u.active = false; u.built.group.visible = false; }
    for (const rb of this.roadblocks) rb.visible = false;
  }

  private syncPool() {
    const needed = this.stars === 0 ? 0 : Math.min(7, this.stars + 2);
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      const boatAllowed = !u.isBoat || this.stars >= 2;
      const chopAllowed = !u.isChopper || this.stars >= 3;
      if (i < needed && boatAllowed && chopAllowed && !u.active) {
        u.active = true;
        u.built.group.visible = true;
        const a = (i / Math.max(1, needed)) * Math.PI * 2;
        if (u.isBoat) u.pos.set(1260, 0.1, -360);
        else u.pos.set(Math.cos(a) * 95, u.isChopper ? 42 : 0, 250 + Math.sin(a) * 95);
      } else if (i >= needed || !boatAllowed || !chopAllowed) {
        u.active = false;
        u.built.group.visible = false;
      }
    }
    for (const rb of this.roadblocks) rb.visible = this.stars >= 3;
  }

  public update(
    dt: number,
    elapsed: number,
    player: PlayerController,
    showEnglish: boolean,
    onBark: (msg: string) => void,
    onHospital: () => void,
    onJail: () => void
  ) {
    if (this.statusBanner !== 'none') return;

    if (player.hp <= 0) {
      this.statusBanner = 'wasted';
      this.clearWanted();
      window.setTimeout(() => { this.statusBanner = 'none'; onHospital(); }, 2600);
      return;
    }

    if (this.stars === 0) return;

    let anyClose = false;
    const flash = Math.sin(elapsed * 16) > 0;
    const sightRange = this.world.pddBlackout ? 24 : 44; // PDD Blackout reduces police sight!
    const chaseSpeed = 15 + this.stars * 3.6;

    this.barkTimer -= dt;
    if (this.barkTimer <= 0) {
      this.barkTimer = 8.5;
      onBark(formatSlang(pickSlang('police'), showEnglish));
    }

    // Srinagar News Reporter arrives at 1-2 stars before SWAT escalation
    if (this.reporterVan) {
      if (!this.reporterVan.active && this.stars >= 1) {
        this.reporterVan.active = true;
        this.reporterVan.built.group.visible = true;
        this.reporterVan.pos.set(player.pos.x + 48, 0, player.pos.z + 32);
        if (!this.reporterAnnounced) {
          this.reporterAnnounced = true;
          onBark('Srinagar Press Van filming at scene!');
        }
      }
      if (this.reporterVan.active) {
        const rdx = player.pos.x - this.reporterVan.pos.x;
        const rdz = player.pos.z - this.reporterVan.pos.z;
        const rd = Math.hypot(rdx, rdz);
        this.reporterVan.yaw = Math.atan2(rdx, rdz);
        if (rd > 20) {
          this.reporterVan.pos.x += Math.sin(this.reporterVan.yaw) * 14 * dt;
          this.reporterVan.pos.z += Math.cos(this.reporterVan.yaw) * 14 * dt;
        }
        this.reporterVan.pos.y = this.world.sampleTerrainHeight(this.reporterVan.pos.x, this.reporterVan.pos.z);
        this.reporterVan.built.group.rotation.y = this.reporterVan.yaw;
      }
    }

    for (const u of this.units) {
      if (!u.active) continue;
      const dx = player.pos.x - u.pos.x;
      const dz = player.pos.z - u.pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 195 && !u.isBoat) {
        const a = Math.random() * Math.PI * 2;
        u.pos.set(player.pos.x + Math.cos(a) * 105, u.isChopper ? 42 : 0, player.pos.z + Math.sin(a) * 105);
      } else {
        u.yaw = Math.atan2(dx, dz);
        if (u.isBoat) {
          // Police boat patrols Dal Lake and pursues player onto water
          const targetX = this.world.isWaterAt(player.pos.x, player.pos.z) ? player.pos.x : 1280 + Math.cos(elapsed * 0.3) * 120;
          const targetZ = this.world.isWaterAt(player.pos.x, player.pos.z) ? player.pos.z : -450 + Math.sin(elapsed * 0.3) * 180;
          const bdx = targetX - u.pos.x, bdz = targetZ - u.pos.z;
          u.yaw = Math.atan2(bdx, bdz);
          const bStep = Math.min(20, Math.max(0, Math.hypot(bdx, bdz) - 8));
          u.pos.x += Math.sin(u.yaw) * bStep * dt;
          u.pos.z += Math.cos(u.yaw) * bStep * dt;
          u.pos.y = 0.08 + Math.sin(elapsed * 3.1) * 0.08;
        } else {
          const step = Math.min(chaseSpeed, Math.max(0, dist - 6.0));
          u.pos.x += Math.sin(u.yaw) * step * dt;
          u.pos.z += Math.cos(u.yaw) * step * dt;
          const onWater = this.world.isWaterAt(u.pos.x, u.pos.z);
          u.pos.y = u.isChopper ? 38 + Math.sin(elapsed * 2) * 2 : onWater ? 0.12 : this.world.sampleTerrainHeight(u.pos.x, u.pos.z);
          for (const w of u.built.wheels) w.rotation.x += step * dt * 2;
        }
        u.built.group.rotation.y = u.yaw;
        if (u.built.rotor) u.built.rotor.rotation.y += dt * 24;
        if (u.searchlight) {
          u.searchlight.rotation.z = Math.sin(elapsed * 1.9) * 0.28;
          u.searchlight.rotation.x = Math.cos(elapsed * 1.4) * 0.22;
        }
      }

      if (u.built.lightbarRed && u.built.lightbarBlue) {
        (u.built.lightbarRed.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 3.5 : 0.2;
        (u.built.lightbarBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 0.2 : 3.5;
      }

      if (dist < sightRange) anyClose = true;
      if (dist < 16 && Math.random() < dt * (0.35 + this.stars * 0.22)) player.takeDamage(3.5);
      if (!u.isChopper && dist < 4.4 && (!player.activeVehicle || Math.abs(player.activeVehicle.speed) < 3.5)) {
        this.statusBanner = 'busted';
        this.clearWanted();
        window.setTimeout(() => { this.statusBanner = 'none'; onJail(); }, 2600);
        return;
      }
    }

    if (anyClose) {
      this.flashing = false;
      this.escapeTimer = 12 + this.stars * 3;
    } else {
      this.flashing = true;
      this.escapeTimer -= dt;
      if (this.escapeTimer <= 0) this.clearWanted();
    }
  }
}
