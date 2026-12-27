import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { VehicleKind } from '../types/game';
import type { WorldBuilder } from '../world/WorldBuilder';
import type { AudioEngine } from '../audio/AudioEngine';
import type { ParticleEffects } from '../vfx/ParticleEffects';
import { VehicleFactory, type BuiltVehicleMeshes } from './VehicleFactory';

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  name: string;
  built: BuiltVehicleMeshes;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  yaw: number;
  speed: number;
  vertSpeed: number;
  steer: number;
  hp: number;
  passengers: number; // Tata Sumo overload passenger count (0..12) -> drives suspension sag!
  sirenOn: boolean;
  destroyed: boolean;
  suspY: number;
  suspVel: number;
  slipVel: number;
}

export class VehicleManager {
  public vehicles: Vehicle[] = [];
  private factory!: VehicleFactory;
  private smokeGroup = new THREE.Group();
  private smokeMat = new THREE.MeshBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.5 });
  private smokeGeo = new THREE.SphereGeometry(0.42, 6, 6);
  private wakeGeo = new THREE.RingGeometry(0.35, 1.5, 10);
  private wakeMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.5, side: THREE.DoubleSide });

  public stuntCooldown = 0;
  public vfx: ParticleEffects | null = null;
  public onImpactShake?: (amt: number) => void;
  public onStuntBonus?: (amt: number) => void;
  public onHitstop?: (sec: number) => void;

  constructor(private scene: THREE.Scene, private world: WorldBuilder, private audio: AudioEngine) {
    this.scene.add(this.smokeGroup);
  }

  public async initFleet(): Promise<void> {
    const loader = new GLTFLoader();
    const loadOpt = (url: string) =>
      new Promise<GLTF | null>((res) => loader.load(url, (g) => res(g), undefined, () => res(null)));
    const [ferrari, moto, truckYellow, truckGreen] = await Promise.all([
      loadOpt('./assets/models/ferrari.glb'),
      loadOpt('./assets/models/kenney_moto.glb'),
      loadOpt('./assets/models/kenney_truck_yellow.glb'),
      loadOpt('./assets/models/kenney_truck_green.glb'),
    ]);
    this.factory = new VehicleFactory(ferrari, moto, truckYellow, truckGreen);

    const fleet: { kind: VehicleKind; name: string; x: number; z: number; yaw: number; color: number }[] = [
      { kind: 'ambassador', name: 'Black Hindustan Ambassador', x: 8, z: 244, yaw: 0.25, color: 0x111827 },
      { kind: 'sumo', name: 'Tata Sumo Tourist Taxi', x: 18, z: 254, yaw: 0.25, color: 0xf8fafc },
      { kind: 'splendor', name: 'Hero Splendor Kashmir', x: -16, z: 248, yaw: 0.75, color: 0x1f2937 },
      { kind: 'eauto', name: 'Srinagar Battery E-Auto', x: 26, z: 238, yaw: -0.6, color: 0x15803d },
      { kind: 'smartbus', name: 'Srinagar Smart City Bus', x: -38, z: 254, yaw: 1.55, color: 0x0f766e },
      { kind: 'tonga', name: 'Kashmiri Heritage Tonga', x: 910, z: -145, yaw: 0.35, color: 0x991b1b },
      { kind: 'sumo', name: 'Tata Sumo Gold Cab', x: -24, z: 274, yaw: -1.4, color: 0xfacc15 },
      { kind: 'auto', name: 'Kashmir Yellow/Black Auto-Rickshaw', x: -222, z: 730, yaw: 0.65, color: 0xfacc15 },
      { kind: 'snowmobile', name: 'Camo Gulmarg Snowmobile', x: 1680, z: -1620, yaw: 0.4, color: 0x3f4a3c },
      { kind: 'snowmobile', name: 'Dal Gate Snowmobile', x: 924, z: -115, yaw: 0.2, color: 0x3f4a3c },
      { kind: 'supercar', name: 'Kashmir Ferrari GT', x: 315, z: 222, yaw: 0.4, color: 0xdc2626 },
      { kind: 'suv', name: 'Kashmir 4x4 Scorpio', x: -455, z: 290, yaw: 1.5, color: 0x1e293b },
      { kind: 'hatchback', name: 'Valley Alto 800', x: 35, z: 268, yaw: 1.2, color: 0x94a3b8 },
      { kind: 'police', name: 'J&K Police Bolero', x: -58, z: 242, yaw: 0.4, color: 0xf8fafc },
      { kind: 'swat', name: 'SWAT Tactical Van', x: -1120, z: -650, yaw: 0.2, color: 0x0f172a },
      { kind: 'armored', name: 'Armored Cash Van', x: -240, z: 540, yaw: 0.0, color: 0x475569 },
      { kind: 'cruiser', name: 'Royal Enfield Bullet 350', x: -10, z: 235, yaw: 0.9, color: 0x111827 },
      { kind: 'shikara', name: 'Dal Lake Motor-Shikara', x: 1025, z: -165, yaw: 0.6, color: 0x78350f },
      { kind: 'chopper', name: 'Zabarwan Helicopter', x: 850, z: 260, yaw: 0.0, color: 0x1d4ed8 },
    ];
    fleet.forEach((f, i) => this.spawnVehicle(f.kind, f.name, f.x, f.z, f.yaw, f.color, i));
  }

  public spawnVehicle(kind: VehicleKind, name: string, x: number, z: number, yaw: number, color: number, id = this.vehicles.length): Vehicle {
    const built = this.factory.build(kind, color);
    const y = kind === 'shikara' ? 0.05 : this.world.sampleTerrainHeight(x, z);
    built.group.position.set(x, y, z);
    built.group.rotation.y = yaw;
    this.scene.add(built.group);
    const v: Vehicle = {
      id, kind, name, built, mesh: built.group, pos: built.group.position,
      yaw, speed: 0, vertSpeed: 0, steer: 0, hp: 100, passengers: kind === 'sumo' ? 2 : 1,
      sirenOn: false, destroyed: false, suspY: 0, suspVel: 0, slipVel: 0,
    };
    this.vehicles.push(v);
    return v;
  }

  public findNearest(pos: THREE.Vector3, maxDist = 8.5): Vehicle | null {
    let best: Vehicle | null = null;
    let bestD = maxDist * maxDist;
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      const d = (v.pos.x - pos.x) ** 2 + (v.pos.z - pos.z) ** 2;
      if (d < bestD) { bestD = d; best = v; }
    }
    return best;
  }

  public updateDriven(
    v: Vehicle,
    dt: number,
    throttle: number,
    steerInput: number,
    handbrake: boolean,
    climbInput: number,
    pddBlackout: boolean,
    elapsed: number
  ) {
    if (v.destroyed) return;
    const isHeli = v.built.isHeli;
    const isBoat = v.built.isBoat;

    const maxFwd =
      v.kind === 'supercar' ? 48 :
      v.kind === 'superbike' ? 45 :
      v.kind === 'chopper' ? 40 :
      v.kind === 'police' ? 38 :
      v.kind === 'shikara' ? 28 : 32;

    // Suspension sag reduces top speed slightly & squats rear on overloaded Tata Sumo
    const overloadFactor = v.kind === 'sumo' ? Math.max(0, v.passengers - 4) * 0.03 : 0;
    const accel = (v.kind === 'supercar' ? 28 : 19) * (1 - overloadFactor * 0.4);
    const drag = handbrake ? 4.8 : isBoat ? 1.45 : isHeli ? 0.9 : 1.05;

    if (throttle !== 0) v.speed += accel * throttle * dt;
    v.speed -= v.speed * drag * dt;
    v.speed = Math.max(-14, Math.min(maxFwd, v.speed));

    v.steer += (steerInput * 0.72 - v.steer) * Math.min(1, dt * 8);
    const turnScale = isHeli ? 1.5 : (v.speed / (v.kind === 'cruiser' || v.kind === 'superbike' ? 6.2 : 8.8));
    v.yaw -= turnScale * v.steer * (handbrake ? 1.65 : 1.0) * dt;

    // Lateral drift slip physics when handbraking fast
    const targetSlip = handbrake && Math.abs(v.speed) > 9 ? -v.steer * v.speed * 0.28 : 0;
    v.slipVel += (targetSlip - v.slipVel) * Math.min(1, dt * 6);

    const fx = Math.sin(v.yaw), fz = Math.cos(v.yaw);
    const rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
    const nx = v.pos.x + (fx * v.speed + rx * v.slipVel) * dt;
    const nz = v.pos.z + (fz * v.speed + rz * v.slipVel) * dt;

    if (isHeli) {
      v.pos.x = Math.max(-2500, Math.min(2500, nx));
      v.pos.z = Math.max(-2100, Math.min(2100, nz));
      v.vertSpeed += climbInput * 22 * dt;
      v.vertSpeed -= v.vertSpeed * 2.5 * dt;
      const ground = this.world.sampleTerrainHeight(v.pos.x, v.pos.z);
      v.pos.y = Math.max(ground, Math.min(240, v.pos.y + v.vertSpeed * dt));
      if (v.built.rotor) v.built.rotor.rotation.y += dt * 26;
      v.built.bodyPivot.rotation.x = v.speed * 0.008;
      v.built.bodyPivot.rotation.z = -v.steer * 0.25;
    } else {
      let collided = false;
      if (!isBoat) {
        for (const c of this.world.queryColliders(nx, nz)) {
          if (nx > c.minX - 1.2 && nx < c.maxX + 1.2 && nz > c.minZ - 1.2 && nz < c.maxZ + 1.2) {
            collided = true; break;
          }
        }
      }
      if (collided) {
        if (Math.abs(v.speed) > 9) {
          v.hp = Math.max(0, v.hp - Math.abs(v.speed) * 0.65);
          v.suspVel -= 1.8;
          this.audio.playCrash();
          this.vfx?.spawnSparks(v.pos.x + fx * 1.8, v.pos.y + 0.8, v.pos.z + fz * 1.8, 8);
          this.vfx?.spawnGlassShatter(v.pos.x + fx * 1.1, v.pos.y + 1.35, v.pos.z + fz * 1.1, 7);
          this.onImpactShake?.(0.42);
          if (Math.abs(v.speed) > 18) this.onHitstop?.(0.042);
        }
        v.speed = -v.speed * 0.3;
      } else {
        v.pos.x = Math.max(-2500, Math.min(2500, nx));
        v.pos.z = Math.max(-2100, Math.min(2100, nz));
      }

      this.stuntCooldown = Math.max(0, this.stuntCooldown - dt);
      if (!isBoat && Math.abs(v.speed) > 17 && this.stuntCooldown <= 0) {
        for (const r of this.world.stuntRamps) {
          if (Math.hypot(v.pos.x - r.x, v.pos.z - r.z) < 6.5) {
            this.stuntCooldown = 6.0;
            v.vertSpeed = 11.5;
            this.audio.playChime();
            this.onStuntBonus?.(5000);
            break;
          }
        }
      }

      if (isBoat) {
        v.pos.y = 0.05 + Math.sin(elapsed * 3.5) * 0.09;
        if (Math.abs(v.speed) > 4 && Math.random() < 0.35) {
          const w = new THREE.Mesh(this.wakeGeo, this.wakeMat);
          w.rotation.x = -Math.PI / 2;
          w.position.set(v.pos.x - fx * 3, 0.14, v.pos.z - fz * 3);
          this.smokeGroup.add(w);
          window.setTimeout(() => this.smokeGroup.remove(w), 420);
        }
      } else {
        const prevY = v.pos.y;
        const th = this.world.sampleTerrainHeight(v.pos.x, v.pos.z);
        if (v.pos.y > th + 0.1 || v.vertSpeed > 0.2) {
          v.vertSpeed -= 20 * dt;
          v.pos.y += v.vertSpeed * dt;
          if (v.pos.y <= th) {
            v.suspVel -= Math.min(2.6, Math.abs(v.vertSpeed) * 0.18);
            v.pos.y = th;
            v.vertSpeed = 0;
          }
        } else {
          v.suspVel += (th - prevY) * 14 * dt;
          v.pos.y = th;
        }
      }

      // Spring-damper suspension travel + terrain slope pitch + Tata Sumo 12-pax rear squat
      v.suspVel += (-v.suspY * 85 - v.suspVel * 11) * dt;
      v.suspY = Math.max(-0.18, Math.min(0.18, v.suspY + v.suspVel * dt));

      const fH = isBoat ? 0 : this.world.sampleTerrainHeight(v.pos.x + fx * 1.5, v.pos.z + fz * 1.5);
      const rH = isBoat ? 0 : this.world.sampleTerrainHeight(v.pos.x - fx * 1.5, v.pos.z - fz * 1.5);
      const slopePitch = Math.max(-0.28, Math.min(0.28, Math.atan2(rH - fH, 3.0)));
      const sagY = v.kind === 'sumo' ? -Math.min(0.24, (v.passengers - 1) * 0.02) : 0;
      v.built.bodyPivot.position.y = sagY + v.suspY;
      v.built.bodyPivot.rotation.x = slopePitch + sagY * 0.45 - throttle * 0.036;
      v.built.bodyPivot.rotation.z = v.kind === 'cruiser' || v.kind === 'superbike'
        ? v.steer * Math.min(0.45, Math.abs(v.speed) * 0.02)
        : v.steer * (0.045 + overloadFactor * 0.2) * Math.min(1, Math.abs(v.speed) / 14);

      if (v.kind === 'sumo' && v.passengers >= 10 && Math.abs(v.speed) > 13 && (handbrake || Math.abs(v.suspVel) > 0.45) && Math.random() < 0.35) {
        this.vfx?.spawnSparks(v.pos.x - fx * 2.1, v.pos.y + 0.25, v.pos.z - fz * 2.1, 3);
      }
    }

    if (v.built.headlightCones) {
      const lightsOn = this.world.isHeadlightsTime() && !this.world.pddBlackout;
      v.built.headlightCones.forEach(c => { c.visible = lightsOn && !v.destroyed; });
    }
    if (v.built.glassMat && v.hp < 55) {
      v.built.glassMat.roughness = 0.52;
      v.built.glassMat.opacity = 0.92;
    }

    v.mesh.rotation.y = v.yaw;
    for (let i = 0; i < v.built.wheels.length; i++) {
      v.built.wheels[i].rotation.x += v.speed * dt * 2.4;
      if (i < 2) v.built.wheels[i].rotation.y = -v.steer * 0.5;
    }

    v.built.brakeMat.emissiveIntensity = throttle < 0 || handbrake ? 2.6 : 0.25;
    if (handbrake && Math.abs(v.speed) > 10) {
      if (Math.random() < 0.24) this.audio.playDriftScreech();
      if (!isBoat && !isHeli) this.vfx?.spawnDriftSmokeAndSkid(v.pos.x, v.pos.y, v.pos.z, v.yaw);
    }

    if (v.hp < 40 && Math.random() < 0.22) {
      const s = new THREE.Mesh(this.smokeGeo, this.smokeMat);
      s.position.set(v.pos.x, v.pos.y + 1.5, v.pos.z);
      this.smokeGroup.add(s);
      window.setTimeout(() => this.smokeGroup.remove(s), 550);
    }
    if (v.hp <= 0 && !v.destroyed) {
      v.destroyed = true;
      v.speed = 0;
      this.audio.playExplosion();
      this.vfx?.spawnExplosion(v.pos.x, v.pos.y, v.pos.z);
      this.onImpactShake?.(0.6);
    }

    this.audio.updateVehicleAudio(v.speed, true, v.sirenOn, v.kind === 'cruiser', pddBlackout, elapsed);
  }

  public updateIdleVehicles(elapsed: number, activeId: number | null, focusPos: THREE.Vector3) {
    const flash = Math.sin(elapsed * 15) > 0;
    for (const v of this.vehicles) {
      const d2 = (v.pos.x - focusPos.x) ** 2 + (v.pos.z - focusPos.z) ** 2;
      v.mesh.visible = d2 < 170 * 170;
      if (v.sirenOn && v.built.lightbarRed && v.built.lightbarBlue) {
        (v.built.lightbarRed.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 3.5 : 0.2;
        (v.built.lightbarBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = flash ? 0.2 : 3.5;
      }
      if (v.id !== activeId && v.built.isBoat) {
        v.pos.y = 0.05 + Math.sin(elapsed * 2.2 + v.id) * 0.07;
      }
    }
  }
}
