import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { VehicleKind } from '../types/game';

export interface BuiltVehicleMeshes {
  group: THREE.Group;
  bodyPivot: THREE.Group; // Tilts & squats on suspension sag
  wheels: THREE.Mesh[];
  rotor?: THREE.Group;
  lightbarRed?: THREE.Mesh;
  lightbarBlue?: THREE.Mesh;
  brakeMat: THREE.MeshStandardMaterial;
  paintMat: THREE.MeshPhysicalMaterial;
  headlightCones?: THREE.Mesh[];
  glassMat?: THREE.MeshPhysicalMaterial;
  neonLight?: THREE.Mesh;
  plateMesh?: THREE.Mesh;
  isBoat: boolean;
  isHeli: boolean;
}

function makeDecalTex(lines: string[], bg: string, fg: string, w = 256, h = 64): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `bold ${lines.length > 1 ? 18 : 26}px Impact, Arial, sans-serif`;
  lines.forEach((ln, i) => {
    const y = ((i + 1) / (lines.length + 1)) * h;
    ctx.fillText(ln, w / 2, y);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createExtrudedProfile(pts: [number, number][], width: number, bevel = 0.08): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.rotateY(Math.PI / 2); // Map 2D X->Z forward, Y->Y up, extrude along X
  geo.center();
  return geo;
}

const sharedTireMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.88 });
const sharedRimMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, metalness: 0.85, roughness: 0.22 });
const sharedWheelGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
sharedWheelGeo.rotateZ(Math.PI / 2);

function makeWheelMesh(radius = 0.42, width = 0.28): THREE.Mesh {
  const tire = new THREE.Mesh(sharedWheelGeo, sharedTireMat);
  tire.scale.set(width, radius, radius);
  const rim = new THREE.Mesh(sharedWheelGeo, sharedRimMat);
  rim.scale.set(1.06, 0.62, 0.62);
  tire.add(rim);
  return tire;
}

const sharedShadowMat: { val: THREE.MeshBasicMaterial | null } = { val: null };
const sharedConeGeo = new THREE.ConeGeometry(0.62, 5.4, 12, 1, true);
sharedConeGeo.rotateX(-Math.PI / 2); // Base flares toward +Z forward, apex starts at -Z
sharedConeGeo.translate(0, 0, 2.7); // Apex right at vehicle lamp pointing forward (+Z)
const sharedConeMat = new THREE.MeshBasicMaterial({
  color: 0xfef3c7,
  transparent: true,
  opacity: 0.065,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide,
});

function makeHeadlightCones(xs: number[], y: number, z: number): THREE.Mesh[] {
  return xs.map(x => {
    const c = new THREE.Mesh(sharedConeGeo, sharedConeMat);
    c.position.set(x, y, z);
    c.visible = false;
    return c;
  });
}

function makeContactShadow(w: number, len: number): THREE.Mesh {
  if (!sharedShadowMat.val) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, 'rgba(0,0,0,0.62)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    sharedShadowMat.val = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), sharedShadowMat.val);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.04;
  return m;
}

export class VehicleFactory {
  constructor(
    private ferrariGltf: GLTF | null = null,
    private motoGltf: GLTF | null = null,
    private truckYellowGltf: GLTF | null = null,
    private truckGreenGltf: GLTF | null = null
  ) {}

