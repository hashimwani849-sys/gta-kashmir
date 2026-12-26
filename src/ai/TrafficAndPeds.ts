import * as THREE from 'three';
import * as YUKA from 'yuka';
import type { KashmirMapData, VehicleKind } from '../types/game';
import type { WorldBuilder } from '../world/WorldBuilder';
import type { KashmiriHumanFactory, RiggedHumanInstance } from '../characters/KashmiriHumanFactory';
import { VehicleFactory } from '../vehicles/VehicleFactory';
import { pickSlang, formatSlang } from '../kashmir/KashmiriSlang';

interface TrafficAgent {
  yukaVeh: YUKA.Vehicle;
  mesh: THREE.Group;
  wheels: THREE.Mesh[];
}

interface PedAgent {
  rig: RiggedHumanInstance;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  panicTimer: number;
  hp: number;
}

export class TrafficAndPeds {
  private entityManager = new YUKA.EntityManager();
  public traffic: TrafficAgent[] = [];
  public peds: PedAgent[] = [];
  private adj = new Map<number, number[]>();

  constructor(
    private scene: THREE.Scene,
    private map: KashmirMapData,
    private world: WorldBuilder,
    private humans: KashmiriHumanFactory
  ) {
    for (const e of map.graph.edges) {
      if (!this.adj.has(e.a)) this.adj.set(e.a, []);
      if (!this.adj.has(e.b)) this.adj.set(e.b, []);
      this.adj.get(e.a)!.push(e.b);
      this.adj.get(e.b)!.push(e.a);
    }
    this.spawnTraffic();
    this.spawnPeds();
  }

  private spawnTraffic() {
    const nodes = this.map.graph.nodes;
    if (nodes.length < 3) return;
    const vf = new VehicleFactory(null);
    const kinds: VehicleKind[] = ['sumo', 'hatchback', 'auto', 'suv', 'sumo', 'hatchback'];
    const colors = [0xf8fafc, 0xfacc15, 0x16a34a, 0x334155, 0xe11d48, 0x2563eb];

    const count = 14;
    for (let i = 0; i < count; i++) {
      const built = vf.build(kinds[i % kinds.length], colors[i % colors.length], `JK-01 ${1040 + i}`);
      this.scene.add(built.group);

      // Build looped Yuka path over Srinagar graph
      const path = new YUKA.Path();
      path.loop = true;
      let cur = (i * 5) % nodes.length;
      let prev = -1;
      for (let step = 0; step < 8; step++) {
        const n = nodes[cur];
        path.add(new YUKA.Vector3(n.x, 0, n.z));
        const nbrs = (this.adj.get(cur) || []).filter(x => x !== prev);
        prev = cur;
        cur = nbrs.length > 0 ? nbrs[(i + step) % nbrs.length] : (cur + 1) % nodes.length;
      }

      const yv = new YUKA.Vehicle();
      const first = nodes[(i * 5) % nodes.length];
      yv.position.set(first.x, 0, first.z);
      yv.maxSpeed = 10 + (i % 4) * 2.2;
      yv.steering.add(new YUKA.FollowPathBehavior(path, 8));
      this.entityManager.add(yv);

      this.traffic.push({ yukaVeh: yv, mesh: built.group, wheels: built.wheels });
    }
  }

  private spawnPeds() {
    // 14 diverse rigged animated Kashmiri pedestrians spread cleanly along Lal Chowk & Residency Rd sidewalks
    const sidewalkSpots: [number, number][] = [
      [-32, 232], [-32, 268], [32, 224], [32, 278], [-18, 212], [22, 210], [-14, 294], [24, 296],
      [68, 232], [115, 228], [-68, 236], [-115, 286], [190, 228], [260, 230],
    ];
    for (let i = 0; i < sidewalkSpots.length; i++) {
      const rig = this.humans.spawnHuman(i + 1);
      const [x, z] = sidewalkSpots[i];
      const yaw = (i * 0.95) % (Math.PI * 2);
      rig.group.position.set(x, this.world.sampleTerrainHeight(x, z), z);
      rig.group.rotation.y = yaw;
      rig.setAnim('walk');
      this.scene.add(rig.group);

      this.peds.push({
        rig, x, z, vx: Math.sin(yaw) * 1.4, vz: Math.cos(yaw) * 1.4,
        yaw, panicTimer: 0, hp: 70,
      });
    }
  }

