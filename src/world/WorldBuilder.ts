import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';
import type { GraphicsQuality, KashmirHeightmap, KashmirMapData, SeasonMode, WeatherMode } from '../types/game';
import {
  applyGulmargSnowShader,
  applyWetAsphaltShader,
  applyWindSway,
  applyWindowParallaxGlowShader,
  createDalLakeWaterMaterial,
  createKashmirShaderUniforms,
  createViceSunsetSkyMaterial,
} from '../graphics/KashmirShaders';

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
  public seasonMode: SeasonMode = 'autumn';
  private timeOfDay = 15.5;
  public pddBlackout = false;

  constructor(
    public scene: THREE.Scene,
    private renderer: THREE.WebGLRenderer,
    public map: KashmirMapData,
    public heightmap: KashmirHeightmap
  ) {}

  public sampleTerrainHeight(x: number, z: number): number {
    if (this.isWaterAt(x, z)) return -1.25;
    if (Math.abs(x) < 1600 && Math.abs(z) < 1250) return 0.0;
    // Smooth Gulmarg ski ridge plateau around (1680, -1620)
    const gdx = x - 1680, gdz = z + 1620;
    const gDist = Math.hypot(gdx, gdz);
    if (gDist < 260) {
      const slope = Math.max(0, Math.min(1, (gDist - 75) / 185));
      return 16.0 + slope * 8.0 + Math.sin(x * 0.025) * Math.cos(z * 0.025) * 1.4;
    }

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
    const raw = (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
    // Clamp sudden terrain spikes around Dal Lake shores
    if (x > 900 && z < -60 && z > -1400) return Math.max(0.0, Math.min(8.0, raw * 0.35));
    return Math.max(0.0, Math.min(48.0, raw));
  }

  private collidableBuildingsAdded = false;
  private chinarCardA!: THREE.InstancedMesh;
  private chinarCardB!: THREE.InstancedMesh;
  private windUniforms = { uTime: { value: 0 } };
  private kShaders = createKashmirShaderUniforms();
  private skyDomeMat!: THREE.ShaderMaterial;
  private skyDomeMesh!: THREE.Mesh;

  private isValidWaterPoly(w: { name: string; poly: [number, number][] }): boolean {
    if (w.poly.length < 3) return false;
    if (this.pointInPoly(0, 260, w.poly) || this.pointInPoly(-200, 10, w.poly)) return false;
    let cx = 0, cz = 0, minZ = Infinity;
    for (const [x, z] of w.poly) { cx += x; cz += z; if (z < minZ) minZ = z; }
    cx /= w.poly.length; cz /= w.poly.length;
    // Never bleed water into Gulmarg snow ridge (z < -1340)
    if (minZ < -1340 || cz < -1320) return false;
    return w.name.includes('Dal') || w.name.includes('Jhelum') || cx > 900 || (cz > 480 && cz < 860);
  }

  public isWaterAt(x: number, z: number): boolean {
    if (x > 1320 && z < -1340) return false; // Exclude Gulmarg snow plateau
    if (x >= 1040 && x <= 1920 && z <= -180 && z >= -1320) return true;
    if (Math.abs(z - 620) < 42 && x >= -950 && x <= 720) return true;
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
    this.buildGulmargSnowZone();
    this.buildStreetlightsAndChinarTrees();
    this.buildStuntRamps();
    this.buildWeatherParticles();
    await this.placeKenneyCityProps();
  }

  private async placeKenneyCityProps() {
    const loader = new GLTFLoader();
    const loadOne = (url: string) =>
      new Promise<GLTF | null>((res) => loader.load(url, (g) => res(g), undefined, () => res(null)));
    const [bA, bB, bC, bGar, fount, trees] = await Promise.all([
      loadOne('./assets/models/kenney_bldg_a.glb'),
      loadOne('./assets/models/kenney_bldg_b.glb'),
      loadOne('./assets/models/kenney_bldg_c.glb'),
      loadOne('./assets/models/kenney_bldg_garage.glb'),
      loadOne('./assets/models/kenney_fountain.glb'),
      loadOne('./assets/models/kenney_trees.glb'),
    ]);

    const place = (gltf: GLTF | null, x: number, z: number, scale: number, ry = 0, tintHex?: number) => {
      if (!gltf) return;
      const obj = gltf.scene.clone(true);
      obj.position.set(x, this.sampleTerrainHeight(x, z), z);
      obj.scale.setScalar(scale);
      obj.rotation.y = ry;
      if (tintHex) {
        const tint = new THREE.Color(tintHex);
        obj.traverse((ch) => {
          if ((ch as THREE.Mesh).isMesh) {
            const m = ch as THREE.Mesh;
            const mat = (Array.isArray(m.material) ? m.material[0] : m.material)?.clone() as THREE.MeshStandardMaterial | undefined;
            if (mat && mat.color) { mat.color.lerp(tint, 0.32); m.material = mat; }
          }
        });
      }
      this.scene.add(obj);
    };

    const gh = this.map.pois.find(p => p.id === 'ghanta_ghar') || { x: 0, z: 260 };
    // Kashmir Customs garage + Vice-pastel city storefronts & plaza fountains framing Lal Chowk
    place(bGar, 310, 206, 13.5, Math.PI, 0x22d3ee);
    place(bA, gh.x - 48, gh.z - 22, 13.0, Math.PI / 2, 0xf472b6);
    place(bB, gh.x + 48, gh.z - 24, 13.5, -Math.PI / 2, 0x5eead4);
    place(bC, gh.x - 46, gh.z + 24, 13.0, Math.PI / 2, 0xfde68a);
    place(bA, gh.x + 48, gh.z + 26, 13.5, -Math.PI / 2, 0xf4a261);
    place(fount, gh.x - 28, gh.z + 22, 7.2, 0);
    place(fount, gh.x + 28, gh.z - 22, 7.2, 0);

    // Dense tree/shrub clusters framing Lal Chowk plaza & Boulevard shore
    const treeSpots: [number, number, number][] = [
      [gh.x - 36, gh.z + 36, 9.5], [gh.x + 36, gh.z + 36, 9.5],
      [gh.x - 36, gh.z - 36, 9.5], [gh.x + 36, gh.z - 36, 9.5],
      [1005, -240, 11], [1005, -360, 11], [1005, -480, 11], [900, -160, 10],
    ];
    treeSpots.forEach(([tx, tz, sc], idx) => place(trees, tx, tz, sc, idx * 0.9));
  }

  private setupLightingAndHDRI() {
    this.scene.fog = new THREE.FogExp2(0xbd6e7e, 0.00034);
    this.ambientLight = new THREE.AmbientLight(0xffe1c8, 0.56);
    this.hemiLight = new THREE.HemisphereLight(0xffb480, 0x262136, 0.85);
    this.sunLight = new THREE.DirectionalLight(0xffb86c, 2.25);
    this.sunLight.position.set(-550, 260, -720);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    const d = 480;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.far = 2000;
    this.scene.add(this.ambientLight, this.hemiLight, this.sunLight);

    this.skyDomeMat = createViceSunsetSkyMaterial(this.kShaders.uSunDir);
    this.skyDomeMesh = new THREE.Mesh(new THREE.SphereGeometry(3150, 32, 18), this.skyDomeMat);
    this.scene.add(this.skyDomeMesh);

    // Load real Poly Haven mountain HDRI via PMREMGenerator for crisp vehicle & water IBL reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    new RGBELoader().load(
      './assets/textures/kashmir_mountain.hdr',
      (hdr) => {
        const env = pmrem.fromEquirectangular(hdr).texture;
        this.envTexture = env;
        this.scene.environment = env;
        hdr.dispose();
        pmrem.dispose();
      },
      undefined,
      () => { pmrem.dispose(); }
    );
    this.applyTimeAndWeather();
  }

  private buildTerrain() {
    const segs = 96;
    const { halfWidth, halfDepth } = this.heightmap;
    const geo = new THREE.PlaneGeometry(halfWidth * 2, halfDepth * 2, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const inWater = this.isWaterAt(x, z);
      let finalY = inWater ? -1.35 : this.sampleTerrainHeight(x, z);

      // Smooth shoreline collar around Dal Lake so zero steep spikes punch into view
      const nearDalShore = x >= 940 && x <= 1980 && z <= -80 && z >= -1400;
      if (nearDalShore && !inWater) finalY = Math.min(finalY, 0.35);

      pos.setY(i, finalY);
      const isGulmargSnow = (x > 1360 && z < -1340) || finalY > 15.5;
      if (inWater) {
        colors[i * 3] = 0.08; colors[i * 3 + 1] = 0.19; colors[i * 3 + 2] = 0.22;
      } else if (isGulmargSnow) {
        colors[i * 3] = 0.94; colors[i * 3 + 1] = 0.97; colors[i * 3 + 2] = 1.0;
      } else if (finalY < 4.5) {
        colors[i * 3] = 0.29; colors[i * 3 + 1] = 0.36; colors[i * 3 + 2] = 0.24;
      } else {
        const t = Math.min(1, (finalY - 4.5) / 11);
        colors[i * 3] = 0.29 + t * 0.26; colors[i * 3 + 1] = 0.36 + t * 0.06; colors[i * 3 + 2] = 0.24 + t * 0.18;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    (geo as unknown as { computeBoundsTree: () => void }).computeBoundsTree?.();

    const groundTex = this.makeCanvasTex((ctx, w, h) => {
      ctx.fillStyle = '#9aa88c';
      ctx.fillRect(0, 0, w, h);
      let s = 1337;
      const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      for (let i = 0; i < 4200; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.065)';
        const rx = Math.floor(rnd() * w);
        const ry = Math.floor(rnd() * h);
        const sz = i % 5 === 0 ? 3 : 2;
        ctx.fillRect(rx, ry, sz, sz);
      }
    }, 256, 256, 36);

    const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: groundTex, roughness: 0.92 });
    applyGulmargSnowShader(terrainMat, this.kShaders.uSnowAmount);
    const mesh = new THREE.Mesh(geo, terrainMat);
    mesh.receiveShadow = true;
    this.scene.add(mesh);

    // Dramatic 360-degree Himalayan & Zabarwan Mountain Ring framing the Kashmir valley skyline
    const ringSegs = 96;
    const rimPos: number[] = [];
    const rimCols: number[] = [];
    const peakHeights = [190, 260, 145, 295, 210, 175, 320, 230];
    for (let i = 0; i < ringSegs; i++) {
      const a0 = (i / ringSegs) * Math.PI * 2;
      const a1 = ((i + 1) / ringSegs) * Math.PI * 2;
      const h0 = peakHeights[i % peakHeights.length] + Math.sin(i * 1.7) * 55;
      const h1 = peakHeights[(i + 1) % peakHeights.length] + Math.sin((i + 1) * 1.7) * 55;
      const rIn = 1750, rPeak = 2350;
      const x0i = Math.cos(a0) * rIn, z0i = Math.sin(a0) * rIn;
      const x1i = Math.cos(a1) * rIn, z1i = Math.sin(a1) * rIn;
      const x0p = Math.cos(a0) * rPeak, z0p = Math.sin(a0) * rPeak;
      const x1p = Math.cos(a1) * rPeak, z1p = Math.sin(a1) * rPeak;

      rimPos.push(x0i, -8, z0i, x1i, -8, z1i, x0p, h0, z0p);
      rimCols.push(0.16, 0.21, 0.26, 0.16, 0.21, 0.26, 0.92, 0.93, 0.98);
      rimPos.push(x1i, -8, z1i, x1p, h1, z1p, x0p, h0, z0p);
      rimCols.push(0.16, 0.21, 0.26, 0.92, 0.93, 0.98, 0.92, 0.93, 0.98);
    }
    const rimGeo = new THREE.BufferGeometry();
    rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(rimPos, 3));
    rimGeo.setAttribute('color', new THREE.Float32BufferAttribute(rimCols, 3));
    rimGeo.computeVertexNormals();
    this.scene.add(new THREE.Mesh(rimGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })));
  }

  private buildWater() {
    this.waterMaterial = createDalLakeWaterMaterial(this.kShaders);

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
    // Guaranteed Dal Lake & Jhelum water sheets cleanly visible above -1.35 basin bed
    const dalFallback = new THREE.PlaneGeometry(920, 1180, 32, 32);
    dalFallback.rotateX(-Math.PI / 2);
    dalFallback.translate(1480, 0, -750);
    geoms.push(dalFallback.toNonIndexed());

    const jhelumFallback = new THREE.PlaneGeometry(1680, 82, 24, 6);
    jhelumFallback.rotateX(-Math.PI / 2);
    jhelumFallback.translate(-120, 0, 620);
    geoms.push(jhelumFallback.toNonIndexed());

    const m = mergeGeometries(geoms, false);
    if (m) {
      const waterMesh = new THREE.Mesh(m, this.waterMaterial);
      waterMesh.position.y = 0.06;
      this.scene.add(waterMesh);
    }

    // Floating Dal Lake lotus pads & blossoms + lakeside wind-sway reeds
    const lotusPadCount = 120;
    const lotusPads = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.65, 0.65, 0.04, 10),
      new THREE.MeshStandardMaterial({ color: 0x2e6f40, roughness: 0.75 }),
      lotusPadCount
    );
    const blossomMat = new THREE.MeshStandardMaterial({ color: 0xf472b6, emissive: 0xbe185d, emissiveIntensity: 0.18, roughness: 0.55 });
    const lotusFlowers = new THREE.InstancedMesh(new THREE.ConeGeometry(0.22, 0.28, 6), blossomMat, 45);
    const ld = new THREE.Object3D();
    for (let i = 0; i < lotusPadCount; i++) {
      const lx = 1085 + ((i * 53) % 240);
      const lz = -195 - ((i * 97) % 860);
      const sc = 0.6 + (i % 5) * 0.18;
      ld.position.set(lx, 0.1, lz);
      ld.rotation.set(0, i * 0.8, 0);
      ld.scale.set(sc, 1, sc);
      ld.updateMatrix();
      lotusPads.setMatrixAt(i, ld.matrix);
      if (i < 45) {
        ld.position.set(lx, 0.24, lz);
        ld.rotation.set(Math.PI, i * 0.5, 0);
        ld.scale.setScalar(1);
        ld.updateMatrix();
        lotusFlowers.setMatrixAt(i, ld.matrix);
      }
    }
    this.scene.add(lotusPads, lotusFlowers);
  }

  private buildRoads() {
    const roadGeoms: THREE.BufferGeometry[] = [];
    const sidewalkGeoms: THREE.BufferGeometry[] = [];
    const stripeGeoms: THREE.BufferGeometry[] = [];
    for (const r of this.map.roads) {
      const width = r.type === 'primary' || r.type === 'trunk' ? 12.6 : r.type === 'secondary' ? 9.8 : 7.4;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const [x1, z1] = r.pts[i], [x2, z2] = r.pts[i + 1];
        const dx = x2 - x1, dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 1.0) continue;
        // Skip highway fragments running straight across Dal Lake center or Gulmarg snow peak
        if (this.isWaterAt((x1 + x2) / 2, (z1 + z2) / 2)) continue;
        if ((x1 + x2) / 2 > 1360 && (z1 + z2) / 2 < -1360) continue;

        const ang = Math.atan2(dx, dz);
        const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;

        // Concrete raised sidewalk flanking road (slightly lower y than asphalt to stop z-fighting)
        const sw = new THREE.BoxGeometry(width + 2.8, 0.12, len + 0.6);
        sw.rotateY(ang);
        sw.translate(mx, 0.06, mz);
        sidewalkGeoms.push(sw.toNonIndexed());

        // Crisp asphalt surface cleanly sitting above sidewalk & valley ground
        const g = new THREE.BoxGeometry(width, 0.16, len + 0.8);
        g.rotateY(ang);
        g.translate(mx, 0.11, mz);
        roadGeoms.push(g.toNonIndexed());

        if (width >= 9 && len > 8) {
          const sg = new THREE.BoxGeometry(0.28, 0.03, len * 0.66);
          sg.rotateY(ang);
          sg.translate(mx, 0.20, mz);
          stripeGeoms.push(sg.toNonIndexed());
        }
      }
    }

    // Smooth wide central Lal Chowk paved town plaza around Ghanta Ghar + stone benches/planters
    const gh = this.map.pois.find(p => p.id === 'ghanta_ghar') || { x: 0, z: 260 };
    const plazaDisk = new THREE.CylinderGeometry(42, 42, 0.17, 40);
    plazaDisk.translate(gh.x, 0.115, gh.z);
    roadGeoms.push(plazaDisk.toNonIndexed());
    const outerApron = new THREE.BoxGeometry(118, 0.12, 92);
    outerApron.translate(gh.x, 0.06, gh.z);
    sidewalkGeoms.push(outerApron.toNonIndexed());

    const swMesh = mergeGeometries(sidewalkGeoms, false);
    if (swMesh) {
      const curbs = new THREE.Mesh(swMesh, new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 }));
      curbs.receiveShadow = true;
      this.scene.add(curbs);
    }

    const asphaltLoader = new THREE.TextureLoader();
    const asphaltTex = asphaltLoader.load('./assets/textures/asphalt_diffuse.jpg');
    const asphaltNor = asphaltLoader.load('./assets/textures/asphalt_nor_gl.jpg');
    const asphaltRough = asphaltLoader.load('./assets/textures/asphalt_rough.jpg');
    [asphaltTex, asphaltNor, asphaltRough].forEach(t => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(28, 28);
    });
    asphaltTex.colorSpace = THREE.SRGBColorSpace;
    this.roadMat = new THREE.MeshStandardMaterial({
      map: asphaltTex,
      normalMap: asphaltNor,
      roughnessMap: asphaltRough,
      roughness: 0.72,
      metalness: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    applyWetAsphaltShader(this.roadMat, this.kShaders.uRainWet, this.kShaders.uTime);

    // Overhead hanging streetlamp cables along Lal Chowk & Residency Road
    const cablePts: number[] = [];
    for (let x = -220; x <= 380; x += 65) {
      cablePts.push(x, 6.2, 212, x + 65, 6.2, 212);
      cablePts.push(x, 6.2, 294, x + 65, 6.2, 294);
      cablePts.push(x, 6.2, 212, x + 20, 6.0, 294);
    }
    const cableGeo = new THREE.BufferGeometry();
    cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cablePts, 3));
    this.scene.add(new THREE.LineSegments(cableGeo, new THREE.LineBasicMaterial({ color: 0x1e293b, transparent: true, opacity: 0.78 })));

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
    const neonFrameGeoms: THREE.BufferGeometry[] = [];

    const gh = this.map.pois.find(p => p.id === 'ghanta_ghar') || { x: 0, z: 260 };
    const addBuilding = (cx: number, cz: number, w: number, d: number, h: number, roofKind: string, addWin = true, addSign = true) => {
      if (this.isWaterAt(cx, cz)) return;
      const bMinX = cx - w / 2, bMaxX = cx + w / 2, bMinZ = cz - d / 2, bMaxZ = cz + d / 2;
      // Exclude ANY building whose footprint or overhanging roof touches Ghanta Ghar Plaza or spawn!
      if (bMaxX > gh.x - 42 && bMinX < gh.x + 42 && bMaxZ > gh.z - 42 && bMinZ < gh.z + 42) return;
      if (bMaxX > -38 && bMinX < 38 && bMaxZ > 214 && bMinZ < 304) return;
      if (cx > 1020 && cz < -170 && cz > -1450) return;

      const col: BuildingCollider = { minX: bMinX, maxX: bMaxX, minZ: bMinZ, maxZ: bMaxZ, height: h };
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
      (roofBuckets[roofKind] || roofBuckets.pitched_green).push(rg.toNonIndexed());

      if (addWin && winGeoms.length < 750) {
        for (const zSide of [-1, 1]) {
          const wg = new THREE.PlaneGeometry(w * 0.72, h * 0.54);
          if (zSide < 0) wg.rotateY(Math.PI);
          wg.translate(cx, h * 0.58, cz + zSide * (d / 2 + 0.06));
          winGeoms.push(wg.toNonIndexed());
        }
      }

      if (addSign && signGeoms.length < 440 && (w > 6 || d > 6)) {
        const sg = new THREE.PlaneGeometry(Math.min(w * 0.78, 7.6), 1.65);
        sg.translate(cx, 3.0, cz + d / 2 + 0.11);
        signGeoms.push(sg.toNonIndexed());
        const ng = new THREE.BoxGeometry(Math.min(w * 0.8, 7.8), 0.12, 0.08);
        ng.translate(cx, 3.92, cz + d / 2 + 0.12);
        neonFrameGeoms.push(ng.toNonIndexed());
      }
    };

    // Authored Hero Lal Chowk, Residency Rd & Boulevard Kashmir streetscapes cleanly framing Ghanta Ghar!
    const authoredBlocks: [number, number, number, number, number, string][] = [
      [gh.x - 54, gh.z - 26, 16, 12, 11, 'pitched_green'],
      [gh.x - 56, gh.z + 18, 15, 13, 13, 'pitched_red'],
      [gh.x + 56, gh.z - 32, 18, 12, 10, 'pitched_red'],
      [gh.x + 58, gh.z + 24, 16, 14, 12, 'pitched_silver'],
      [gh.x - 28, gh.z - 58, 18, 11, 10, 'pitched_green'],
      [gh.x + 28, gh.z - 60, 17, 11, 11, 'pitched_red'],
      [gh.x - 24, gh.z + 60, 19, 12, 14, 'pitched_silver'],
      [gh.x + 28, gh.z + 62, 18, 12, 12, 'pitched_green'],
      [gh.x + 92, gh.z - 30, 18, 14, 13, 'pitched_red'],
      [gh.x + 96, gh.z + 32, 18, 14, 11, 'pitched_green'],
      [gh.x - 94, gh.z - 28, 18, 13, 12, 'pitched_silver'],
      [gh.x - 90, gh.z + 36, 16, 13, 14, 'pitched_red'],
      [155, 225, 20, 14, 13, 'pitched_green'],
      [220, 222, 18, 14, 11, 'pitched_red'],
      [310, 202, 20, 14, 12, 'pitched_silver'], // Kashmir Customs backdrop
      [900, -148, 18, 12, 11, 'pitched_green'], // Dal Gate shops
      [938, -96, 16, 12, 10, 'pitched_red'],
    ];
    authoredBlocks.forEach(([x, z, w, d, h, rk]) => addBuilding(x, z, w, d, h, rk, true, true));

    for (const b of this.map.buildings) {
      if (b.poly.length < 3) continue;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const [px, pz] of b.poly) {
        if (px < minX) minX = px; if (px > maxX) maxX = px;
        if (pz < minZ) minZ = pz; if (pz > maxZ) maxZ = pz;
      }
      const w = Math.max(5.5, Math.min(46, maxX - minX));
      const d = Math.max(5.5, Math.min(46, maxZ - minZ));
      const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
      const h = Math.max(6, Math.min(26, b.height || 9));
      addBuilding(cx, cz, w, d, h, b.roof, true, true);
    }

    const bLoader = new THREE.TextureLoader();
    const wallTex = bLoader.load('./assets/textures/plaster_diffuse.jpg');
    const wallNor = bLoader.load('./assets/textures/plaster_nor_gl.jpg');
    [wallTex, wallNor].forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); });
    wallTex.colorSpace = THREE.SRGBColorSpace;

    if (wallGeoms.length > 0) {
      // Paint clean Art-Deco Vice City Kashmir pastel tints across building facades!
      const pastels = [
        new THREE.Color(0xf4d5c2), new THREE.Color(0xf2a7ba),
        new THREE.Color(0xa6dfd6), new THREE.Color(0xf5dc9a), new THREE.Color(0xe6ccb2),
      ];
      wallGeoms.forEach((wg, idx) => {
        const cnt = wg.attributes.position.count;
        const cols = new Float32Array(cnt * 3);
        const c = pastels[idx % pastels.length];
        for (let i = 0; i < cnt; i++) { cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b; }
        wg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      });
      const m = mergeGeometries(wallGeoms, false);
      if (m) {
        const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: wallTex, normalMap: wallNor, roughness: 0.78 });
        applyWindowParallaxGlowShader(wallMat, this.kShaders.uWindowGlow);
        const mesh = new THREE.Mesh(m, wallMat);
        mesh.castShadow = true; mesh.receiveShadow = true;
        this.scene.add(mesh);
      }
    }

    const roofTex = bLoader.load('./assets/textures/roof_metal_diffuse.jpg');
    const roofNor = bLoader.load('./assets/textures/roof_metal_nor_gl.jpg');
    [roofTex, roofNor].forEach(t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); });
    roofTex.colorSpace = THREE.SRGBColorSpace;
    const roofColors: Record<string, number> = { pitched_green: 0x1e6b4a, pitched_red: 0x8b2f28, pitched_silver: 0x8d99ae };
    for (const [key, list] of Object.entries(roofBuckets)) {
      if (list.length === 0) continue;
      const m = mergeGeometries(list, false);
      if (m) this.scene.add(new THREE.Mesh(m, new THREE.MeshStandardMaterial({ color: roofColors[key], map: roofTex, normalMap: roofNor, roughness: 0.42, metalness: 0.52 })));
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
    this.signMat = new THREE.MeshStandardMaterial({ map: signTex, emissive: 0xffc6e8, emissiveMap: signTex, emissiveIntensity: 0.75 });
    if (signGeoms.length > 0) {
      const sm = mergeGeometries(signGeoms, false);
      if (sm) this.scene.add(new THREE.Mesh(sm, this.signMat));
    }
    if (neonFrameGeoms.length > 0) {
      const nfm = mergeGeometries(neonFrameGeoms, false);
      if (nfm) this.scene.add(new THREE.Mesh(nfm, new THREE.MeshStandardMaterial({ color: 0xff4fd8, emissive: 0xff4fd8, emissiveIntensity: 1.8 })));
    }
  }

  private buildLandmarks() {
    // Rebuilt Architectural Ghanta Ghar (Sandstone step plinth, cream arched shaft, readable street-height illuminated clock dials, teak balcony, green spire)
    const gh = this.map.pois.find(p => p.id === 'ghanta_ghar') || { x: 0, z: 260 };
    const tower = new THREE.Group();
    tower.position.set(gh.x, 0, gh.z);
    const stone = new THREE.MeshStandardMaterial({ color: 0x9c6b53, roughness: 0.82 });
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.88 });
    const cream = new THREE.MeshStandardMaterial({ color: 0xf7efe2, roughness: 0.62 });
    const timber = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.76 });
    const neonTrim = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xff9f43, emissiveIntensity: 1.4 });
    const stepPlinth = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.8, 0.7, 8), plinthMat);
    stepPlinth.position.y = 0.35;
    const base = new THREE.Mesh(new THREE.BoxGeometry(6.8, 3.0, 6.8), stone);
    base.position.y = 2.0;
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(4.6, 8.6, 4.6), cream);
    shaft.position.y = 7.6;
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.4, 5.6), neonTrim);
    cornice.position.y = 6.2;
    const balcony = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.65, 6.0), timber);
    balcony.position.y = 11.4;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(4.2, 4.8, 4), new THREE.MeshStandardMaterial({ color: 0x1e6b4a, metalness: 0.42, roughness: 0.38 }));
    spire.rotation.y = Math.PI / 4;
    spire.position.y = 14.2;

    const clockTex = this.makeCanvasTex((ctx, w, h) => {
      ctx.fillStyle = '#fff9eb'; ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = '#3f2e21'; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.arc(w / 2, h / 2, w * 0.42, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#111827'; ctx.lineWidth = 8;
      ctx.beginPath(); ctx.moveTo(w / 2, h / 2); ctx.lineTo(w / 2, h * 0.22); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(w / 2, h / 2); ctx.lineTo(w * 0.72, h / 2); ctx.stroke();
    }, 256, 256, 1);
    const clockMat = new THREE.MeshStandardMaterial({ map: clockTex, emissive: 0xfff3d1, emissiveIntensity: 0.9 });
    for (let s = 0; s < 4; s++) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), clockMat);
      f.position.y = 9.0; // Framed clearly right above street level!
      const a = (s * Math.PI) / 2;
      f.position.x = Math.sin(a) * 2.38; f.position.z = Math.cos(a) * 2.38; f.rotation.y = a;
      tower.add(f);
    }
    tower.add(stepPlinth, base, cornice, shaft, balcony, spire);
    this.scene.add(tower);

    // Sculpted Timber Zero Bridge over Jhelum River
    const zb = this.map.pois.find(p => p.id === 'zero_bridge') || { x: -255, z: 620 };
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(zb.x, 0, zb.z);
    const timberMat = new THREE.MeshStandardMaterial({ color: 0x713f12, roughness: 0.82 });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(16, 1.1, 102), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.75 }));
    deck.position.y = 1.6;
    bridgeGroup.add(deck);
    for (const rx of [-7.5, 7.5]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.2, 102), timberMat);
      rail.position.set(rx, 2.6, 0);
      bridgeGroup.add(rail);
    }
    for (const pz of [-32, -12, 12, 32]) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(13, 3.2, 2.2), new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.9 }));
      pier.position.set(0, 0.2, pz);
      bridgeGroup.add(pier);
    }
    this.scene.add(bridgeGroup);

    // Authored Dal Lake Cedar Houseboats with peaked shingle roofs & neon-warm deck lanterns
    const houseboatSpots: [number, number, number][] = [
      [1120, -290, 0.08], [1165, -390, -0.06], [1220, -510, 0.14], [1295, -640, -0.05],
      [1370, -760, 0.1], [1425, -880, -0.12], [1185, -720, 0.04], [1565, -690, -0.1],
      [1620, -780, 0.08], [1440, -610, -0.04],
    ];
    const woodHull = new THREE.MeshStandardMaterial({ color: 0x6b3a1b, roughness: 0.72 });
    const cabinWood = new THREE.MeshStandardMaterial({ color: 0x854d27, roughness: 0.65 });
    const hbRoofMat = new THREE.MeshStandardMaterial({ color: 0x1e6b4a, roughness: 0.45, metalness: 0.35 });
    const lanternMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xffb74d, emissiveIntensity: 2.2 });
    for (const [hx, hz, ry] of houseboatSpots) {
      const hb = new THREE.Group();
      hb.position.set(hx, 0.15, hz);
      hb.rotation.y = ry;
      const hull = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.4, 25), woodHull);
      hull.position.y = 0.7;
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(6.0, 2.8, 19.5), cabinWood);
      cabin.position.set(0, 2.6, -1.2);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.8, 2.1, 4), hbRoofMat);
      roof.rotation.y = Math.PI / 4;
      roof.scale.set(0.95, 1, 3.0);
      roof.position.set(0, 5.0, -1.2);
      const porch = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.25, 4.5), lanternMat);
      porch.position.set(0, 2.8, 9.6);
      hb.add(hull, cabin, roof, porch);
      this.scene.add(hb);
    }
  }

  private buildGulmargSnowZone() {
    // Rich Gulmarg / Zabarwan Snow Ridge around (1680, -1620): Deodar pines, ski huts, snow rocks & groomed tracks
    const cx = 1680, cz = -1620;
    const treeCount = 64;
    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.52, 4.6, 7);
    const lowerCone = new THREE.ConeGeometry(3.2, 5.4, 7);
    const upperCone = new THREE.ConeGeometry(2.4, 4.2, 7);
    const snowCapGeo = new THREE.ConeGeometry(2.15, 2.8, 7);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3e2723, roughness: 0.92 });
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x183d2e, roughness: 0.85 });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55 });

    pineMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.windUniforms.uTime;
      shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n  float swayAmt = max(0.0, (position.y + 3.0) * 0.035);\n  transformed.x += sin(uTime * 1.9 + position.y) * swayAmt;'
      );
    };
    pineMat.customProgramCacheKey = () => 'deodar_wind_v1';

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const pinesLo = new THREE.InstancedMesh(lowerCone, pineMat, treeCount);
    const pinesHi = new THREE.InstancedMesh(upperCone, pineMat, treeCount);
    const caps = new THREE.InstancedMesh(snowCapGeo, snowMat, treeCount);
    const d = new THREE.Object3D();
    for (let i = 0; i < treeCount; i++) {
      const ang = i * 2.39996;
      const rad = 26 + (i % 16) * 14;
      const tx = cx + Math.cos(ang) * rad;
      const tz = cz + Math.sin(ang) * rad;
      const ty = this.sampleTerrainHeight(tx, tz);
      d.position.set(tx, ty + 2.1, tz); d.rotation.set(0, 0, 0); d.scale.setScalar(1); d.updateMatrix(); trunks.setMatrixAt(i, d.matrix);
      d.position.set(tx, ty + 4.4, tz); d.rotation.set(0, i * 0.5, 0); d.updateMatrix(); pinesLo.setMatrixAt(i, d.matrix);
      d.position.set(tx, ty + 6.7, tz); d.updateMatrix(); pinesHi.setMatrixAt(i, d.matrix);
      d.position.set(tx, ty + 7.45, tz); d.updateMatrix(); caps.setMatrixAt(i, d.matrix);
    }
    this.scene.add(trunks, pinesLo, pinesHi, caps);

    // Timber Ski Huts + Groomed Snowmobile Trail Markers
    const hutLanternMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xffb74d, emissiveIntensity: 2.0 });
    const hutSpots: [number, number][] = [[1652, -1638], [1718, -1596], [1695, -1675]];
    for (const [hx, hz] of hutSpots) {
      const hy = this.sampleTerrainHeight(hx, hz);
      const hut = new THREE.Group();
      hut.position.set(hx, hy, hz);
      const walls = new THREE.Mesh(new THREE.BoxGeometry(8.5, 4.2, 6.8), new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.85 }));
      walls.position.y = 2.1;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(6.6, 3.0, 4), snowMat);
      roof.rotation.y = Math.PI / 4; roof.scale.set(1.1, 1, 0.88); roof.position.y = 5.6;
      const win = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.4), hutLanternMat);
      win.position.set(0, 2.2, 3.45);
      hut.add(walls, roof, win);
      this.scene.add(hut);
    }

    // Groomed snow track + snow boulders
    const track = new THREE.Mesh(
      new THREE.RingGeometry(36, 43, 36),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.9, side: THREE.DoubleSide })
    );
    track.rotation.x = -Math.PI / 2;
    track.position.set(cx, this.sampleTerrainHeight(cx, cz) + 0.14, cz);
    this.scene.add(track);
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
    leafMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.windUniforms.uTime;
      shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n  float wSway = max(0.0, position.y + 3.0) * 0.045;\n  transformed.x += sin(uTime * 2.1 + position.y) * wSway;'
      );
    };
    leafMat.customProgramCacheKey = () => 'chinar_wind_v1';
    this.chinarCardA = new THREE.InstancedMesh(new THREE.PlaneGeometry(7.2, 6.8), leafMat, treeCount);
    this.chinarCardB = new THREE.InstancedMesh(new THREE.PlaneGeometry(7.2, 6.8), leafMat, treeCount);
    const d = new THREE.Object3D();
    for (let i = 0; i < treeCount; i++) {
      const ang = i * 2.39996, rad = 46 + (i % 42) * 24;
      const tx = Math.cos(ang) * rad, tz = 240 + Math.sin(ang) * rad;
      if (this.isWaterAt(tx, tz)) continue;
      const ty = this.sampleTerrainHeight(tx, tz);
      d.position.set(tx, ty + 2.7, tz); d.rotation.set(0, 0, 0); d.updateMatrix(); trunks.setMatrixAt(i, d.matrix);
      d.position.set(tx, ty + 6.8, tz); d.rotation.set(0, i * 0.7, 0); d.updateMatrix(); this.chinarCardA.setMatrixAt(i, d.matrix);
      d.rotation.set(0, i * 0.7 + Math.PI / 2, 0); d.updateMatrix(); this.chinarCardB.setMatrixAt(i, d.matrix);
    }
    this.scene.add(trunks, this.chinarCardA, this.chinarCardB);

    // Wind-swaying Kashmiri lakeside grass & reeds
    const grassCount = 260;
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x4d7c3f, roughness: 0.85, side: THREE.DoubleSide });
    applyWindSway(grassMat, this.kShaders.uTime, 0.24, 'kashmir-grass-wind-v1');
    const grassMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.95, 1.35), grassMat, grassCount);
    for (let i = 0; i < grassCount; i++) {
      const gx = 980 + ((i * 37) % 140) - (i > 180 ? 1150 : 0);
      const gz = -160 - ((i * 61) % 720) + (i > 180 ? 780 : 0);
      if (this.isWaterAt(gx, gz)) continue;
      d.position.set(gx, this.sampleTerrainHeight(gx, gz) + 0.55, gz);
      d.rotation.set(0, (i * 1.1) % Math.PI, 0);
      d.scale.setScalar(0.8 + (i % 3) * 0.25);
      d.updateMatrix();
      grassMesh.setMatrixAt(i, d.matrix);
    }
    this.scene.add(grassMesh);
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

    // Wind-blown autumn Chinar leaves (subtle non-intrusive drift)
    const lPos = new Float32Array(70 * 3);
    for (let i = 0; i < 70; i++) {
      lPos[i * 3] = (Math.random() - 0.5) * 120;
      lPos[i * 3 + 1] = 2 + Math.random() * 14;
      lPos[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
    this.chinarLeaves = new THREE.Points(lGeo, new THREE.PointsMaterial({ color: 0xea580c, size: 0.24, transparent: true, opacity: 0.65 }));
    this.scene.add(this.chinarLeaves);
  }

  public setTimeAndWeather(timeOfDay: number, weather: WeatherMode) {
    this.timeOfDay = timeOfDay;
    this.weatherMode = weather;
    this.applyTimeAndWeather();
  }

  public setSeason(season: SeasonMode) {
    this.seasonMode = season;
    if (season === 'winter') this.weatherMode = 'snow';
    else if (this.weatherMode === 'snow') this.weatherMode = 'clear';
    if (this.chinarLeaves) this.chinarLeaves.visible = season === 'autumn' || season === 'spring';
    this.applyTimeAndWeather();
  }

  public setBlackout(active: boolean) {
    this.pddBlackout = active;
    this.applyTimeAndWeather();
  }

  public isHeadlightsTime(): boolean {
    const t = this.weatherMode === 'golden' ? 17.6 : this.timeOfDay;
    return this.pddBlackout || this.weatherMode === 'rain' || t < 7.5 || t > 16.8;
  }

  private applyTimeAndWeather() {
    const t = this.weatherMode === 'golden' ? 17.65 : this.timeOfDay;
    const sunAngle = ((t - 6) / 12) * Math.PI;
    const isDay = t >= 6 && t <= 19.0;
    const elev = Math.max(0.14, Math.sin(sunAngle));
    this.sunLight.position.set(Math.cos(sunAngle) * 700, elev * 750, -520);
    this.kShaders.uSunDir.value.copy(this.sunLight.position).normalize();

    let skyHex = 0x7cb7e8;
    let waterReflectionHex = 0x56bce8;
    const isSunset = t >= 16.4 || t <= 7.6 || this.weatherMode === 'golden';
    if (!isDay) {
      skyHex = 0x091124;
      waterReflectionHex = 0x1e3a5f;
      this.sunLight.intensity = 0.42;
      this.sunLight.color.setHex(0x8aa8d6);
      this.ambientLight.intensity = this.pddBlackout ? 0.16 : 0.36;
    } else if (isSunset) {
      // Signature GTA: Vice City warm peach-pink-violet sunset palette
      skyHex = 0xd9737a;
      waterReflectionHex = 0xf08c78;
      this.sunLight.intensity = 2.25;
      this.sunLight.color.setHex(0xffae63);
      this.ambientLight.intensity = 0.62;
    } else {
      this.sunLight.intensity = 2.15;
      this.sunLight.color.setHex(0xfff4de);
      this.ambientLight.intensity = 0.64;
    }

    if (this.weatherMode === 'rain') { skyHex = 0x475569; waterReflectionHex = 0x64748b; }
    if (this.weatherMode === 'snow') { skyHex = 0xb8c8d8; waterReflectionHex = 0x94b8d0; }

    if (this.skyDomeMat) {
      this.skyDomeMat.uniforms.uSunsetAmount.value = isSunset ? 1.0 : 0.15;
      this.skyDomeMat.uniforms.uNightAmount.value = !isDay ? 1.0 : 0.0;
    }
    (this.scene.fog as THREE.FogExp2).color.setHex(skyHex);
    (this.scene.fog as THREE.FogExp2).density = this.weatherMode === 'rain' || this.weatherMode === 'snow' ? 0.00075 : 0.00028;
    this.waterMaterial?.uniforms.uSkyColor.value.setHex(waterReflectionHex);
    this.kShaders.uSkyColor.value.setHex(waterReflectionHex);
    this.kShaders.uSnowAmount.value = (this.weatherMode === 'snow' || this.seasonMode === 'winter') ? 0.92 : this.seasonMode === 'spring' ? 0.14 : 0.28;
    this.kShaders.uRainWet.value = this.weatherMode === 'rain' ? 1.0 : 0.0;
    this.kShaders.uWindowGlow.value = this.pddBlackout ? 0.04 : !isDay ? 0.95 : (t > 16.5 || t < 7.5 || this.weatherMode === 'golden') ? 0.65 : 0.12;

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
    this.windUniforms.uTime.value = elapsed;
    this.kShaders.uTime.value = elapsed;
    if (this.isWaterAt(focusPos.x, focusPos.z)) {
      this.kShaders.uShikaraPos.value.copy(focusPos);
    }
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
