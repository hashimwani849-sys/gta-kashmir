import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface PheranStyle {
  fabricColor: number;
  tillaColor: number;
  hasKarakuli: boolean;
  hasBeanieGoggles?: boolean;
  hasAviators?: boolean;
  hasShawl: boolean;
  hasKangri: boolean;
  isFemale: boolean;
  headscarfColor: number;
}

const PHERAN_PALETTE = [
  { name: 'Charcoal Tweed', hex: 0x374151, css: '#374151' },
  { name: 'Kashmiri Maroon', hex: 0x6b1d28, css: '#6b1d28' },
  { name: 'Olive Wool', hex: 0x3f4a3c, css: '#3f4a3c' },
  { name: 'Forest Pine', hex: 0x1e4d3b, css: '#1e4d3b' },
  { name: 'Midnight Navy', hex: 0x1e3252, css: '#1e3252' },
  { name: 'Brown Wool', hex: 0x5c4738, css: '#5c4738' },
  { name: 'Warm Cream', hex: 0xd6cbb8, css: '#d6cbb8' },
];

const fabricTexCache = new Map<string, { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture }>();

function getPheranTextures(colorCss: string, tillaCss: string): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const key = `${colorCss}_${tillaCss}`;
  const cached = fabricTexCache.get(key);
  if (cached) return cached;

  // 512x512 Wool/Tweed + Tilla & Aari embroidery diffuse
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = colorCss;
  ctx.fillRect(0, 0, 512, 512);

  // Woven tweed threads
  for (let y = 0; y < 512; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, y, 512, 2);
  }
  for (let x = 0; x < 512; x += 6) {
    ctx.fillStyle = x % 12 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(x, 0, 2, 512);
  }

  // Golden / Crimson Tilla neckline + chest placket + hem border
  ctx.strokeStyle = tillaCss;
  ctx.lineWidth = 10;
  ctx.strokeRect(216, 12, 80, 175);
  ctx.fillStyle = tillaCss;
  for (let py = 24; py < 180; py += 20) {
    ctx.beginPath();
    ctx.arc(256, py, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  // Aari paisley border along bottom hem
  ctx.fillRect(0, 466, 512, 16);
  ctx.strokeStyle = '#fef3c7';
  ctx.lineWidth = 2;
  for (let x = 16; x < 512; x += 32) {
    ctx.beginPath();
    ctx.arc(x, 452, 9, 0, Math.PI * 2);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;

  // Fabric weave normal map
  const nc = document.createElement('canvas');
  nc.width = 256;
  nc.height = 256;
  const nctx = nc.getContext('2d')!;
  nctx.fillStyle = 'rgb(128,128,255)';
  nctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    for (let x = 0; x < 256; x += 4) {
      const alt = ((x + y) / 4) % 2 === 0;
      nctx.fillStyle = alt ? 'rgb(148,136,248)' : 'rgb(108,120,248)';
      nctx.fillRect(x, y, 2, 2);
    }
  }
  const normalMap = new THREE.CanvasTexture(nc);
  const res = { map, normalMap };
  fabricTexCache.set(key, res);
  return res;
}

export interface PheranRigAttachment {
  root: THREE.Group;
  hemMesh: THREE.Mesh;
  kangriGlow?: THREE.PointLight;
  breathParticles?: THREE.Points;
}

export function attachKashmiriPheran(targetRoot: THREE.Object3D, style: PheranStyle): PheranRigAttachment {
  const paletteEntry = PHERAN_PALETTE.find(p => p.hex === style.fabricColor) || PHERAN_PALETTE[0];
  const tillaCss = `#${style.tillaColor.toString(16).padStart(6, '0')}`;
  const { map, normalMap } = getPheranTextures(paletteEntry.css, tillaCss);

  const woolMat = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  const pheranGroup = new THREE.Group();

  // Slim open-front Kashmiri Pheran coat panels (preserves articulated arms & striding legs!)
  const backCoat = new THREE.CylinderGeometry(0.165, 0.21, 0.72, 12, 1, true, Math.PI * 0.42, Math.PI * 1.16);
  backCoat.scale(1.0, 1, 0.72);
  backCoat.translate(0, 1.02, -0.02);
  const lapelL = new THREE.BoxGeometry(0.06, 0.56, 0.08);
  lapelL.translate(-0.11, 1.12, 0.11);
  const lapelR = new THREE.BoxGeometry(0.06, 0.56, 0.08);
  lapelR.translate(0.11, 1.12, 0.11);
  const upperMerged = mergeGeometries([backCoat.toNonIndexed(), lapelL.toNonIndexed(), lapelR.toNonIndexed()], false);
  if (upperMerged) pheranGroup.add(new THREE.Mesh(upperMerged, woolMat));

  // Open-front split coat tails (never covers the front thighs/legs like a cone!)
  const hemGeo = new THREE.CylinderGeometry(0.20, 0.24, 0.46, 12, 1, true, Math.PI * 0.36, Math.PI * 1.28);
  const hemMesh = new THREE.Mesh(hemGeo, woolMat);
  hemMesh.position.set(0, 0.56, -0.02);
  hemMesh.scale.set(1.0, 1, 0.76);
  pheranGroup.add(hemMesh);

  // Tailored draped Kashmiri shawl (flat shoulder wrap — zero torus life-preserver!)
  if (style.hasShawl) {
    const shawlMat = new THREE.MeshStandardMaterial({ color: 0x4a2c1d, roughness: 0.88 });
    const wrapL = new THREE.BoxGeometry(0.09, 0.42, 0.16);
    wrapL.rotateZ(0.18); wrapL.translate(-0.15, 1.24, 0.02);
    const wrapR = new THREE.BoxGeometry(0.09, 0.42, 0.16);
    wrapR.rotateZ(-0.18); wrapR.translate(0.15, 1.24, 0.02);
    const neckDrape = new THREE.CylinderGeometry(0.125, 0.145, 0.09, 12, 1, true, Math.PI * 0.25, Math.PI * 1.5);
    neckDrape.translate(0, 1.41, -0.01);
    const sm = mergeGeometries([wrapL.toNonIndexed(), wrapR.toNonIndexed(), neckDrape.toNonIndexed()], false);
    if (sm) pheranGroup.add(new THREE.Mesh(sm, shawlMat));
  }

  // Karakuli fur cap, knit beanie + ski goggles, aviators, or female headscarf (proportionally scaled to 0.105 head)
  if (style.hasBeanieGoggles && !style.isFemale) {
    const beanie = new THREE.Mesh(new THREE.SphereGeometry(0.114, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 }));
    beanie.position.set(0, 1.62, -0.01);
    const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.042, 0.05), new THREE.MeshPhysicalMaterial({ color: 0x0f172a, clearcoat: 1, roughness: 0.1 }));
    goggles.position.set(0, 1.63, 0.088);
    pheranGroup.add(beanie, goggles);
  } else if (style.hasKarakuli && !style.isFemale) {
    const furMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.96 });
    const karakuli = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.116, 0.085, 14), furMat);
    karakuli.position.set(0, 1.67, 0);
    karakuli.scale.set(0.95, 1, 1.18);
    pheranGroup.add(karakuli);
  } else if (style.isFemale) {
    const scarfMat = new THREE.MeshStandardMaterial({ color: style.headscarfColor, roughness: 0.78, side: THREE.DoubleSide });
    const scarf = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.65), scarfMat);
    scarf.position.set(0, 1.57, -0.02);
    scarf.rotation.x = -0.22;
    pheranGroup.add(scarf);
  }
  if (style.hasAviators && !style.isFemale) {
    const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x09090b, roughness: 0.06, clearcoat: 1 });
    for (const gx of [-0.032, 0.032]) {
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.008, 10), glassMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(gx, 1.59, 0.105);
      pheranGroup.add(lens);
    }
  }

  // Subtle Kangri firepot pocket glow
  let kangriGlow: THREE.PointLight | undefined;
  if (style.hasKangri) {
    const willowMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9 });
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.04, 0.09, 10), willowMat);
    pot.position.set(0.06, 1.02, 0.16);
    const ember = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 1.8 })
    );
    ember.position.set(0.06, 1.06, 0.16);
    pheranGroup.add(pot, ember);
  }

  // Cold winter breath vapor puff
  const bPos = new Float32Array(12 * 3);
  for (let i = 0; i < 12; i++) {
    bPos[i * 3] = (Math.random() - 0.5) * 0.08;
    bPos[i * 3 + 1] = 1.58 + Math.random() * 0.15;
    bPos[i * 3 + 2] = 0.18 + Math.random() * 0.22;
  }
  const bGeo = new THREE.BufferGeometry();
  bGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
  const breathParticles = new THREE.Points(
    bGeo,
    new THREE.PointsMaterial({ color: 0xe2e8f0, size: 0.06, transparent: true, opacity: 0.35 })
  );
  breathParticles.visible = false;
  pheranGroup.add(breathParticles);

  targetRoot.add(pheranGroup);
  return { root: pheranGroup, hemMesh, kangriGlow, breathParticles };
}

export function randomPheranStyle(seed: number): PheranStyle {
  const pal = PHERAN_PALETTE[seed % PHERAN_PALETTE.length];
  const isFemale = seed % 3 === 1;
  return {
    fabricColor: pal.hex,
    tillaColor: seed % 2 === 0 ? 0xfbbf24 : 0xdc2626,
    hasKarakuli: !isFemale && seed % 4 === 0,
    hasShawl: seed % 2 === 1,
    hasKangri: seed % 3 === 0,
    isFemale,
    headscarfColor: [0x9f1239, 0x0f766e, 0x3730a3, 0xb45309][seed % 4],
  };
}
