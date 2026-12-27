import * as THREE from 'three';
import type { KashmirItemId, ProtagonistDef, ProtagonistId, WeaponId, WeaponSpec } from '../types/game';
import type { WorldBuilder } from '../world/WorldBuilder';
import type { Vehicle, VehicleManager } from '../vehicles/VehicleManager';
import type { AudioEngine } from '../audio/AudioEngine';
import type { KashmiriHumanFactory, RiggedHumanInstance } from '../characters/KashmiriHumanFactory';

export const PROTAGONISTS: Record<ProtagonistId, ProtagonistDef> = {
  ayaan: {
    id: 'ayaan', name: 'Ayaan', home: 'Dal Lake / Rajbagh', role: 'Ambassador & Sumo Driver',
    specialName: 'Driving Bullet-Time', pheranColor: 0x374151, tillaColor: 0xfbbf24,
    skinHex: '#e7bfa3', hasBeard: true, hasKarakuli: false, spawnX: 4, spawnZ: 250,
  },
  zaid: {
    id: 'zaid', name: 'Zaid', home: 'Gulmarg / Dal Gate', role: 'Snowmobile Enforcer',
    specialName: 'Dead-Eye Combat Slow-Mo', pheranColor: 0x3f4a3c, tillaColor: 0xd97706,
    skinHex: '#dfb190', hasBeard: true, hasKarakuli: false, spawnX: 910, spawnZ: -125,
  },
  tariq: {
    id: 'tariq', name: 'Tariq', home: 'Old City Srinagar', role: 'Auto-Rickshaw Wildcard',
    specialName: 'Fury Rampage', pheranColor: 0x5c4738, tillaColor: 0xfef08a,
    skinHex: '#d4a07d', hasBeard: true, hasKarakuli: false, spawnX: -230, spawnZ: 735,
  },
};

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  fists: { id: 'fists', name: 'Fists', damage: 24, fireRate: 0.38, range: 3.0, magSize: 0, auto: false, icon: './assets/icons/fist.svg' },
  pistol: { id: 'pistol', name: '9mm Pistol', damage: 35, fireRate: 0.26, range: 95, magSize: 12, auto: false, icon: './assets/icons/pistol.svg' },
  smg: { id: 'smg', name: 'Kashmir SMG', damage: 22, fireRate: 0.09, range: 110, magSize: 30, auto: true, icon: './assets/icons/smg.svg' },
  rifle: { id: 'rifle', name: 'AK Assault Rifle', damage: 42, fireRate: 0.12, range: 165, magSize: 30, auto: true, icon: './assets/icons/rifle.svg' },
  shotgun: { id: 'shotgun', name: 'Pump Shotgun', damage: 85, fireRate: 0.72, range: 40, magSize: 8, auto: false, icon: './assets/icons/shotgun.svg' },
  sniper: { id: 'sniper', name: 'Marksman Sniper', damage: 120, fireRate: 0.95, range: 320, magSize: 5, auto: false, icon: './assets/icons/sniper.svg' },
  sticky: { id: 'sticky', name: 'Sticky Bomb', damage: 150, fireRate: 0.8, range: 38, magSize: 5, auto: false, icon: './assets/icons/bomb.svg' },
  grappler: { id: 'grappler', name: 'Grappler Hook', damage: 0, fireRate: 0.45, range: 85, magSize: 99, auto: false, icon: './assets/icons/grappler.svg' },
};

export class PlayerController {
  public protagonistId: ProtagonistId = 'ayaan';
  public rigs: Partial<Record<ProtagonistId, RiggedHumanInstance>> = {};
  public positions: Record<ProtagonistId, THREE.Vector3> = {
    ayaan: new THREE.Vector3(4, 0, 250),
    zaid: new THREE.Vector3(910, 0, -125),
    tariq: new THREE.Vector3(-230, 0, 735),
  };

