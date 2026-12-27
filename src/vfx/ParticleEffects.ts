import * as THREE from 'three';

interface ActiveBurst {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  grow: number;
}

/** Pooled lightweight VFX manager: drift smoke, skidmarks, sparks, muzzle flash & explosions. */
export class ParticleEffects {
  private group = new THREE.Group();
  private pool: THREE.Mesh[] = [];
  private active: ActiveBurst[] = [];
  private skids: THREE.Mesh[] = [];
  private skidIdx = 0;

  private sparkGeo = new THREE.BoxGeometry(0.14, 0.14, 0.36);
  private smokeGeo = new THREE.SphereGeometry(0.45, 6, 6);
  private ringGeo = new THREE.RingGeometry(0.5, 1.4, 18);
  private skidGeo = new THREE.PlaneGeometry(0.38, 1.6);

  private sparkMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.95 });
  private smokeMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.42, depthWrite: false });
  private boomMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false });
  private skidMat = new THREE.MeshBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.45, depthWrite: false });

  private flashLight: THREE.PointLight;
  private flashTimer = 0;

  constructor(private scene: THREE.Scene) {
    this.scene.add(this.group);
    this.flashLight = new THREE.PointLight(0xffb74d, 0, 18);
    this.group.add(this.flashLight);

    for (let i = 0; i < 42; i++) {
      const m = new THREE.Mesh(this.smokeGeo, this.smokeMat);
      m.visible = false;
      this.group.add(m);
      this.pool.push(m);
    }

    for (let i = 0; i < 48; i++) {
      const s = new THREE.Mesh(this.skidGeo, this.skidMat);
      s.rotation.x = -Math.PI / 2;
      s.visible = false;
      this.group.add(s);
      this.skids.push(s);
    }
  }

  private takeMesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh | null {
    const m = this.pool.pop();
    if (!m) return null;
    m.geometry = geo;
    m.material = mat;
    m.visible = true;
    m.scale.setScalar(1);
    return m;
  }

  private glassGeo = new THREE.TetrahedronGeometry(0.11, 0);
  private glassMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe, emissive: 0x38bdf8, emissiveIntensity: 0.25,
    transparent: true, opacity: 0.8, roughness: 0.1, metalness: 0.4,
  });
  private splashMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe, transparent: true, opacity: 0.68, side: THREE.DoubleSide,
  });

  public spawnDriftSmokeAndSkid(x: number, y: number, z: number, yaw: number) {
    const rx = Math.cos(yaw) * 0.72;
    const rz = -Math.sin(yaw) * 0.72;
    for (const side of [-1, 1]) {
      const s = this.skids[this.skidIdx % this.skids.length];
      this.skidIdx++;
      s.position.set(x + rx * side, y + 0.08, z + rz * side);
      s.rotation.set(-Math.PI / 2, 0, yaw);
      s.visible = true;

      const p = this.takeMesh(this.smokeGeo, this.smokeMat);
      if (p) {
        p.position.set(x + rx * side + (Math.random() - 0.5) * 0.35, y + 0.28, z + rz * side + (Math.random() - 0.5) * 0.35);
        this.active.push({ mesh: p, vel: new THREE.Vector3((Math.random() - 0.5) * 1.4, 1.4, (Math.random() - 0.5) * 1.4), life: 0.48, maxLife: 0.48, grow: 2.4 });
      }
    }
  }

  public spawnGlassShatter(x: number, y: number, z: number, count = 8) {
    for (let i = 0; i < count; i++) {
      const m = this.takeMesh(this.glassGeo, this.glassMat);
      if (!m) break;
      m.position.set(x + (Math.random() - 0.5) * 0.6, y, z + (Math.random() - 0.5) * 0.6);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.active.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random() - 0.5) * 9, 2.5 + Math.random() * 4.5, (Math.random() - 0.5) * 9),
        life: 0.45,
        maxLife: 0.45,
        grow: -0.25,
      });
    }
  }

  public spawnWaterSplash(x: number, y: number, z: number) {
    const ring = this.takeMesh(this.ringGeo, this.splashMat);
    if (ring) {
      ring.rotation.set(-Math.PI / 2, 0, 0);
      ring.position.set(x, y + 0.14, z);
      this.active.push({ mesh: ring, vel: new THREE.Vector3(0, 0.25, 0), life: 0.42, maxLife: 0.42, grow: 5.5 });
    }
    this.spawnGlassShatter(x, y + 0.4, z, 4);
  }

  public spawnSparks(x: number, y: number, z: number, count = 6) {
    for (let i = 0; i < count; i++) {
      const m = this.takeMesh(this.sparkGeo, this.sparkMat);
      if (!m) break;
      m.position.set(x, y, z);
      const vx = (Math.random() - 0.5) * 12;
      const vy = 2 + Math.random() * 6;
      const vz = (Math.random() - 0.5) * 12;
      m.lookAt(x + vx, y + vy, z + vz);
      this.active.push({ mesh: m, vel: new THREE.Vector3(vx, vy, vz), life: 0.32, maxLife: 0.32, grow: -0.6 });
    }
  }

  public spawnMuzzleFlash(x: number, y: number, z: number) {
    this.flashLight.position.set(x, y, z);
    this.flashLight.intensity = 6.5;
    this.flashTimer = 0.06;
  }

  public spawnExplosion(x: number, y: number, z: number) {
    this.flashLight.position.set(x, y + 1.5, z);
    this.flashLight.intensity = 14;
    this.flashTimer = 0.22;
    this.spawnSparks(x, y + 0.8, z, 10);
    const ring = this.takeMesh(this.ringGeo, this.boomMat);
    if (ring) {
      ring.rotation.set(-Math.PI / 2, 0, 0);
      ring.position.set(x, y + 0.35, z);
      this.active.push({ mesh: ring, vel: new THREE.Vector3(0, 0.4, 0), life: 0.48, maxLife: 0.48, grow: 14 });
    }
  }

  public update(dt: number) {
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.flashLight.intensity = 0;
    }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const b = this.active[i];
      b.life -= dt;
      if (b.life <= 0) {
        b.mesh.visible = false;
        b.mesh.rotation.set(0, 0, 0);
        this.pool.push(b.mesh);
        this.active.splice(i, 1);
        continue;
      }
      b.mesh.position.addScaledVector(b.vel, dt);
      b.vel.y -= 6.5 * dt;
      const t = 1 - b.life / b.maxLife;
      const sc = Math.max(0.1, 1 + b.grow * t);
      b.mesh.scale.setScalar(sc);
    }
  }
}
