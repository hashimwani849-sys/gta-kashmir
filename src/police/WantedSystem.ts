import * as THREE from 'three';
import type { WorldBuilder } from '../world/WorldBuilder';
import type { PlayerController } from '../player/PlayerController';
import { VehicleFactory, type BuiltVehicleMeshes } from '../vehicles/VehicleFactory';
import { pickSlang, formatSlang } from '../kashmir/KashmiriSlang';

interface PoliceUnit {
  built: BuiltVehicleMeshes;
  pos: THREE.Vector3;
  yaw: number;
  active: boolean;
  isChopper: boolean;
}

export class WantedSystem {
  public stars = 0;
  public flashing = false;
  public escapeTimer = 0;
  public maxStarsSurvived = 0;
  public statusBanner: 'none' | 'wasted' | 'busted' = 'none';
  public units: PoliceUnit[] = [];
  private barkTimer = 0;

  constructor(private scene: THREE.Scene, private world: WorldBuilder) {
    this.createPool();
  }

  private createPool() {
    const vf = new VehicleFactory(null);
    for (let i = 0; i < 6; i++) {
      const isChopper = i === 5;
      const kind = isChopper ? 'chopper' : i >= 3 ? 'swat' : 'police';
      const built = vf.build(kind, isChopper ? 0x1e3a8a : i >= 3 ? 0x0f172a : 0xf8fafc, `JKP-${100 + i}`);
      built.group.visible = false;
      this.scene.add(built.group);
      this.units.push({ built, pos: built.group.position, yaw: 0, active: false, isChopper });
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
    for (const u of this.units) { u.active = false; u.built.group.visible = false; }
  }

  private syncPool() {
    const needed = this.stars === 0 ? 0 : Math.min(6, this.stars + 1);
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (i < needed && !u.active) {
        u.active = true;
        u.built.group.visible = true;
        const a = (i / Math.max(1, needed)) * Math.PI * 2;
        u.pos.set(Math.cos(a) * 95, u.isChopper ? 42 : 0, 250 + Math.sin(a) * 95);
      } else if (i >= needed) {
        u.active = false;
        u.built.group.visible = false;
      }
    }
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

    for (const u of this.units) {
      if (!u.active) continue;
      const dx = player.pos.x - u.pos.x;
      const dz = player.pos.z - u.pos.z;
      const dist = Math.hypot(dx, dz);

      if (dist > 195) {
        const a = Math.random() * Math.PI * 2;
        u.pos.set(player.pos.x + Math.cos(a) * 105, u.isChopper ? 42 : 0, player.pos.z + Math.sin(a) * 105);
      } else {
        u.yaw = Math.atan2(dx, dz);
        const step = Math.min(chaseSpeed, Math.max(0, dist - 6.0));
        u.pos.x += Math.sin(u.yaw) * step * dt;
        u.pos.z += Math.cos(u.yaw) * step * dt;
        const onWater = this.world.isWaterAt(u.pos.x, u.pos.z);
        u.pos.y = u.isChopper ? 38 + Math.sin(elapsed * 2) * 2 : onWater ? 0.12 : this.world.sampleTerrainHeight(u.pos.x, u.pos.z);
        u.built.group.rotation.y = u.yaw;
        for (const w of u.built.wheels) w.rotation.x += step * dt * 2;
        if (u.built.rotor) u.built.rotor.rotation.y += dt * 24;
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