  public build(kind: VehicleKind, colorHex: number, plateText = 'JK-01 T 4921'): BuiltVehicleMeshes {
    const group = new THREE.Group();
    const bodyPivot = new THREE.Group();
    group.add(bodyPivot);

    const wheels: THREE.Mesh[] = [];
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      metalness: 0.42,
      roughness: 0.24,
      clearcoat: 0.88,
      clearcoatRoughness: 0.14,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.2,
      roughness: 0.08,
      transmission: 0.35,
      transparent: true,
      opacity: 0.84,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.72 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.9, roughness: 0.18 });
    const brakeMat = new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: 0xef4444, emissiveIntensity: 0.3 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfef9c3, emissiveIntensity: 1.5 });
    const fogMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xfacc15, emissiveIntensity: 1.2 });

    let lightbarRed: THREE.Mesh | undefined;
    let lightbarBlue: THREE.Mesh | undefined;
    let rotor: THREE.Group | undefined;
    let plateMesh: THREE.Mesh | undefined;

    if (kind === 'supercar' && this.ferrariGltf) {
      const fClone = this.ferrariGltf.scene.clone(true);
      fClone.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          const matName = (m.material as THREE.Material)?.name?.toLowerCase() || '';
          if (matName.includes('body') || matName.includes('paint')) m.material = paintMat;
          if (m.name.toLowerCase().includes('wheel')) wheels.push(m);
        }
      });
      bodyPivot.add(fClone);
      group.add(makeContactShadow(2.4, 4.9));
      const neon = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 3.6), new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.0, side: THREE.DoubleSide }));
      neon.rotation.x = -Math.PI / 2;
      neon.position.y = 0.06;
      group.add(neon);
      return { group, bodyPivot, wheels, brakeMat, paintMat, neonLight: neon, isBoat: false, isHeli: false };
    }

    if (kind === 'shikara') {
      // Sculpted wooden Kashmiri Shikara hull with pointed upturned bow/stern, patterned canopy, cushions & Khoor paddle
      const hullPts: [number, number][] = [
        [-3.4, 0.92], [-2.5, 0.14], [-1.4, 0.0], [1.4, 0.0], [2.7, 0.16], [3.65, 1.08],
        [3.15, 1.12], [2.2, 0.56], [-2.1, 0.56], [-3.0, 0.98]
      ];
      const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b3a1b, roughness: 0.56 });
      const hull = new THREE.Mesh(createExtrudedProfile(hullPts, 1.58, 0.07), woodMat);
      hull.position.y = 0.52;
      const gunwaleL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 5.2), new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.5 }));
      gunwaleL.position.set(-0.78, 0.88, 0);
      const gunwaleR = gunwaleL.clone(); gunwaleR.position.x = 0.78;
      // Arched walnut roof canopy + patterned red/gold curtains + plush cushions
      const canopy = new THREE.Mesh(
        createExtrudedProfile([[-1.35, 0], [1.35, 0], [1.1, 0.24], [0, 0.34], [-1.1, 0.24]], 1.48, 0.04),
        new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.68 })
      );
      canopy.position.set(0, 1.98, -0.2);
      const fringe = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.16, 2.58), new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.72 }));
      fringe.position.set(0, 1.88, -0.2);
      const cushion = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.24, 2.3), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.75 }));
      cushion.position.set(0, 0.68, -0.15);
      for (const px of [-0.66, 0.66]) {
        for (const pz of [-1.25, 0.85]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 1.24, 8), woodMat);
          post.position.set(px, 1.34, pz);
          bodyPivot.add(post);
        }
      }
      // Carved wooden Khoor paddle resting on the stern deck
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.1, 8), woodMat);
      shaft.rotation.z = 0.32; shaft.rotation.x = Math.PI / 2; shaft.position.set(0.55, 0.84, -1.35);
      bodyPivot.add(hull, gunwaleL, gunwaleR, canopy, fringe, cushion, shaft);
      return { group, bodyPivot, wheels, brakeMat, paintMat, isBoat: true, isHeli: false };
    }

    if (kind === 'chopper') {
      const fusePts: [number, number][] = [[-2.6, 0.6], [-1.2, 0.2], [1.8, 0.25], [2.7, 0.85], [1.8, 1.75], [-0.9, 1.85], [-2.5, 1.0]];
      const fuse = new THREE.Mesh(createExtrudedProfile(fusePts, 1.75, 0.16), paintMat);
      fuse.position.y = 1.45;
      const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, 4.2, 10), paintMat);
      tail.rotation.x = Math.PI / 2;
      tail.position.set(0, 1.6, -3.5);
      const cabinGlass = new THREE.Mesh(new THREE.SphereGeometry(1.05, 14, 12, 0, Math.PI, 0, Math.PI * 0.65), glassMat);
      cabinGlass.position.set(0, 1.5, 1.35);
      for (const sx of [-0.9, 0.9]) {
        const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.6, 8), trimMat);
        skid.rotation.x = Math.PI / 2;
        skid.position.set(sx, 0.25, 0.2);
        bodyPivot.add(skid);
      }
      rotor = new THREE.Group();
      rotor.position.set(0, 2.55, 0);
      const b1 = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.05, 0.28), trimMat);
      const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 8.8), trimMat);
      rotor.add(b1, b2);
      bodyPivot.add(fuse, tail, cabinGlass, rotor);
      group.add(makeContactShadow(3.0, 5.2));
      return { group, bodyPivot, wheels, rotor, brakeMat, paintMat, isBoat: false, isHeli: true };
    }

    if (kind === 'ambassador') {
      // Classic Rounded Black Hindustan Ambassador (sculpted dome hood, curved fenders, chrome grille & round headlamps)
      const ambPts: [number, number][] = [
        [-2.15, 0.34], [2.15, 0.34], [2.22, 0.72], [1.95, 0.96], [1.05, 1.02],
        [0.52, 1.48], [-0.72, 1.48], [-1.52, 0.98], [-2.12, 0.84]
      ];
      const shell = new THREE.Mesh(createExtrudedProfile(ambPts, 1.66, 0.14), paintMat);
      shell.position.y = 0.88;
      const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.4, 1.52), glassMat);
      cabGlass.position.set(0, 1.24, -0.15);
      const frontWindshield = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 0.48), glassMat);
      frontWindshield.rotation.x = -0.45;
      frontWindshield.position.set(0, 1.24, 0.82);
      const rearWindshield = new THREE.Mesh(new THREE.PlaneGeometry(1.34, 0.42), glassMat);
      rearWindshield.rotation.y = Math.PI;
      rearWindshield.rotation.x = -0.5;
      rearWindshield.position.set(0, 1.22, -1.16);
      // Iconic horizontal chrome grille, side mirrors, steering wheel & chrome bumpers
      const grille = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.3, 0.14), chromeMat);
      grille.position.set(0, 0.68, 2.22);
      const bF = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.82, 10), chromeMat);
      bF.rotation.z = Math.PI / 2; bF.position.set(0, 0.4, 2.28);
      const bR = bF.clone(); bR.position.z = -2.24;
      for (const mx of [-0.96, 0.96]) {
        const mir = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.08), chromeMat);
        mir.position.set(mx, 1.08, 0.64);
        bodyPivot.add(mir);
      }
      bodyPivot.add(shell, cabGlass, frontWindshield, rearWindshield, grille, bF, bR);

      for (const sx of [-0.66, 0.66]) {
        const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 14), headMat);
        hl.rotation.x = Math.PI / 2; hl.position.set(sx, 0.82, 2.16);
        const ind = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), fogMat);
        ind.position.set(sx, 0.62, 2.2);
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.08), brakeMat);
        tl.position.set(sx, 0.78, -2.18);
        bodyPivot.add(hl, ind, tl);
      }
      const plateTex = makeDecalTex([plateText], '#f8fafc', '#111827', 256, 56);
      plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.16), new THREE.MeshBasicMaterial({ map: plateTex }));
      plateMesh.position.set(0, 0.46, 2.31);
      bodyPivot.add(plateMesh);

      for (const [x, z] of [[-0.86, 1.32], [0.86, 1.32], [-0.86, -1.32], [0.86, -1.32]]) {
        const w = makeWheelMesh(0.36, 0.24);
        w.position.set(x, 0.36, z);
        group.add(w);
        wheels.push(w);
      }
      const headlightCones = makeHeadlightCones([-0.66, 0.66], 0.82, 2.2);
      headlightCones.forEach(c => bodyPivot.add(c));
      group.add(makeContactShadow(2.2, 4.6));
      return { group, bodyPivot, wheels, brakeMat, paintMat, headlightCones, glassMat, plateMesh, isBoat: false, isHeli: false };
    }

    if (kind === 'snowmobile') {
      // Camo Mountain Snowmobile (dual front skis, rear rubber track, windshield, rear rack + duffle bag)
      const cowlPts: [number, number][] = [[-1.35, 0.42], [0.95, 0.42], [1.45, 0.76], [0.75, 1.05], [-0.35, 0.92], [-1.3, 0.85]];
      const cowl = new THREE.Mesh(createExtrudedProfile(cowlPts, 0.72, 0.08), paintMat);
      cowl.position.y = 0.72;
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.05), glassMat);
      windshield.position.set(0, 1.18, 0.72);
      windshield.rotation.x = -0.55;
      const track = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.34, 1.45), trimMat);
      track.position.set(0, 0.22, -0.65);
      const duffle = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.4, 6, 10), new THREE.MeshStandardMaterial({ color: 0x4b5320, roughness: 0.9 }));
      duffle.rotation.z = Math.PI / 2;
      duffle.position.set(0, 1.02, -1.05);
      bodyPivot.add(cowl, windshield, track, duffle);
      for (const sx of [-0.52, 0.52]) {
        const ski = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.25), trimMat);
        ski.position.set(sx, 0.08, 1.18);
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.55, 8), chromeMat);
        strut.position.set(sx * 0.78, 0.34, 1.05);
        strut.rotation.z = sx > 0 ? -0.35 : 0.35;
        bodyPivot.add(ski, strut);
      }
      group.add(makeContactShadow(1.3, 2.9));
      return { group, bodyPivot, wheels, brakeMat, paintMat, isBoat: false, isHeli: false };
    }

    if (kind === 'cruiser' || kind === 'superbike') {
      const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.55, 6, 12), paintMat);
      tank.rotation.x = Math.PI / 2;
      tank.position.set(0, 0.92, 0.15);
      const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.65, 6, 10), trimMat);
      seat.rotation.x = Math.PI / 2;
      seat.position.set(0, 0.78, -0.38);
      const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.36, 12), chromeMat);
      eng.rotation.z = Math.PI / 2;
      eng.position.set(0, 0.55, 0.05);
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.4, 8), chromeMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(0.24, 0.42, -0.45);
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), headMat);
      hl.position.set(0, 0.98, 0.75);
      bodyPivot.add(tank, seat, eng, pipe, hl);
      for (const wz of [0.76, -0.76]) {
        const w = makeWheelMesh(0.36, 0.18);
        w.position.set(0, 0.36, wz);
        group.add(w);
        wheels.push(w);
      }
      group.add(makeContactShadow(1.0, 2.2));
      return { group, bodyPivot, wheels, brakeMat, paintMat, isBoat: false, isHeli: false };
    }

    if (kind === 'auto') {
      const bodyPts: [number, number][] = [[-1.18, 0.25], [1.18, 0.25], [1.24, 0.95], [0.68, 1.78], [-1.12, 1.78]];
      const cabin = new THREE.Mesh(createExtrudedProfile(bodyPts, 1.34, 0.07), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 }));
      cabin.position.y = 1.02;
      const frontCowling = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.72, 0.65), paintMat);
      frontCowling.position.set(0, 0.68, 0.98);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.82, 1.95), new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85 }));
      canopy.position.set(0, 1.56, -0.18);
      const hl = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.1, 10), headMat);
      hl.rotation.x = Math.PI / 2;
      hl.position.set(0, 0.64, 1.34);
      bodyPivot.add(cabin, frontCowling, canopy, hl);
      const wCoords: [number, number][] = [[0, 1.02], [-0.66, -0.82], [0.66, -0.82]];
      for (const [wx, wz] of wCoords) {
        const w = makeWheelMesh(0.28, 0.16);
        w.position.set(wx, 0.28, wz);
        group.add(w);
        wheels.push(w);
      }
      group.add(makeContactShadow(1.6, 2.6));
      return { group, bodyPivot, wheels, brakeMat, paintMat, isBoat: false, isHeli: false };
    }

    if (kind === 'splendor') {
      if (this.motoGltf) {
        const mc = this.motoGltf.scene.clone(true);
        mc.scale.setScalar(2.6);
        mc.position.y = 0.78;
        mc.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            const mat = (Array.isArray(m.material) ? m.material[0] : m.material)?.clone() as THREE.MeshStandardMaterial | undefined;
            if (mat && mat.color) {
              mat.color.lerp(new THREE.Color(colorHex), 0.35);
              mat.roughness = 0.25;
              mat.metalness = 0.35;
              m.material = mat;
            }
          }
        });
        bodyPivot.add(mc);
        const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.15, 8), chromeMat);
        exhaust.rotation.x = Math.PI / 2;
        exhaust.position.set(0.22, 0.36, -0.35);
        bodyPivot.add(exhaust);
        group.add(makeContactShadow(1.0, 2.2));
        return { group, bodyPivot, wheels, brakeMat, paintMat, isBoat: false, isHeli: false };
      }
      // Fallback sculpted bike
      const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.42, 6, 10), paintMat);
      tank.rotation.x = Math.PI / 2;
      tank.position.set(0, 0.88, 0.18);
      const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.56, 6, 10), trimMat);
      seat.rotation.x = Math.PI / 2;
      seat.position.set(0, 0.77, -0.38);
      bodyPivot.add(tank, seat);
      for (const wz of [0.74, -0.74]) {
        const w = makeWheelMesh(0.33, 0.13);
        w.position.set(0, 0.33, wz);
        group.add(w);
        wheels.push(w);
      }
      group.add(makeContactShadow(0.95, 2.1));
      return { group, bodyPivot, wheels, brakeMat, paintMat, isBoat: false, isHeli: false };
    }

    if (kind === 'eauto') {
      // Srinagar Green & White Battery E-Auto
      const lower = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.62, 2.45), new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.48 }));
      lower.position.set(0, 0.62, -0.08);
      const wind = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.68), glassMat);
      wind.rotation.x = -0.28;
      wind.position.set(0, 1.24, 0.94);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.12, 2.25), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 }));
      roof.position.set(0, 1.66, -0.15);
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.08), headMat);
      hl.position.set(0, 0.68, 1.18);
      bodyPivot.add(lower, wind, roof, hl);
      for (const px of [-0.64, 0.64]) {
        for (const pz of [0.72, -1.05]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.85, 6), trimMat);
          post.position.set(px, 1.26, pz);
          bodyPivot.add(post);
        }
      }
      for (const [wx, wz] of [[0, 1.05], [-0.64, -0.85], [0.64, -0.85]] as [number, number][]) {
        const w = makeWheelMesh(0.26, 0.15);
        w.position.set(wx, 0.26, wz);
        group.add(w);
        wheels.push(w);
      }
      group.add(makeContactShadow(1.5, 2.6));
      return { group, bodyPivot, wheels, brakeMat, paintMat, isBoat: false, isHeli: false };
    }

    if (kind === 'smartbus') {
      // Beveled Sculpted Srinagar Smart City Coach (rounded roofline, cream livery, AC pods, tail/headlamps)
      const busPts: [number, number][] = [
        [-3.75, 0.35], [3.75, 0.35], [3.82, 1.35], [3.54, 2.66], [-3.62, 2.66], [-3.78, 1.48],
      ];
      const busHull = new THREE.Mesh(createExtrudedProfile(busPts, 2.2, 0.14), paintMat);
      busHull.position.set(0, 1.54, 0);
      const creamStripe = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.56, 7.55), new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.48 }));
      creamStripe.position.set(0, 1.04, 0);
      const windows = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.88, 6.7), glassMat);
      windows.position.set(0, 2.02, 0.08);
      const acPod = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.24, 2.8), new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.55 }));
      acPod.position.set(0, 2.94, -0.4);
      const routeTex = makeDecalTex(['SRINAGAR SMART BUS', 'LAL CHOWK — HAZRATBAL'], '#111827', '#f59e0b', 256, 64);
      const routeSign = new THREE.Mesh(new THREE.PlaneGeometry(1.65, 0.34), new THREE.MeshBasicMaterial({ map: routeTex }));
      routeSign.position.set(0, 2.48, 3.84);
      const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.2), new THREE.MeshBasicMaterial({ map: makeDecalTex([plateText], '#f8fafc', '#111827', 256, 56) }));
      rearPlate.rotation.y = Math.PI;
      rearPlate.position.set(0, 0.62, -3.9);
      for (const bx of [-0.84, 0.84]) {
        const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.08), brakeMat);
        tl.position.set(bx, 0.92, -3.88);
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.08), headMat);
        hl.position.set(bx, 0.84, 3.88);
        bodyPivot.add(tl, hl);
      }
      bodyPivot.add(busHull, creamStripe, windows, acPod, routeSign, rearPlate);
      for (const [wx, wz] of [[-1.1, 2.35], [1.1, 2.35], [-1.1, -2.35], [1.1, -2.35]] as [number, number][]) {
        const w = makeWheelMesh(0.48, 0.32);
        w.position.set(wx, 0.48, wz);
        group.add(w);
        wheels.push(w);
      }
      group.add(makeContactShadow(2.5, 7.9));
      return { group, bodyPivot, wheels, brakeMat, paintMat, isBoat: false, isHeli: false };
    }

    if (kind === 'tonga') {
      // Heritage Kashmiri Horse Tonga Cart
      const cartBed = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 1.85), new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 }));
      cartBed.position.set(0, 0.88, -0.45);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.14, 1.65), paintMat);
      canopy.position.set(0, 2.08, -0.5);
      const horseBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 1.15, 6, 10), new THREE.MeshStandardMaterial({ color: 0x4a2c1d, roughness: 0.82 }));
      horseBody.rotation.x = Math.PI / 2;
      horseBody.position.set(0, 1.05, 1.55);
      const horseNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.72, 8), new THREE.MeshStandardMaterial({ color: 0x4a2c1d, roughness: 0.82 }));
      horseNeck.rotation.x = 0.45;
      horseNeck.position.set(0, 1.48, 2.18);
      for (const lx of [-0.18, 0.18]) {
        for (const lz of [1.15, 1.95]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.9, 6), new THREE.MeshStandardMaterial({ color: 0x3b2216, roughness: 0.85 }));
          leg.position.set(lx, 0.45, lz);
          bodyPivot.add(leg);
        }
      }
      bodyPivot.add(cartBed, canopy, horseBody, horseNeck);
      for (const wx of [-0.88, 0.88]) {
        const w = makeWheelMesh(0.62, 0.12);
        w.position.set(wx, 0.62, -0.5);
        group.add(w);
        wheels.push(w);
      }
      group.add(makeContactShadow(1.8, 3.8));
      return { group, bodyPivot, wheels, brakeMat, paintMat, isBoat: false, isHeli: false };
    }

    if ((kind === 'armored' || kind === 'swat') && (this.truckYellowGltf || this.truckGreenGltf)) {
      const baseGltf = kind === 'armored' ? (this.truckYellowGltf || this.truckGreenGltf)! : (this.truckGreenGltf || this.truckYellowGltf)!;
      const tc = baseGltf.scene.clone(true);
      tc.scale.setScalar(2.65);
      tc.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          const mat = (Array.isArray(m.material) ? m.material[0] : m.material)?.clone() as THREE.MeshStandardMaterial | undefined;
          if (mat && mat.color) {
            mat.color.lerp(new THREE.Color(kind === 'swat' ? 0x0f172a : 0x334155), 0.55);
            mat.roughness = 0.28;
            mat.metalness = 0.35;
            m.material = mat;
          }
        }
      });
      bodyPivot.add(tc);
      if (kind === 'swat') {
        lightbarRed = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.28), new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 1.4 }));
        lightbarRed.position.set(-0.3, 2.18, 0.25);
        lightbarBlue = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.14, 0.28), new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 1.4 }));
        lightbarBlue.position.set(0.3, 2.18, 0.25);
        bodyPivot.add(lightbarRed, lightbarBlue);
      }
      group.add(makeContactShadow(2.4, 5.1));
      return { group, bodyPivot, wheels, lightbarRed, lightbarBlue, brakeMat, paintMat, isBoat: false, isHeli: false };
    }

    // Sculpted SUV / Tata Sumo / Sedan / Hatchback / Police / SWAT / Armored Van
    const isSumo = kind === 'sumo';
    const isTall = isSumo || kind === 'suv' || kind === 'police' || kind === 'swat' || kind === 'armored';
    const len = kind === 'swat' || kind === 'armored' ? 5.2 : isSumo ? 4.55 : kind === 'hatchback' ? 3.7 : 4.4;
    const wid = isSumo || kind === 'swat' ? 1.88 : 1.82;

    // Beveled sculpted silhouette profile (hood -> windshield -> roofline -> tailgate)
    const profile: [number, number][] = isTall
      ? [[-len * 0.48, 0.36], [len * 0.48, 0.36], [len * 0.49, 0.92], [len * 0.22, 1.02], [len * 0.06, 1.66], [-len * 0.44, 1.68], [-len * 0.49, 0.95]]
      : [[-len * 0.48, 0.32], [len * 0.48, 0.32], [len * 0.49, 0.78], [len * 0.2, 0.88], [len * 0.02, 1.38], [-len * 0.32, 1.38], [-len * 0.48, 0.85]];

    const shell = new THREE.Mesh(createExtrudedProfile(profile, wid, 0.11), paintMat);
    shell.position.y = isTall ? 1.06 : 0.88;
    bodyPivot.add(shell);

    // Tinted glass wrap + visible interior seats + side mirrors + sloped windshield
    const glass = new THREE.Mesh(new THREE.BoxGeometry(wid + 0.06, isTall ? 0.56 : 0.44, len * 0.52), glassMat);
    glass.position.set(0, isTall ? 1.44 : 1.18, -0.22);
    const windF = new THREE.Mesh(new THREE.PlaneGeometry(wid * 0.84, isTall ? 0.58 : 0.48), glassMat);
    windF.rotation.x = isTall ? -0.32 : -0.54;
    windF.position.set(0, isTall ? 1.38 : 1.16, len * 0.18);
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 });
    const seats = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.36, 1.6), seatMat);
    seats.position.set(0, 1.0, -0.1);
    for (const mx of [-wid * 0.54, wid * 0.54]) {
      const mir = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.09), trimMat);
      mir.position.set(mx, isTall ? 1.24 : 1.02, len * 0.14);
      bodyPivot.add(mir);
    }
    bodyPivot.add(glass, windF, seats);

    // Recessed grille, headlights, yellow fog lamps & bumpers
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.32, 0.12), trimMat);
    grille.position.set(0, 0.74, len * 0.5);
    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(wid + 0.14, 0.22, 0.24), trimMat);
    bumperF.position.set(0, 0.45, len * 0.5);
    const bumperR = bumperF.clone();
    bumperR.position.z = -len * 0.5;
    bodyPivot.add(grille, bumperF, bumperR);

    for (const sx of [-0.68, 0.68]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 0.08), headMat);
      hl.position.set(sx, 0.78, len * 0.51);
      const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.06, 10), fogMat);
      fl.rotation.x = Math.PI / 2;
      fl.position.set(sx * 0.85, 0.47, len * 0.53);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.08), brakeMat);
      tl.position.set(sx, 0.78, -len * 0.51);
      bodyPivot.add(hl, fl, tl);
    }

    // Hero Tata Sumo Signature Details: Roof carrier + bags, tailgate spare tire, footsteps, mudflaps, decals
    if (isSumo) {
      for (const sx of [-1.02, 1.02]) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.06, 2.2), chromeMat);
        step.position.set(sx, 0.34, 0);
        const flap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.04), trimMat);
        flap.position.set(sx * 0.84, 0.28, -len * 0.42);
        bodyPivot.add(step, flap);
      }
      // Roof rack + strapped bags & Kashmir apple crates
      const rack = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 2.45), trimMat);
      rack.position.set(0, 1.84, -0.25);
      const bag1 = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.32, 0.95), new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.8 }));
      bag1.position.set(-0.22, 2.04, -0.45);
      const crate = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.3, 0.65), new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.85 }));
      crate.position.set(0.32, 2.02, 0.35);
      bodyPivot.add(rack, bag1, crate);

      // Tailgate-mounted spare wheel with cover
      const spare = makeWheelMesh(0.38, 0.24);
      spare.rotation.z = 0;
      spare.rotation.x = Math.PI / 2;
      spare.position.set(0, 0.96, -len * 0.54);
      const cover = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.06, 16), chromeMat);
      cover.rotation.x = Math.PI / 2;
      cover.position.set(0, 0.96, -len * 0.57);
      bodyPivot.add(spare, cover);

      // Decals: JK-01 Plate, HORN OK PLEASE, ALL J&K PERMIT
      const hornTex = makeDecalTex(['HORN OK PLEASE', 'ALL J&K PERMIT • MAA KI DUA'], '#facc15', '#111827', 256, 72);
      const hornSign = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.32), new THREE.MeshBasicMaterial({ map: hornTex }));
      hornSign.rotation.y = Math.PI;
      hornSign.position.set(0, 0.56, -len * 0.52);
      bodyPivot.add(hornSign);
    }

    const plateTex = makeDecalTex([plateText], '#f8fafc', '#111827', 256, 56);
    plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.16), new THREE.MeshBasicMaterial({ map: plateTex }));
    plateMesh.position.set(0, 0.45, len * 0.53);
    const rearPlate = plateMesh.clone();
    rearPlate.rotation.y = Math.PI;
    rearPlate.position.set(0, 0.45, -len * 0.53);
    bodyPivot.add(plateMesh, rearPlate);

    // Police lightbar
    if (kind === 'police' || kind === 'swat') {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.14, 0.32), trimMat);
      bar.position.set(0, 1.84, 0.05);
      lightbarRed = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.34), new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.6 }));
      lightbarRed.position.set(-0.34, 1.86, 0.05);
      lightbarBlue = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.34), new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x3b82f6, emissiveIntensity: 0.6 }));
      lightbarBlue.position.set(0.34, 1.86, 0.05);
      bodyPivot.add(bar, lightbarRed, lightbarBlue);
    }

    // 4 Wheel arches + chrome side beltline trim + rotating rubber tires
    const wz = len * 0.33;
    const wx = wid * 0.52;
    const wRad = isTall ? 0.43 : 0.36;
    const archGeo = new THREE.TorusGeometry(wRad + 0.08, 0.065, 8, 14, Math.PI);
    for (const [x, z] of [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]]) {
      const w = makeWheelMesh(wRad, 0.28);
      w.position.set(x, wRad, z);
      group.add(w);
      wheels.push(w);

      const flare = new THREE.Mesh(archGeo, trimMat);
      flare.rotation.y = Math.PI / 2;
      flare.position.set(x > 0 ? wid * 0.49 : -wid * 0.49, wRad, z);
      bodyPivot.add(flare);
    }
    for (const sx of [-wid * 0.535, wid * 0.535]) {
      const chromeStrip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, len * 0.78), chromeMat);
      chromeStrip.position.set(sx, 0.68, 0);
      bodyPivot.add(chromeStrip);
    }

    const neon = new THREE.Mesh(
      new THREE.PlaneGeometry(wid * 0.9, len * 0.8),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.0, side: THREE.DoubleSide })
    );
    neon.rotation.x = -Math.PI / 2;
    neon.position.y = 0.05;
    const headlightCones = makeHeadlightCones([-0.68, 0.68], 0.78, len * 0.52);
    headlightCones.forEach(c => bodyPivot.add(c));
    group.add(neon, makeContactShadow(wid + 0.5, len + 0.5));

    return { group, bodyPivot, wheels, lightbarRed, lightbarBlue, brakeMat, paintMat, headlightCones, glassMat, neonLight: neon, plateMesh, isBoat: false, isHeli: false };
  }
}
