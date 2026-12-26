import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import type { GraphicsQuality, KashmirHeightmap, KashmirMapData, WeatherMode } from '../types/game';

(THREE.BufferGeometry.prototype as unknown as { computeBoundsTree: unknown }).computeBoundsTree = computeBoundsTree;
(THREE.BufferGeometry.prototype as unknown as { disposeBoundsTree: unknown }).disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;

export interface BuildingCollider {
  minX: number; maxX: number; minZ: number; maxZ: number; height: number;
}

export interface StuntJumpRamp {
  id: number;
  x: number;
  z: number;
  yaw: number;
}

export class WorldBuilder {
  public colliders: BuildingCollider[] = [];
  private colliderGrid = new Map<string, BuildingCollider[]>();
  private readonly GRID_CELL = 60;
  public stuntRamps: StuntJumpRamp[] = [];
  public waterMaterial!: THREE.ShaderMaterial;
  public sunLight!: THREE.DirectionalLight;
  public hemiLight!: THREE.HemisphereLight;
  public ambientLight!: THREE.AmbientLight;
  public streetBulbMat!: THREE.MeshStandardMaterial;
  public signMat!: THREE.MeshStandardMaterial;
  public weatherPoints!: THREE.Points;
  private roadMat!: THREE.MeshStandardMaterial;
  private chinarLeaves!: THREE.Points;
  public envTexture: THREE.Texture | null = null;
  private weatherMode: WeatherMode = 'clear';
  private timeOfDay = 15.5;
  public pddBlackout = false;

  constructor(
    public scene: THREE.Scene,
    private renderer: THREE.WebGLRenderer,
    public map: KashmirMapData,
    public heightmap: KashmirHeightmap
  ) {}

  public sampleTerrainHeight(x: number, z: number): number {
    const { gridSize, halfWidth, halfDepth, heights } = this.heightmap;
    const u = Math.max(0, Math.min(1, (x + halfWidth) / (2 * halfWidth)));
    const v = Math.max(0, Math.min(1, (z + halfDepth) / (2 * halfDepth)));
    const fx = u * (gridSize - 1);
    const fz = v * (gridSize - 1);
    const x0 = Math.floor(fx), z0 = Math.floor(fz);
    const x1 = Math.min(gridSize - 1, x0 + 1), z1 = Math.min(gridSize - 1, z0 + 1);
    const tx = fx - x0, tz = fz - z0;
    const h00 = heights[z0 * gridSize + x0] ?? 0;
    const h10 = heights[z0 * gridSize + x1] ?? 0;
    const h01 = heights[z1 * gridSize + x0] ?? 0;
    const h11 = heights[z1 * gridSize + x1] ?? 0;
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }

  private isValidWaterPoly(w: { name: string; poly: [number, number][] }): boolean {
    if (w.poly.length < 3) return false;
    // Never flood Lal Chowk (0, 260) or MA Road city center if an OSM marsh/relation wraps it
    if (this.pointInPoly(0, 260, w.poly) || this.pointInPoly(-200, 10, w.poly)) return false;
    let cx = 0, cz = 0;
    for (const [x, z] of w.poly) { cx += x; cz += z; }
    cx /= w.poly.length; cz /= w.poly.length;
    return w.name.includes('Dal') || w.name.includes('Jhelum') || cx > 900 || (cz > 480 && cz < 860);
  }

  public isWaterAt(x: number, z: number): boolean {
    for (const w of this.map.water) {
      if (this.isValidWaterPoly(w) && this.pointInPoly(x, z, w.poly)) return true;
    }
    return false;
  }