  public pos = this.positions.ayaan;
  public vel = new THREE.Vector3();
  public yaw = 0;
  public camYaw = 0;
  public camPitch = 0.25;
  public camMode: 0 | 1 | 2 = 0;
  public hp = 100;
  public armor = 65;
  public stamina = 100;
  public specialEnergy = 100;
  public specialActive = false;
  public godMode = false;
  public crouching = false;
  public swimming = false;
  public parachuting = false;
  public activeVehicle: Vehicle | null = null;
  public activeItem: KashmirItemId = 'kangri';
  public torchOn = false;
  public umbrellaOn = false;
  public weapon: WeaponId = 'pistol';
  public ammo: Record<WeaponId, number> = { fists: 0, pistol: 12, smg: 30, rifle: 30, shotgun: 8, sniper: 5, sticky: 5, grappler: 99 };
  public reserveAmmo: Record<WeaponId, number> = { fists: 0, pistol: 96, smg: 180, rifle: 150, shotgun: 40, sniper: 25, sticky: 10, grappler: 99 };
  public keys = new Set<string>();
  public touchMove = { x: 0, y: 0 };
  public mouseDown = false;
  public aiming = false;
  public grapplerUnlocked = false;

  // Satellite 3-step Sky-Zoom Character Switch state
  public switchBlend = 0;
  private switchOriginPos = new THREE.Vector3();
  private switchPhaseSound = 0;
  private shootingAnimTimer = 0;
  public trauma = 0;
  public lockTarget: THREE.Vector3 | null = null;
  public onEnterVehicle?: (v: Vehicle) => void;
  public onMuzzleFlash?: (pos: THREE.Vector3) => void;
  public onSkySwitchStep?: () => void;
  public onHitstop?: (sec: number) => void;

  private fireCooldown = 0;
  private tracerGroup = new THREE.Group();
  private parachuteMesh: THREE.Mesh;
  private umbrellaMesh: THREE.Mesh;
  private torchLight: THREE.SpotLight;