  public triggerPanic(x: number, z: number, radius = 48, showEnglish = true, onBark?: (msg: string) => void) {
    let barked = false;
    for (const p of this.peds) {
      const dx = p.x - x, dz = p.z - z;
      const d = Math.hypot(dx, dz);
      if (d < radius && d > 0.1) {
        p.panicTimer = 6.0;
        p.vx = (dx / d) * 5.8;
        p.vz = (dz / d) * 5.8;
        p.yaw = Math.atan2(p.vx, p.vz);
        p.rig.setAnim('run');
        if (!barked && onBark) {
          barked = true;
          onBark(formatSlang(pickSlang('traffic'), showEnglish));
        }
      }
    }
  }

  public hitCheck(origin: THREE.Vector3, dir: THREE.Vector3, range: number, damage: number): boolean {
    let hitAny = false;
    for (const p of this.peds) {
      if (p.hp <= 0) continue;
      const toPed = new THREE.Vector3(p.x - origin.x, 1.1 - origin.y, p.z - origin.z);
      const proj = toPed.dot(dir);
      if (proj > 0 && proj < range) {
        const perp = toPed.clone().addScaledVector(dir, -proj).length();
        if (perp < 0.9) { p.hp -= damage; hitAny = true; }
      }
    }
    if (hitAny) this.triggerPanic(origin.x, origin.z, 55);
    return hitAny;
  }

  public update(dt: number, elapsed: number, playerPos: THREE.Vector3, winterMode: boolean) {
    this.entityManager.update(dt);

    for (const t of this.traffic) {
      const p = t.yukaVeh.position;
      const nearPlayer = Math.hypot(p.x - playerPos.x, p.z - playerPos.z) < 7.5;
      if (nearPlayer) {
        t.yukaVeh.velocity.set(0, 0, 0);
      }
      const py = this.world.sampleTerrainHeight(p.x, p.z);
      t.mesh.position.set(p.x, py, p.z);
      if (t.yukaVeh.velocity.squaredLength() > 0.2) {
        t.mesh.rotation.y = Math.atan2(t.yukaVeh.velocity.x, t.yukaVeh.velocity.z);
        for (const w of t.wheels) w.rotation.x += dt * 7.5;
      }
      t.mesh.visible = (p.x - playerPos.x) ** 2 + (p.z - playerPos.z) ** 2 < 110 * 110;
    }

    for (const p of this.peds) {
      if (p.hp <= 0) {
        p.rig.group.visible = false;
        continue;
      }
      if (p.panicTimer > 0) {
        p.panicTimer -= dt;
        if (p.panicTimer <= 0) {
          p.vx *= 0.28; p.vz *= 0.28;
          p.rig.setAnim('walk');
        }
      }
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      if (Math.abs(p.x) > 950 || Math.abs(p.z - 250) > 850) {
        p.vx = -p.vx; p.vz = -p.vz;
        p.yaw = Math.atan2(p.vx, p.vz);
      }
      const py = this.world.sampleTerrainHeight(p.x, p.z);
      p.rig.group.position.set(p.x, py, p.z);
      p.rig.group.rotation.y = p.yaw;
      p.rig.group.visible = (p.x - playerPos.x) ** 2 + (p.z - playerPos.z) ** 2 < 80 * 80;
      if (p.rig.group.visible) p.rig.updateVisuals(dt, elapsed, false, winterMode);
    }
  }
}