  private pointInPoly(x: number, z: number, poly: [number, number][]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], zi = poly[i][1];
      const xj = poly[j][0], zj = poly[j][1];
      const hit = (zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-6) + xi;
      if (hit) inside = !inside;
    }
    return inside;
  }

  public queryColliders(x: number, z: number): BuildingCollider[] {
    return this.colliderGrid.get(`${Math.floor(x / this.GRID_CELL)},${Math.floor(z / this.GRID_CELL)}`) || [];
  }

  private makeCanvasTex(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, w = 512, h = 512, repeat = 1): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d')!, w, h);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  public async buildAll() {
    this.setupLightingAndHDRI();
    this.buildTerrain();
    this.buildWater();
    this.buildRoads();
    this.buildBuildings();
    this.buildLandmarks();
    this.buildStreetlightsAndChinarTrees();
    this.buildStuntRamps();
    this.buildWeatherParticles();
  }

  private setupLightingAndHDRI() {
    this.scene.fog = new THREE.FogExp2(0x9bb5cc, 0.00042);
    this.ambientLight = new THREE.AmbientLight(0xdce7f5, 0.55);
    this.hemiLight = new THREE.HemisphereLight(0xaad2ff, 0x45523b, 0.78);
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
    this.sunLight.position.set(550, 720, 420);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    const d = 480;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.far = 2000;
    this.scene.add(this.ambientLight, this.hemiLight, this.sunLight);

    // Load real Poly Haven mountain HDRI via PMREMGenerator
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    new RGBELoader().load(
      './assets/textures/kashmir_mountain.hdr',
      (hdr) => {
        const env = pmrem.fromEquirectangular(hdr).texture;
        this.envTexture = env;
        this.scene.environment = env;
        this.scene.background = env;
        hdr.dispose();
        pmrem.dispose();
      },
      undefined,
      () => { pmrem.dispose(); }
    );
    this.applyTimeAndWeather();
  }

  private buildTerrain() {
    const { gridSize, halfWidth, halfDepth, heights } = this.heightmap;
    const geo = new THREE.PlaneGeometry(halfWidth * 2, halfDepth * 2, gridSize - 1, gridSize - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = heights[i] ?? 0;
      const inCity = (Math.abs(x) < 1200 && Math.abs(z) < 1100) || (x >= 950 && x <= 1950 && z <= -80 && z >= -1350);
      const inWater = this.isWaterAt(x, z) && h < 6;
      const finalY = inWater ? -0.8 : inCity ? 0.02 : Math.max(0.02, h);
      pos.setY(i, finalY);
      if (h > 22 || (x > 1280 && z < -1250)) {
        colors[i * 3] = 0.95; colors[i * 3 + 1] = 0.97; colors[i * 3 + 2] = 1.0;
      } else if (finalY < 6) {
        colors[i * 3] = 0.36; colors[i * 3 + 1] = 0.45; colors[i * 3 + 2] = 0.28;
      } else {
        const t = Math.min(1, (finalY - 6) / 16);
        colors[i * 3] = 0.36 + t * 0.2; colors[i * 3 + 1] = 0.45 - t * 0.04; colors[i * 3 + 2] = 0.28 + t * 0.14;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    (geo as unknown as { computeBoundsTree: () => void }).computeBoundsTree?.();

    const groundTex = this.makeCanvasTex((ctx, w, h) => {
      ctx.fillStyle = '#9aa88c';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 3200; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
        ctx.fillRect((i * 73) % w, (i * 139) % h, 2, 2);
      }
    }, 256, 256, 40);

    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, map: groundTex, roughness: 0.92 }));
    mesh.receiveShadow = true;
    this.scene.add(mesh);
  }

  private buildWater() {
    this.waterMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSkyColor: { value: new THREE.Color(0x6fb1e8) },
        uDeepColor: { value: new THREE.Color(0x0b3948) },
      },
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        void main() {
          vec3 p = position;
          p.y += sin(p.x * 0.08 + uTime * 1.4) * 0.1 + cos(p.z * 0.09 + uTime * 1.1) * 0.1;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSkyColor;
        uniform vec3 uDeepColor;
        varying vec3 vWorldPos;
        void main() {
          float rip = sin(vWorldPos.x * 0.34 + uTime * 2.1) * cos(vWorldPos.z * 0.31 - uTime * 1.6);
          float fres = 0.28 + 0.22 * (0.5 + 0.5 * rip);
          gl_FragColor = vec4(mix(uDeepColor, uSkyColor, fres), 0.91);
        }
      `,
      transparent: true,
    });

    const geoms: THREE.BufferGeometry[] = [];
    for (const w of this.map.water) {
      if (!this.isValidWaterPoly(w)) continue;
      const shape = new THREE.Shape();
      shape.moveTo(w.poly[0][0], -w.poly[0][1]);
      for (let i = 1; i < w.poly.length; i++) shape.lineTo(w.poly[i][0], -w.poly[i][1]);
      shape.closePath();
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(-Math.PI / 2);
      geoms.push(g.toNonIndexed());
    }
    if (geoms.length > 0) {
      const m = mergeGeometries(geoms, false);
      if (m) {
        const waterMesh = new THREE.Mesh(m, this.waterMaterial);
        waterMesh.position.y = -0.15;
        this.scene.add(waterMesh);
      }
    }
  }

  private buildRoads() {
    const roadGeoms: THREE.BufferGeometry[] = [];
    const stripeGeoms: THREE.BufferGeometry[] = [];
    for (const r of this.map.roads) {
      const width = r.type === 'primary' || r.type === 'trunk' ? 12.2 : r.type === 'secondary' ? 9.6 : 7.0;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [x1, z1] = r.pts[i], [x2, z2] = r.pts[i + 1];
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 1.0) continue;
        const ang = Math.atan2(dx, dz);
        const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;

        const g = new THREE.BoxGeometry(width, 0.24, len + 1.2);
        g.rotateY(ang);
        g.translate(mx, 0.24, mz);
        roadGeoms.push(g.toNonIndexed());

        if (width >= 9 && len > 8) {
          const sg = new THREE.BoxGeometry(0.28, 0.26, len * 0.72);
          sg.rotateY(ang);
          sg.translate(mx, 0.26, mz);
          stripeGeoms.push(sg.toNonIndexed());
        }
      }
    }

    const asphaltLoader = new THREE.TextureLoader();
    const asphaltTex = asphaltLoader.load('./assets/textures/asphalt_diffuse.jpg');
    asphaltTex.wrapS = asphaltTex.wrapT = THREE.RepeatWrapping;
    asphaltTex.repeat.set(18, 18);
    asphaltTex.colorSpace = THREE.SRGBColorSpace;
    this.roadMat = new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.78, metalness: 0.08 });

    if (roadGeoms.length > 0) {
      const m = mergeGeometries(roadGeoms, false);
      if (m) {
        const mesh = new THREE.Mesh(m, this.roadMat);
        mesh.receiveShadow = true;
        this.scene.add(mesh);
      }
    }
    if (stripeGeoms.length > 0) {
      const sm = mergeGeometries(stripeGeoms, false);
      if (sm) this.scene.add(new THREE.Mesh(sm, new THREE.MeshBasicMaterial({ color: 0xfacc15 })));
    }
  }

  private buildBuildings() {
    const wallGeoms: THREE.BufferGeometry[] = [];
    const roofBuckets: Record<string, THREE.BufferGeometry[]> = { pitched_green: [], pitched_red: [], pitched_silver: [] };
    const signGeoms: THREE.BufferGeometry[] = [];
    const winGeoms: THREE.BufferGeometry[] = [];

    for (const b of this.map.buildings) {
      if (b.poly.length < 3) continue;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [px, pz] of b.poly) {
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
      }
      const w = Math.max(5, Math.min(46, maxX - minX));
      const d = Math.max(5, Math.min(46, maxZ - minZ));
      const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      const h = Math.max(5, Math.min(26, b.height || 9));
      if (cx > 1020 && cz < -170 && cz > -1450) continue;

      const col: BuildingCollider = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2, height: h };
      this.colliders.push(col);
      for (let gx = Math.floor(col.minX / this.GRID_CELL); gx <= Math.floor(col.maxX / this.GRID_CELL); gx++) {
        for (let gz = Math.floor(col.minZ / this.GRID_CELL); gz <= Math.floor(col.maxZ / this.GRID_CELL); gz++) {
          const k = `${gx},${gz}`;
          let arr = this.colliderGrid.get(k);
          if (!arr) { arr = []; this.colliderGrid.set(k, arr); }
          arr.push(col);
        }
      }

      const bg = new THREE.BoxGeometry(w, h, d);
      bg.translate(cx, h / 2, cz);
      wallGeoms.push(bg.toNonIndexed());

      const rg = new THREE.ConeGeometry(Math.max(w, d) * 0.72, 2.8, 4);
      rg.rotateY(Math.PI / 4);
      rg.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
      rg.translate(cx, h + 1.4, cz);
      (roofBuckets[b.roof] || roofBuckets.pitched_green).push(rg.toNonIndexed());

      // Pinjrakari wood window lattice strip
      if (winGeoms.length < 600) {
        const wg = new THREE.PlaneGeometry(w * 0.68, h * 0.48);
        wg.translate(cx, h * 0.62, cz + d / 2 + 0.06);
        winGeoms.push(wg.toNonIndexed());
      }

      if (signGeoms.length < 360 && (w > 7 || d > 7)) {
        const sg = new THREE.PlaneGeometry(Math.min(w * 0.72, 7.2), 1.6);
        sg.translate(cx, 3.1, cz + d / 2 + 0.09);
        signGeoms.push(sg.toNonIndexed());
      }
    }

    const bLoader = new THREE.TextureLoader();
    const wallTex = bLoader.load('./assets/textures/brick_diffuse.jpg');
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
    wallTex.repeat.set(2, 2);
    wallTex.colorSpace = THREE.SRGBColorSpace;

    if (wallGeoms.length > 0) {
      const m = mergeGeometries(wallGeoms, false);
      if (m) {
        const mesh = new THREE.Mesh(m, new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85 }));
        mesh.castShadow = true; mesh.receiveShadow = true;
        this.scene.add(mesh);
      }
    }

    const roofTex = bLoader.load('./assets/textures/roof_metal_diffuse.jpg');
    roofTex.wrapS = roofTex.wrapT = THREE.RepeatWrapping;
    roofTex.repeat.set(2, 2);
    roofTex.colorSpace = THREE.SRGBColorSpace;
    const roofColors: Record<string, number> = { pitched_green: 0x1e6b4a, pitched_red: 0x8b2f28, pitched_silver: 0x8d99ae };
    for (const [key, list] of Object.entries(roofBuckets)) {
      if (list.length === 0) continue;
      const m = mergeGeometries(list, false);
      if (m) this.scene.add(new THREE.Mesh(m, new THREE.MeshStandardMaterial({ color: roofColors[key], map: roofTex, roughness: 0.42, metalness: 0.52 })));
    }

    // Carved Pinjrakari wood window texture
    const winTex = this.makeCanvasTex((ctx, w, h) => {
      ctx.fillStyle = '#3e2723';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1e293b';
      for (let x = 16; x < w - 16; x += 64) {
        ctx.fillRect(x, 16, 44, h - 32);
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 3;
        ctx.strokeRect(x, 16, 44, h - 32);
      }
    }, 256, 128, 1);
    if (winGeoms.length > 0) {
      const wm = mergeGeometries(winGeoms, false);
      if (wm) this.scene.add(new THREE.Mesh(wm, new THREE.MeshStandardMaterial({ map: winTex, roughness: 0.5 })));
    }

    // Urdu + English Kashmiri shopfront signs + Meme billboards
    const signTex = this.makeCanvasTex((ctx, w, h) => {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, w, h);
      const shops = [
        ['CHINAR CARPETS & SHAWLS', 'چنار قالین', '#991b1b', '#fde68a'],
        ['KANDUR LAVASA & KAHWA', 'تازہ لواسا', '#065f46', '#fef3c7'],
        ['KASHMIR CUSTOMS GARAGE', 'کشمیر کسٹمز', '#1e3a8a', '#bae6fd'],
        ['AMMU-NATION SRINAGAR', 'اسلحہ خانہ', '#3f3f46', '#facc15'],
      ];
      shops.forEach(([en, ur, bg, fg], i) => {
        const y0 = i * (h / 4) + 4;
        ctx.fillStyle = bg;
        ctx.fillRect(6, y0, w - 12, h / 4 - 8);
        ctx.fillStyle = fg;
        ctx.font = 'bold 26px Arial';
        ctx.fillText(en, 18, y0 + 44);
        ctx.font = '20px Arial';
        ctx.fillText(ur, 18, y0 + 78);
      });
    }, 512, 512, 1);
    this.signMat = new THREE.MeshStandardMaterial({ map: signTex, emissive: 0xffe4b5, emissiveMap: signTex, emissiveIntensity: 0.55 });
    if (signGeoms.length > 0) {
      const sm = mergeGeometries(signGeoms, false);
      if (sm) this.scene.add(new THREE.Mesh(sm, this.signMat));
    }
  }

  private buildLandmarks() {
    // Ghanta Ghar Clock Tower at Lal Chowk
    const gh = this.map.pois.find(p => p.id === 'ghanta_ghar') || { x: 0, z: 260 };
    const tower = new THREE.Group();
    tower.position.set(gh.x, 0, gh.z);
    const stone = new THREE.MeshStandardMaterial({ color: 0x8d7b68, roughness: 0.8 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xebe3d5, roughness: 0.65 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(8.2, 3.8, 8.2), stone);
    base.position.y = 1.9;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(5.2, 16.5, 5.2), cream);
    shaft.position.y = 12;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(4.6, 5.6, 4), new THREE.MeshStandardMaterial({ color: 0x1e6b4a, metalness: 0.5, roughness: 0.4 }));
    spire.rotation.y = Math.PI / 4;
    spire.position.y = 23;

    const clockTex = this.makeCanvasTex((ctx, w, h) => {
      ctx.fillStyle = '#faf5e8'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#3f2e21'; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.42, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#111827'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(w / 2, h / 2); ctx.lineTo(w / 2, h * 0.22); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(w / 2, h / 2); ctx.lineTo(w * 0.72, h / 2); ctx.stroke();
    }, 256, 256, 1);
    const clockMat = new THREE.MeshStandardMaterial({ map: clockTex, emissive: 0xfff3d1, emissiveIntensity: 0.4 });
    for (let s = 0; s < 4; s++) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), clockMat);
      f.position.y = 16.8;
      const a = (s * Math.PI) / 2;
      f.position.x = Math.sin(a) * 2.66; f.position.z = Math.cos(a) * 2.66; f.rotation.y = a;
      tower.add(f);
    }
    tower.add(base, shaft, spire);
    this.scene.add(tower);

    // Zero Bridge
    const zb = this.map.pois.find(p => p.id === 'zero_bridge') || { x: -255, z: 620 };
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(16, 1.3, 98), new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.85 }));
    bridge.position.set(zb.x, 1.4, zb.z);
    this.scene.add(bridge);

    // Dal Lake Houseboats (Instanced)
    const hbInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(6.8, 3.6, 23),
      new THREE.MeshStandardMaterial({ color: 0x7c4a27, roughness: 0.7 }),
      12
    );
    const d = new THREE.Object3D();
    for (let i = 0; i < 12; i++) {
      d.position.set(1065 + (i % 3) * 48, 1.8, -260 - i * 82);
      d.rotation.y = i % 2 === 0 ? 0.12 : -0.08;
      d.updateMatrix();
      hbInst.setMatrixAt(i, d.matrix);
    }
    this.scene.add(hbInst);
  }

  private buildStreetlightsAndChinarTrees() {
    const polePts: [number, number][] = [];
    for (let i = 0; i < this.map.roads.length; i += 2) {
      const r = this.map.roads[i];
      if (r.pts.length > 1) {
        const p = r.pts[Math.floor(r.pts.length / 2)];
        polePts.push([p[0] + 6, p[1] + 2]);
      }
      if (polePts.length >= 150) break;
    }
    if (polePts.length > 0) {
      const poles = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.14, 0.18, 6.5, 6),
        new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6 }),
        polePts.length
      );
      this.streetBulbMat = new THREE.MeshStandardMaterial({ color: 0xffedd5, emissive: 0xffb74d, emissiveIntensity: 1.8 });
      const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 6, 6), this.streetBulbMat, polePts.length);
      const d = new THREE.Object3D();
      polePts.forEach(([x, z], i) => {
        d.position.set(x, 3.25, z); d.updateMatrix(); poles.setMatrixAt(i, d.matrix);
        d.position.set(x, 6.5, z); d.updateMatrix(); bulbs.setMatrixAt(i, d.matrix);
      });
      this.scene.add(poles, bulbs);
    } else {
      this.streetBulbMat = new THREE.MeshStandardMaterial({ emissive: 0xffb74d });
    }

    // Layered Alpha-Cutout Chinar Trees (NOT green balls!)
    const leafTex = this.makeCanvasTex((ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const cols = ['#d97706', '#ea580c', '#b91c1c', '#65a30d', '#f59e0b'];
      for (let i = 0; i < 120; i++) {
        const cx = 40 + ((i * 89) % (w - 80)), cy = 40 + ((i * 137) % (h - 80));
        if ((cx - w / 2) ** 2 + (cy - h / 2) ** 2 > (w * 0.44) ** 2) continue;
        ctx.fillStyle = cols[i % cols.length];
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = (k * Math.PI) / 5;
          const r = k % 2 === 0 ? 18 : 8;
          const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r;
          if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
    }, 256, 256, 1);

    const treeCount = 130;
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.32, 0.56, 5.4, 7), new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.92 }), treeCount);
    const leafMat = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8 });
    const cardA = new THREE.InstancedMesh(new THREE.PlaneGeometry(7.2, 6.8), leafMat, treeCount);
    const cardB = new THREE.InstancedMesh(new THREE.PlaneGeometry(7.2, 6.8), leafMat, treeCount);
    const d = new THREE.Object3D();
    for (let i = 0; i < treeCount; i++) {
      const ang = i * 2.39996, rad = 62 + (i % 42) * 28;
      const tx = Math.cos(ang) * rad, tz = Math.sin(ang) * rad;
      const ty = this.sampleTerrainHeight(tx, tz);
      d.position.set(tx, ty + 2.7, tz); d.rotation.set(0, 0, 0); d.updateMatrix(); trunks.setMatrixAt(i, d.matrix);
      d.position.set(tx, ty + 6.8, tz); d.rotation.set(0, i * 0.7, 0); d.updateMatrix(); cardA.setMatrixAt(i, d.matrix);
      d.rotation.set(0, i * 0.7 + Math.PI / 2, 0); d.updateMatrix(); cardB.setMatrixAt(i, d.matrix);
    }
    this.scene.add(trunks, cardA, cardB);
  }

  private buildStuntRamps() {
    const rampGeo = new THREE.BoxGeometry(5.5, 0.5, 11);
    const rampMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.6 });
    const spots: [number, number, number][] = [
      [85, 255, 0.2], [-255, 555, 0], [925, -145, 0.5], [1040, -480, 0.3], [-460, 295, 1.5],
      [420, 250, 0], [120, 745, 1.5], [-820, -140, 0.4], [640, -60, 0.8], [-120, 140, 0],
    ];
    spots.forEach(([x, z, yaw], i) => {
      const m = new THREE.Mesh(rampGeo, rampMat);
      m.position.set(x, 1.2, z);
      m.rotation.set(-0.26, yaw, 0);
      this.scene.add(m);
      this.stuntRamps.push({ id: i, x, z, yaw });
    });
  }

  private buildWeatherParticles() {
    const count = 1100;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 160;
      pos[i * 3 + 1] = Math.random() * 55;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 160;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.weatherPoints = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xe2e8f0, size: 0.36, transparent: true, opacity: 0.78 }));
    this.weatherPoints.visible = false;
    this.scene.add(this.weatherPoints);

    // Wind-blown autumn Chinar leaves
    const lPos = new Float32Array(180 * 3);
    for (let i = 0; i < 180; i++) {
      lPos[i * 3] = (Math.random() - 0.5) * 140;
      lPos[i * 3 + 1] = 1 + Math.random() * 14;
      lPos[i * 3 + 2] = (Math.random() - 0.5) * 140;
    }
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
    this.chinarLeaves = new THREE.Points(lGeo, new THREE.PointsMaterial({ color: 0xea580c, size: 0.42, transparent: true, opacity: 0.85 }));
    this.scene.add(this.chinarLeaves);
  }

  public setTimeAndWeather(timeOfDay: number, weather: WeatherMode) {
    this.timeOfDay = timeOfDay;
    this.weatherMode = weather;
    this.applyTimeAndWeather();
  }

  public setBlackout(active: boolean) {
    this.pddBlackout = active;
    this.applyTimeAndWeather();
  }

  private applyTimeAndWeather() {
    const t = this.weatherMode === 'golden' ? 17.6 : this.timeOfDay;
    const sunAngle = ((t - 6) / 12) * Math.PI;
    const isDay = t >= 6 && t <= 18.8;
    const elev = Math.max(0.15, Math.sin(sunAngle));
    this.sunLight.position.set(Math.cos(sunAngle) * 700, elev * 750, 420);

    let skyHex = 0x7cb7e8;
    if (!isDay) {
      skyHex = 0x0a1324;
      this.sunLight.intensity = 0.35;
      this.sunLight.color.setHex(0x8aa8d6);
      this.ambientLight.intensity = this.pddBlackout ? 0.16 : 0.32;
    } else if (t > 16.5 || t < 7.5 || this.weatherMode === 'golden') {
      skyHex = 0xd98a5f;
      this.sunLight.intensity = 1.9;
      this.sunLight.color.setHex(0xffae66);
      this.ambientLight.intensity = 0.55;
    } else {
      this.sunLight.intensity = 2.1;
      this.sunLight.color.setHex(0xfff4de);
      this.ambientLight.intensity = 0.62;
    }

    if (this.weatherMode === 'rain') skyHex = 0x475569;
    if (this.weatherMode === 'snow') skyHex = 0xb8c8d8;

    if (!this.envTexture || !isDay || this.weatherMode !== 'clear') {
      this.scene.background = new THREE.Color(skyHex);
    } else {
      this.scene.background = this.envTexture;
    }
    (this.scene.fog as THREE.FogExp2).color.setHex(skyHex);
    (this.scene.fog as THREE.FogExp2).density = this.weatherMode === 'rain' || this.weatherMode === 'snow' ? 0.00095 : 0.00042;
    this.waterMaterial?.uniforms.uSkyColor.value.setHex(skyHex);

    if (this.streetBulbMat) {
      this.streetBulbMat.emissiveIntensity = this.pddBlackout ? 0.02 : !isDay ? 3.2 : 0.35;
    }
    if (this.signMat) {
      this.signMat.emissiveIntensity = this.pddBlackout ? 0.06 : 0.55;
    }
    if (this.roadMat) {
      // Wet-asphalt SSR-style reflection sheen in Kashmir Rain!
      this.roadMat.roughness = this.weatherMode === 'rain' ? 0.16 : 0.78;
      this.roadMat.metalness = this.weatherMode === 'rain' ? 0.35 : 0.08;
    }
    if (this.weatherPoints) {
      this.weatherPoints.visible = this.weatherMode === 'rain' || this.weatherMode === 'snow';
      const pmat = this.weatherPoints.material as THREE.PointsMaterial;
      pmat.color.setHex(this.weatherMode === 'snow' ? 0xffffff : 0x93c5fd);
      pmat.size = this.weatherMode === 'snow' ? 0.45 : 0.22;
    }
  }

  public update(dt: number, elapsed: number, focusPos: THREE.Vector3) {
    if (this.waterMaterial) this.waterMaterial.uniforms.uTime.value = elapsed;
    if (this.weatherPoints && this.weatherPoints.visible) {
      this.weatherPoints.position.set(focusPos.x, 0, focusPos.z);
      const pos = this.weatherPoints.geometry.attributes.position as THREE.BufferAttribute;
      const fall = this.weatherMode === 'snow' ? 9.5 : 34.0;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i) - fall * dt;
        if (y < 0) y = 55;
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }
    if (this.chinarLeaves) {
      this.chinarLeaves.position.set(focusPos.x, 0, focusPos.z);
      const lpos = this.chinarLeaves.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < lpos.count; i++) {
        let x = lpos.getX(i) + Math.sin(elapsed + i) * 1.4 * dt;
        let y = lpos.getY(i) - 1.2 * dt;
        if (y < 0.2) y = 12;
        if (x > 70) x = -70;
        lpos.setXY(i, x, y);
      }
      lpos.needsUpdate = true;
    }
  }

  public nearestStreetName(x: number, z: number): string {
    for (const poi of this.map.pois) {
      if ((poi.x - x) ** 2 + (poi.z - z) ** 2 < 115 * 115) return poi.name;
    }
    let best = 'Srinagar Valley';
    let bestD = Infinity;
    for (const r of this.map.roads) {
      const p = r.pts[Math.floor(r.pts.length / 2)];
      const d = (p[0] - x) ** 2 + (p[1] - z) ** 2;
      if (d < bestD) { bestD = d; best = r.name; }
    }
    return best;
  }
}