  constructor(
    private scene: THREE.Scene,
    private world: WorldBuilder,
    private vehicles: VehicleManager,
    private audio: AudioEngine,
    private humans: KashmiriHumanFactory,
    private onShot?: (origin: THREE.Vector3, dir: THREE.Vector3, spec: WeaponSpec) => void,
    private onExplosion?: (pos: THREE.Vector3) => void
  ) {
    this.scene.add(this.tracerGroup);
    this.parachuteMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.6, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, roughness: 0.7 })
    );
    this.parachuteMesh.visible = false;
    this.umbrellaMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 0.42, 12),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75, side: THREE.DoubleSide })
    );
    this.umbrellaMesh.visible = false;
    this.torchLight = new THREE.SpotLight(0xfff4d4, 0, 38, Math.PI * 0.2, 0.45);
    this.scene.add(this.parachuteMesh, this.umbrellaMesh, this.torchLight, this.torchLight.target);
    this.spawnProtagonists();
  }

  public useKashmirItem(id: KashmirItemId): string {
    this.activeItem = id;
    if (id === 'noonchai') {
      this.hp = Math.min(100, this.hp + 35);
      this.armor = Math.min(100, this.armor + 25);
      return 'Steaming Samovar Noon Chai: +35 HP, +25 Armor';
    }
    if (id === 'kangri') {
      this.stamina = 100;
      this.armor = Math.min(100, this.armor + 15);
      return 'Kangri Warmth: Full Stamina & +15 Armor';
    }
    if (id === 'umbrella') {
      this.umbrellaOn = !this.umbrellaOn;
      return `Umbrella ${this.umbrellaOn ? 'Opened' : 'Folded'}`;
    }
    this.torchOn = !this.torchOn;
    return `Torch ${this.torchOn ? 'ON' : 'OFF'}`;
  }

  private spawnProtagonists() {
    (['ayaan', 'zaid', 'tariq'] as ProtagonistId[]).forEach((id, i) => {
      const def = PROTAGONISTS[id];
      const rig = this.humans.spawnHuman(i * 7 + 3, {
        fabricColor: def.pheranColor,
        tillaColor: def.tillaColor,
        hasKarakuli: def.hasKarakuli,
        hasAviators: id === 'ayaan' || id === 'tariq',
        hasBeanieGoggles: id === 'zaid',
        hasKangri: id === 'ayaan',
      });
      rig.group.position.copy(this.positions[id]);
      this.scene.add(rig.group);
      this.rigs[id] = rig;
    });
  }

  public get activeRig(): RiggedHumanInstance | undefined {
    return this.rigs[this.protagonistId];
  }

  public switchProtagonist(next?: ProtagonistId) {
    const order: ProtagonistId[] = ['ayaan', 'zaid', 'tariq'];
    const target = next || order[(order.indexOf(this.protagonistId) + 1) % 3];
    if (target === this.protagonistId) return;
    this.switchOriginPos.copy(this.pos);
    this.activeVehicle = null;
    if (this.activeRig) this.activeRig.group.visible = true;
    this.protagonistId = target;
    this.pos = this.positions[target];
    this.armor = target === 'tariq' ? 100 : 65;
    this.switchBlend = 1.0;
    this.switchPhaseSound = 0;
    this.onSkySwitchStep?.();
  }

  public toggleVehicle() {
    if (this.activeVehicle) {
      const v = this.activeVehicle;
      this.activeVehicle = null;
      if (this.activeRig) this.activeRig.group.visible = true;
      this.pos.set(v.pos.x + Math.cos(v.yaw) * 2.6, v.pos.y + 0.5, v.pos.z - Math.sin(v.yaw) * 2.6);
      if (v.built.isHeli && v.pos.y > 10) {
        this.parachuting = true;
        this.vel.y = -2;
      } else {
        this.vel.set(0, 0, 0);
      }
      return;
    }
    const nearest = this.vehicles.findNearest(this.pos, 8.5);
    if (nearest) {
      this.activeVehicle = nearest;
      this.parachuting = false;
      if (this.activeRig) this.activeRig.group.visible = false;
      this.camYaw = nearest.yaw + Math.PI;
      this.onEnterVehicle?.(nearest);
    }
  }

  public reload() {
    const spec = WEAPONS[this.weapon];
    if (spec.magSize <= 0) return;
    const need = spec.magSize - this.ammo[this.weapon];
    const take = Math.min(need, this.reserveAmmo[this.weapon]);
    this.ammo[this.weapon] += take;
    this.reserveAmmo[this.weapon] -= take;
  }

  public takeDamage(amount: number) {
    if (this.godMode) return;
    if (this.protagonistId === 'tariq' && this.specialActive) amount *= 0.35;
    if (this.armor > 0) {
      const abs = Math.min(this.armor, amount * 0.65);
      this.armor -= abs;
      amount -= abs;
    }
    this.hp = Math.max(0, this.hp - amount);
  }

  public toggleSpecial() {
    if (this.specialEnergy > 20) this.specialActive = !this.specialActive;
  }

  private pollGamepad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = pads[0];
    if (!gp) return null;
    const dead = (v: number) => (Math.abs(v) < 0.16 ? 0 : v);
    return {
      lx: dead(gp.axes[0] || 0),
      ly: dead(gp.axes[1] || 0),
      rx: dead(gp.axes[2] || 0),
      ry: dead(gp.axes[3] || 0),
      fire: gp.buttons[7]?.pressed || gp.buttons[5]?.pressed,
      jump: gp.buttons[0]?.pressed,
      enter: gp.buttons[3]?.pressed,
    };
  }

  public update(dt: number, elapsed: number, camera: THREE.PerspectiveCamera, winterMode: boolean) {
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.shootingAnimTimer = Math.max(0, this.shootingAnimTimer - dt);
    this.crouching = this.keys.has('KeyZ') || this.keys.has('ControlLeft');
    if (this.specialActive) {
      this.specialEnergy = Math.max(0, this.specialEnergy - dt * 22);
      if (this.specialEnergy <= 0) this.specialActive = false;
    } else {
      this.specialEnergy = Math.min(100, this.specialEnergy + dt * 9);
    }

    const gp = this.pollGamepad();
    if (gp) {
      this.camYaw -= gp.rx * dt * 2.4;
      this.camPitch = Math.max(-0.45, Math.min(0.85, this.camPitch + gp.ry * dt * 1.8));
      if (gp.fire && this.fireCooldown <= 0) this.fireWeapon(camera);
    }

    if (this.activeVehicle) {
      const fwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) - this.touchMove.y - (gp?.ly || 0);
      const steer = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) + this.touchMove.x + (gp?.lx || 0);
      const climb = (this.keys.has('Space') ? 1 : 0) - (this.keys.has('ShiftLeft') ? 1 : 0);
      const handbrake = this.keys.has('Space');

      this.vehicles.updateDriven(this.activeVehicle, dt, fwd, steer, handbrake, climb, this.world.pddBlackout, elapsed);
      this.pos.copy(this.activeVehicle.pos);
      this.yaw = this.activeVehicle.yaw;

      const targetCamYaw = this.activeVehicle.yaw + Math.PI;
      let diff = targetCamYaw - this.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.camYaw += diff * Math.min(1, dt * 3.4);

      const dist = this.camMode === 2 ? 0.5 : this.camMode === 1 ? 14.5 : this.activeVehicle.built.isHeli ? 15 : 9.4;
      const height = this.camMode === 2 ? 1.7 : this.camMode === 1 ? 5.0 : this.activeVehicle.built.isHeli ? 6.2 : 3.5;
      const targetFov = 64 + Math.min(12, Math.abs(this.activeVehicle.speed) * 0.28);
      if (Math.abs(camera.fov - targetFov) > 0.2) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
      this.trauma = Math.max(0, this.trauma - dt * 1.8);
      const sx = (Math.random() - 0.5) * this.trauma * 0.4;
      const sy = (Math.random() - 0.5) * this.trauma * 0.35;
      if (this.camMode === 2) {
        camera.position.set(this.pos.x + sx, this.pos.y + height + sy, this.pos.z);
        camera.lookAt(this.pos.x + Math.sin(this.activeVehicle.yaw) * 30, this.pos.y + 1.5, this.pos.z + Math.cos(this.activeVehicle.yaw) * 30);
      } else {
        camera.position.set(this.pos.x + Math.sin(this.camYaw) * dist + sx, this.pos.y + height + sy, this.pos.z + Math.cos(this.camYaw) * dist);
        camera.lookAt(this.pos.x, this.pos.y + 1.3, this.pos.z);
      }
      return;
    }
    if (Math.abs(camera.fov - 64) > 0.2) {
      camera.fov += (64 - camera.fov) * Math.min(1, dt * 6);
      camera.updateProjectionMatrix();
    }

    this.audio.updateVehicleAudio(0, false, false, false, this.world.pddBlackout, elapsed);

    let moveZ = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) - this.touchMove.y - (gp?.ly || 0);
    let moveX = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) + this.touchMove.x + (gp?.lx || 0);
    const sprinting = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) && this.stamina > 4;
    const moving = Math.hypot(moveX, moveZ) > 0.08;

    if (sprinting && moving) this.stamina = Math.max(0, this.stamina - 20 * dt);
    else this.stamina = Math.min(100, this.stamina + 15 * dt);

    const speed = this.parachuting ? 12.5 : this.crouching ? 3.5 : sprinting ? 11.4 : 6.2;
    if (moving) {
      const len = Math.hypot(moveX, moveZ);
      moveX /= len; moveZ /= len;
      const fwdX = -Math.sin(this.camYaw), fwdZ = -Math.cos(this.camYaw);
      const rightX = Math.cos(this.camYaw), rightZ = -Math.sin(this.camYaw);
      const wx = fwdX * moveZ + rightX * moveX;
      const wz = fwdZ * moveZ + rightZ * moveX;
      this.yaw = Math.atan2(wx, wz);

      const nx = this.pos.x + wx * speed * dt;
      const nz = this.pos.z + wz * speed * dt;
      let blocked = false;
      for (const c of this.world.queryColliders(nx, nz)) {
        if (nx > c.minX - 0.5 && nx < c.maxX + 0.5 && nz > c.minZ - 0.5 && nz < c.maxZ + 0.5) {
          blocked = true; break;
        }
      }
      if (!blocked) {
        this.pos.x = Math.max(-2500, Math.min(2500, nx));
        this.pos.z = Math.max(-2100, Math.min(2100, nz));
      }
    }

    const groundY = this.world.sampleTerrainHeight(this.pos.x, this.pos.z);
    this.swimming = this.world.isWaterAt(this.pos.x, this.pos.z) && groundY < 0.2;
    if ((this.keys.has('Space') || gp?.jump) && this.pos.y <= groundY + 0.06 && !this.swimming) {
      this.vel.y = 7.6;
    }

    if (this.parachuting) {
      this.vel.y = -4.5;
      this.parachuteMesh.visible = true;
      this.parachuteMesh.position.set(this.pos.x, this.pos.y + 3.4, this.pos.z);
    } else {
      this.parachuteMesh.visible = false;
      this.vel.y -= 20.0 * dt;
    }

    this.pos.y += this.vel.y * dt;
    const floor = this.swimming ? -0.35 : groundY;
    if (this.pos.y <= floor) {
      this.pos.y = floor;
      this.vel.y = 0;
      this.parachuting = false;
    }

    // Update all 3 protagonist rigs (animated crouch/aim/shoot/run/walk on active, live idle activity on others)
    for (const id of ['ayaan', 'zaid', 'tariq'] as ProtagonistId[]) {
      const r = this.rigs[id];
      if (!r) continue;
      if (id === this.protagonistId) {
        r.group.position.copy(this.pos);
        r.group.rotation.y = this.yaw;
        const anim =
          this.shootingAnimTimer > 0 ? 'shoot' :
          this.aiming ? 'aim' :
          this.crouching ? 'crouch' :
          moving ? (sprinting ? 'run' : 'walk') : 'idle';
        r.setAnim(anim);
      } else {
        r.group.rotation.y = Math.sin(elapsed * 0.4 + id.length) * 0.5;
        r.setAnim('idle');
      }
      r.updateVisuals(dt, elapsed, false, winterMode);
    }

    this.umbrellaMesh.visible = this.umbrellaOn && !this.activeVehicle;
    if (this.umbrellaMesh.visible) this.umbrellaMesh.position.set(this.pos.x, this.pos.y + 2.15, this.pos.z);

    this.torchLight.intensity = this.torchOn ? 4.2 : 0;
    if (this.torchOn) {
      this.torchLight.position.set(this.pos.x, this.pos.y + 1.5, this.pos.z);
      this.torchLight.target.position.set(this.pos.x + Math.sin(this.yaw) * 14, this.pos.y + 0.6, this.pos.z + Math.cos(this.yaw) * 14);
    }

    if (this.mouseDown && this.fireCooldown <= 0) {
      this.fireWeapon(camera);
    }

    const camDist = this.aiming ? 2.6 : this.camMode === 1 ? 0.35 : this.camMode === 2 ? 8.4 : 4.8;
    const shoulder = this.aiming ? 0.72 : this.camMode === 1 ? 0 : this.camMode === 2 ? 1.8 : 0.44;
    const filmHeight = this.camMode === 2 ? 2.65 : this.camMode === 1 ? 1.62 : (this.crouching ? 1.4 : 1.85);
    const targetCam = this.camMode === 1
      ? new THREE.Vector3(this.pos.x, this.pos.y + 1.62, this.pos.z)
      : new THREE.Vector3(
        this.pos.x + Math.sin(this.camYaw) * camDist + Math.cos(this.camYaw) * shoulder,
        Math.max(groundY + 0.85, this.pos.y + filmHeight + Math.sin(this.camPitch) * camDist * 0.72),
        this.pos.z + Math.cos(this.camYaw) * camDist - Math.sin(this.camYaw) * shoulder
      );

    if (this.switchBlend > 0.01) {
      // Exact GTA V 3-step sky-zoom character switch (climb -> aerial pan across Srinagar -> 3-step drop)
      this.switchBlend = Math.max(0, this.switchBlend - dt * 0.82);
      const p = 1 - this.switchBlend;
      const highOrigin = new THREE.Vector3(this.switchOriginPos.x, 195, this.switchOriginPos.z + 24);
      const highTarget = new THREE.Vector3(this.pos.x, 195, this.pos.z + 24);
      if (p < 0.32) {
        const k = Math.floor((p / 0.32) * 3) / 3;
        camera.position.lerpVectors(new THREE.Vector3(this.switchOriginPos.x, 5, this.switchOriginPos.z + 8), highOrigin, k);
        camera.lookAt(this.switchOriginPos.x, 0, this.switchOriginPos.z);
      } else if (p < 0.68) {
        if (this.switchPhaseSound < 1) { this.switchPhaseSound = 1; this.onSkySwitchStep?.(); }
        const t = (p - 0.32) / 0.36;
        camera.position.lerpVectors(highOrigin, highTarget, t);
        camera.lookAt(camera.position.x, 0, camera.position.z - 24);
      } else {
        if (this.switchPhaseSound < 2) { this.switchPhaseSound = 2; this.onSkySwitchStep?.(); }
        const t = (p - 0.68) / 0.32;
        const stepT = t < 0.33 ? 0.35 : t < 0.66 ? 0.72 : t;
        camera.position.lerpVectors(highTarget, targetCam, stepT);
        camera.lookAt(this.pos.x, this.pos.y + 1.5, this.pos.z);
      }
      return;
    } else {
      this.trauma = Math.max(0, this.trauma - dt * 2.2);
      camera.position.set(
        targetCam.x + (Math.random() - 0.5) * this.trauma * 0.35,
        targetCam.y + (Math.random() - 0.5) * this.trauma * 0.3,
        targetCam.z
      );
    }
    camera.lookAt(
      this.pos.x - Math.sin(this.camYaw) * 8,
      this.pos.y + (this.crouching ? 1.1 : 1.5) - Math.sin(this.camPitch) * 3,
      this.pos.z - Math.cos(this.camYaw) * 8
    );
  }

  public fireWeapon(camera: THREE.PerspectiveCamera) {
    if (this.weapon === 'grappler' && !this.grapplerUnlocked) return;
    const spec = WEAPONS[this.weapon];
    if (spec.magSize > 0 && this.ammo[this.weapon] <= 0) {
      this.reload();
      return;
    }
    this.fireCooldown = spec.fireRate;
    this.shootingAnimTimer = 0.2;
    if (spec.magSize > 0 && this.weapon !== 'grappler') this.ammo[this.weapon]--;

    const dir = new THREE.Vector3();
    const origin = this.pos.clone().add(new THREE.Vector3(0, this.crouching ? 1.15 : 1.55, 0));
    if (this.lockTarget) {
      dir.copy(this.lockTarget).sub(origin).normalize();
    } else {
      camera.getWorldDirection(dir);
    }
    // Recoil camera kick + trauma + optional hitstop on heavy weapons
    this.trauma = Math.min(0.5, this.trauma + (this.weapon === 'shotgun' || this.weapon === 'sniper' ? 0.28 : 0.14));
    this.camPitch = Math.max(-0.45, this.camPitch - (this.weapon === 'shotgun' ? 0.045 : 0.015));
    if (this.weapon === 'shotgun' || this.weapon === 'sniper') this.onHitstop?.(0.036);
    this.onMuzzleFlash?.(origin.clone().addScaledVector(dir, 0.9));

    if (this.weapon === 'grappler') {
      // Launch player forward/upward with Grappler cable!
      this.pos.addScaledVector(dir, 24);
      this.vel.y = 9.0;
      return;
    }

    if (this.weapon === 'sticky') {
      const impact = origin.clone().addScaledVector(dir, 22);
      impact.y = this.world.sampleTerrainHeight(impact.x, impact.z);
      this.audio.playExplosion();
      if (this.onExplosion) this.onExplosion(impact);
      return;
    }

    this.audio.playWeapon(this.weapon);
    if (spec.magSize > 0) {
      const end = origin.clone().addScaledVector(dir, Math.min(80, spec.range));
      const geo = new THREE.BufferGeometry().setFromPoints([origin, end]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xfef08a }));
      this.tracerGroup.add(line);
      window.setTimeout(() => { this.tracerGroup.remove(line); geo.dispose(); }, 65);
    }

    if (this.onShot) this.onShot(origin, dir, spec);
  }
}
