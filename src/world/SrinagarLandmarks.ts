import * as THREE from 'three';
import type { SeasonMode } from '../types/game';
import type { WorldBuilder } from './WorldBuilder';

/**
 * Handcrafted Srinagar & Gulmarg Landmarks + Wildlife:
 * Seven Jhelum Bridges, Jamia Masjid, Khanqah-e-Moula, Hazratbal, Tulip Garden,
 * SP College, Polo View, Eidgah, Kashmir University, Foreshore Road,
 * Gulmarg Gondola Ropeway, Flocking Pigeons, and Dal Lake Fish.
 */
export class SrinagarLandmarks {
  private tulipGroup = new THREE.Group();
  private gondolaCabin!: THREE.Group;
  private pigeons!: THREE.InstancedMesh;
  private fish!: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();

  constructor(private scene: THREE.Scene, private world: WorldBuilder) {
    this.buildSevenBridges();
    this.buildJamiaMasjid();
    this.buildKhanqahAndHazratbal();
    this.buildCivicAndCampusSites();
    this.buildTulipGarden();
    this.buildGulmargRopeway();
    this.buildPigeonsAndFish();
  }

  private buildSevenBridges() {
    // Historic Jhelum Seven Bridges + Abdullah/Zero span
    const stone = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.85 });
    const deck = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78 });
    const rail = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 });
    const spans: [number, string][] = [
      [-900, 'Safa Kadal'], [-740, 'Nawa Kadal'], [-580, 'Aali Kadal'],
      [-420, 'Zaina Kadal'], [-120, 'Fateh Kadal'], [40, 'Habba Kadal'], [210, 'Amira Kadal'],
    ];
    for (const [bx] of spans) {
      const g = new THREE.Group();
      g.position.set(bx, 0, 620);
      const roadDeck = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.8, 92), deck);
      roadDeck.position.y = 1.6;
      const archL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.1, 92), rail);
      archL.position.set(-5.5, 2.4, 0);
      const archR = archL.clone();
      archR.position.x = 5.5;
      const p1 = new THREE.Mesh(new THREE.BoxGeometry(9.5, 3.0, 2.4), stone);
      p1.position.set(0, 0.2, -24);
      const p2 = p1.clone();
      p2.position.z = 24;
      g.add(roadDeck, archL, archR, p1, p2);
      this.scene.add(g);
    }
  }

  private buildJamiaMasjid() {
    // Old City Jamia Masjid (-420, -480): brick quadrangle + 4 tiered Kashmiri pagoda minarets
    const g = new THREE.Group();
    g.position.set(-420, 0, -480);
    const brick = new THREE.MeshStandardMaterial({ color: 0x7c3f34, roughness: 0.86 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.8 });
    const green = new THREE.MeshStandardMaterial({ color: 0x1e6b4a, roughness: 0.48, metalness: 0.3 });

    for (const [wx, wz, ww, wd] of [[0, -28, 62, 6], [0, 28, 62, 6], [-28, 0, 6, 56], [28, 0, 6, 56]]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, 7.2, wd), brick);
      wall.position.set(wx, 3.6, wz);
      g.add(wall);
    }
    for (const [mx, mz] of [[0, -28], [0, 28], [-28, 0], [28, 0]]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(8, 12, 8), wood);
      base.position.set(mx, 6, mz);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(6.5, 5.2, 4), green);
      roof.rotation.y = Math.PI / 4;
      roof.position.set(mx, 14.5, mz);
      g.add(base, roof);
    }
    this.scene.add(g);
  }

  private buildKhanqahAndHazratbal() {
    // Khanqah-e-Moula (-560, 560) along Jhelum
    const kh = new THREE.Group();
    kh.position.set(-560, 0, 555);
    const timber = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.8 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xe5a93c, metalness: 0.82, roughness: 0.25 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(20, 11, 20), timber);
    body.position.y = 5.5;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(15.5, 5.5, 4), new THREE.MeshStandardMaterial({ color: 0x3f4a3c, roughness: 0.6 }));
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 13.7;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(1.4, 9.5, 8), gold);
    spire.position.y = 20.5;
    kh.add(body, roof, spire);
    this.scene.add(kh);

    // Hazratbal Shrine (980, -1080) on Dal Lake northern shore
    const hz = new THREE.Group();
    hz.position.set(980, 0, -1080);
    const marble = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.35 });
    const hall = new THREE.Mesh(new THREE.BoxGeometry(26, 10, 22), marble);
    hall.position.y = 5;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(7.2, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), marble);
    dome.position.y = 10;
    const minar = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.7, 26, 12), marble);
    minar.position.set(14, 13, 8);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(1.8, 3.4, 10), gold);
    cap.position.set(14, 27.6, 8);
    hz.add(hall, dome, minar, cap);
    this.scene.add(hz);
  }

  private buildCivicAndCampusSites() {
    const brick = new THREE.MeshStandardMaterial({ color: 0x8b4536, roughness: 0.85 });
    const roofM = new THREE.MeshStandardMaterial({ color: 0x1e6b4a, roughness: 0.5 });
    const archM = new THREE.MeshStandardMaterial({ color: 0xd6cbb8, roughness: 0.72 });

    // SP College (350, 390) + Eidgah (-740, -680) + University of Kashmir Gate (780, -1020)
    const sites: [number, number, number, number][] = [
      [350, 390, 28, 16],
      [-740, -680, 32, 18],
      [780, -1020, 26, 14],
    ];
    for (const [sx, sz, sw, sd] of sites) {
      const b = new THREE.Group();
      b.position.set(sx, 0, sz);
      const walls = new THREE.Mesh(new THREE.BoxGeometry(sw, 9, sd), brick);
      walls.position.y = 4.5;
      const r = new THREE.Mesh(new THREE.ConeGeometry(Math.max(sw, sd) * 0.7, 3.2, 4), roofM);
      r.rotation.y = Math.PI / 4;
      r.scale.set(sw / Math.max(sw, sd), 1, sd / Math.max(sw, sd));
      r.position.y = 10.6;
      b.add(walls, r);
      this.scene.add(b);
    }

    // Polo View Pedestrian Heritage Promenade (120, 190)
    const polo = new THREE.Group();
    polo.position.set(120, 0, 190);
    const paving = new THREE.Mesh(new THREE.BoxGeometry(68, 0.18, 9), archM);
    paving.position.y = 0.09;
    polo.add(paving);
    for (let px = -28; px <= 28; px += 14) {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(1.1, 4.5, 8.6), brick);
      arch.position.set(px, 2.25, 0);
      polo.add(arch);
    }
    this.scene.add(polo);

    // Foreshore Road Strip connecting Boulevard north past Hazratbal (970, -820..-1150)
    const fore = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.18, 360), new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.78 }));
    fore.position.set(970, 0.12, -980);
    this.scene.add(fore);
  }

  private buildTulipGarden() {
    // Indira Gandhi Memorial Tulip Garden at Zabarwan foothills (1540, -280)
    this.tulipGroup.position.set(1540, this.world.sampleTerrainHeight(1540, -280), -280);
    const rowCols = [0xdc2626, 0xf59e0b, 0xec4899, 0xfacc15, 0xf97316, 0xffffff];
    rowCols.forEach((col, i) => {
      const bed = new THREE.Mesh(
        new THREE.BoxGeometry(42, 0.55, 5.2),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.72 })
      );
      bed.position.set(0, 0.3 + i * 0.25, -22 + i * 8.5);
      this.tulipGroup.add(bed);
    });
    this.scene.add(this.tulipGroup);
  }

  private buildGulmargRopeway() {
    // Gulmarg Gondola Ropeway above Gulmarg Snow Ridge (1620,-1560 -> 1780,-1720)
    const steel = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.7, roughness: 0.35 });
    const y1 = this.world.sampleTerrainHeight(1610, -1550);
    const y2 = this.world.sampleTerrainHeight(1780, -1720);
    for (const [px, py, pz] of [[1610, y1, -1550], [1780, y2, -1720]]) {
      const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.85, 22, 8), steel);
      pylon.position.set(px, py + 11, pz);
      const crossbar = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.6, 0.8), steel);
      crossbar.position.set(px, py + 21.5, pz);
      this.scene.add(pylon, crossbar);
    }

    const start = new THREE.Vector3(1610, y1 + 21.5, -1550);
    const end = new THREE.Vector3(1780, y2 + 21.5, -1720);
    const cableGeo = new THREE.BufferGeometry().setFromPoints([start, end]);
    this.scene.add(new THREE.Line(cableGeo, new THREE.LineBasicMaterial({ color: 0x1e293b })));

    this.gondolaCabin = new THREE.Group();
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 2.4), new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.4 }));
    const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.2, 6), steel);
    hanger.position.y = 2.0;
    this.gondolaCabin.add(cabin, hanger);
    this.gondolaCabin.position.copy(start).lerp(end, 0.45);
    this.gondolaCabin.position.y -= 2.8;
    this.scene.add(this.gondolaCabin);
  }

  private buildPigeonsAndFish() {
    // 22 Flocking Pigeons around Ghanta Ghar & Jamia Masjid
    const pGeo = new THREE.ConeGeometry(0.22, 0.55, 4);
    pGeo.rotateX(Math.PI / 2);
    this.pigeons = new THREE.InstancedMesh(pGeo, new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 }), 22);
    this.scene.add(this.pigeons);

    // 18 Dal Lake Fish swimming just beneath surface
    const fGeo = new THREE.ConeGeometry(0.18, 0.7, 5);
    fGeo.rotateX(Math.PI / 2);
    this.fish = new THREE.InstancedMesh(fGeo, new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35 }), 18);
    this.scene.add(this.fish);
  }

  public update(elapsed: number, season: SeasonMode) {
    this.tulipGroup.visible = season === 'spring' || season === 'summer';
    this.tulipGroup.scale.y = season === 'spring' ? 1.25 : 0.75;

    if (this.gondolaCabin) {
      const t = 0.5 + 0.42 * Math.sin(elapsed * 0.28);
      const y1 = this.world.sampleTerrainHeight(1610, -1550) + 18.6;
      const y2 = this.world.sampleTerrainHeight(1780, -1720) + 18.6;
      this.gondolaCabin.position.set(1610 + 170 * t, y1 + (y2 - y1) * t, -1550 - 170 * t);
    }

    const gh = this.world.map.pois.find(p => p.id === 'ghanta_ghar') || { x: 0, z: 260 };
    for (let i = 0; i < 22; i++) {
      const a = elapsed * (0.9 + (i % 3) * 0.2) + i * 0.6;
      const r = 12 + (i % 5) * 4.2;
      this.dummy.position.set(gh.x + Math.cos(a) * r, 8 + Math.sin(elapsed * 2 + i) * 1.4, gh.z + Math.sin(a) * r);
      this.dummy.rotation.set(0, -a, 0);
      this.dummy.updateMatrix();
      this.pigeons.setMatrixAt(i, this.dummy.matrix);
    }
    this.pigeons.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < 18; i++) {
      const a = elapsed * 0.45 + i * 0.9;
      const cx = 1440 + (i % 4) * 45, cz = -700 - Math.floor(i / 4) * 35;
      this.dummy.position.set(cx + Math.cos(a) * 9, -0.05 + Math.sin(elapsed * 3 + i) * 0.08, cz + Math.sin(a) * 9);
      this.dummy.rotation.set(0, -a, 0);
      this.dummy.updateMatrix();
      this.fish.setMatrixAt(i, this.dummy.matrix);
    }
    this.fish.instanceMatrix.needsUpdate = true;
  }
}
