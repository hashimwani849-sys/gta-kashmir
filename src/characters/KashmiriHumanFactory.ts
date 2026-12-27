import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { attachKashmiriPheran, randomPheranStyle, type PheranRigAttachment, type PheranStyle } from './PheranClothing';

export interface FaceIdentity {
  skinHex: string;
  hairHex: number;
  hasBeard: boolean;
  hasMustache: boolean;
  isFemale: boolean;
}

export type HumanAnimState = 'idle' | 'walk' | 'run' | 'crouch' | 'aim' | 'shoot';

export interface RiggedHumanInstance {
  group: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: Record<'idle' | 'walk' | 'run', THREE.AnimationAction | null>;
  currentAnim: HumanAnimState;
  eyelids: THREE.Mesh[];
  jawMesh: THREE.Mesh;
  pheran: PheranRigAttachment;
  setAnim: (anim: HumanAnimState) => void;
  updateVisuals: (dt: number, elapsed: number, speaking: boolean, winterMode: boolean) => void;
}

const SKIN_TONES = ['#e7bfa3', '#dfb190', '#d4a07d', '#eabfa2', '#c8926f', '#e1b596'];
const HAIR_COLORS = [0x171412, 0x29201b, 0x3a2b22, 0x4b4642, 0x111111, 0x231c18];
const faceTexCache = new Map<number, { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture }>();

function buildFaceTexture(variantId: number, id: FaceIdentity) {
  const cached = faceTexCache.get(variantId);
  if (cached) return cached;

  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Base warm Kashmiri skin gradient
  ctx.fillStyle = id.skinHex;
  ctx.fillRect(0, 0, 512, 512);
  const blush = ctx.createRadialGradient(180, 290, 10, 180, 290, 70);
  blush.addColorStop(0, 'rgba(210,90,85,0.22)');
  blush.addColorStop(1, 'rgba(210,90,85,0)');
  ctx.fillStyle = blush;
  ctx.fillRect(100, 220, 312, 140);

  // Eyebrows
  ctx.fillStyle = '#1f1814';
  ctx.fillRect(154, 178, 72, 12);
  ctx.fillRect(286, 178, 72, 12);

  // Eyes (sclera + iris + pupil)
  for (const ex of [190, 322]) {
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(ex, 212, 22, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = variantId % 4 === 0 ? '#3b593f' : '#2e1d12';
    ctx.beginPath();
    ctx.arc(ex, 212, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(ex, 212, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Nose shadow & highlight
  ctx.fillStyle = 'rgba(110,65,45,0.22)';
  ctx.fillRect(248, 215, 16, 68);

  // Lips
  ctx.fillStyle = id.isFemale ? '#a84752' : '#9c5c52';
  ctx.beginPath();
  ctx.ellipse(256, 336, 34, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Beard & mustache stubble
  if (id.hasMustache && !id.isFemale) {
    ctx.fillStyle = '#1a1512';
    ctx.fillRect(212, 310, 88, 13);
  }
  if (id.hasBeard && !id.isFemale) {
    ctx.fillStyle = 'rgba(24,20,17,0.88)';
    ctx.beginPath();
    ctx.arc(256, 320, 124, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.fill();
    // Re-draw mouth over beard
    ctx.fillStyle = '#9c5c52';
    ctx.fillRect(230, 332, 52, 8);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;

  // Skin pore normal map
  const nc = document.createElement('canvas');
  nc.width = 256;
  nc.height = 256;
  const nctx = nc.getContext('2d')!;
  nctx.fillStyle = 'rgb(128,128,255)';
  nctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 600; i++) {
    nctx.fillStyle = i % 2 === 0 ? 'rgb(134,134,250)' : 'rgb(122,122,250)';
    nctx.fillRect((i * 37) % 256, (i * 71) % 256, 2, 2);
  }
  const normalMap = new THREE.CanvasTexture(nc);
  const res = { map, normalMap };
  faceTexCache.set(variantId, res);
  return res;
}

export class KashmiriHumanFactory {
  private soldierGltf: GLTF | null = null;
  private xbotGltf: GLTF | null = null;

  public async loadModels(): Promise<void> {
    const loader = new GLTFLoader();
    const loadOne = (url: string) =>
      new Promise<GLTF | null>((resolve) => {
        loader.load(url, (g) => resolve(g), undefined, () => resolve(null));
      });
    const [s, x] = await Promise.all([
      loadOne('./assets/models/Soldier.glb'),
      loadOne('./assets/models/Xbot.glb'),
    ]);
    this.soldierGltf = s;
    this.xbotGltf = x;
  }

  public createIdentity(seed: number): FaceIdentity {
    const isFemale = seed % 3 === 1;
    return {
      skinHex: SKIN_TONES[seed % SKIN_TONES.length],
      hairHex: HAIR_COLORS[seed % HAIR_COLORS.length],
      hasBeard: !isFemale && seed % 2 === 0,
      hasMustache: !isFemale && seed % 3 !== 2,
      isFemale,
    };
  }

  private createSculptedHead(variantId: number, id: FaceIdentity): { headGroup: THREE.Group; eyelids: THREE.Mesh[]; jaw: THREE.Mesh } {
    const { map, normalMap } = buildFaceTexture(variantId, id);
    const skinMat = new THREE.MeshStandardMaterial({
      map,
      normalMap,
      roughness: 0.52,
      metalness: 0.04,
    });
    const plainSkin = new THREE.MeshStandardMaterial({ color: id.skinHex, roughness: 0.55 });
    const hairMat = new THREE.MeshStandardMaterial({ color: id.hairHex, roughness: 0.85 });

    const headGroup = new THREE.Group();

    // Proportionally scaled contoured cranium + jaw base
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.106, 20, 18), skinMat);
    cranium.scale.set(0.86, 1.06, 0.94);
    cranium.rotation.y = -Math.PI / 2; // Align texture face center (+U=0.5) toward +Z forward
    headGroup.add(cranium);

    // Merge sculpted brow, nose bridge & ears into 1 draw call
    const browG = new THREE.BoxGeometry(0.12, 0.02, 0.04);
    browG.translate(0, 0.028, 0.082);
    const noseG = new THREE.ConeGeometry(0.018, 0.052, 6);
    noseG.rotateX(Math.PI * 0.42); noseG.translate(0, 0.004, 0.106);
    const lEarG = new THREE.SphereGeometry(0.022, 8, 8);
    lEarG.scale(0.45, 1.1, 0.7); lEarG.translate(-0.094, 0, 0);
    const rEarG = new THREE.SphereGeometry(0.022, 8, 8);
    rEarG.scale(0.45, 1.1, 0.7); rEarG.translate(0.094, 0, 0);
    const featM = mergeGeometries([browG.toNonIndexed(), noseG.toNonIndexed(), lEarG.toNonIndexed(), rEarG.toNonIndexed()], false);
    if (featM) headGroup.add(new THREE.Mesh(featM, plainSkin));

    // Articulated jaw/chin (moves slightly when speaking)
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), plainSkin);
    jaw.scale.set(0.84, 0.66, 0.9);
    jaw.position.set(0, -0.048, 0.022);
    headGroup.add(jaw);

    // Specular eyes + blink eyelids
    const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.08, clearcoat: 1.0 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x1a120c });
    const eyelids: THREE.Mesh[] = [];
    for (const sx of [-0.032, 0.032]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 10), eyeMat);
      eye.position.set(sx, 0.016, 0.086);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 8), pupilMat);
      pupil.position.set(sx, 0.016, 0.096);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.018, 0.016), plainSkin);
      lid.position.set(sx, 0.024, 0.09);
      lid.scale.y = 0.15;
      eyelids.push(lid);
      headGroup.add(eye, pupil, lid);
    }

    // Full dark hair wrapping crown + back of skull (zero bald patches from behind!)
    if (!id.isFemale) {
      const hair = new THREE.Mesh(new THREE.SphereGeometry(0.114, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.64), hairMat);
      hair.position.set(0, 0.012, -0.012);
      hair.rotation.x = -0.14;
      headGroup.add(hair);
      if (id.hasBeard) {
        const beard = new THREE.Mesh(new THREE.SphereGeometry(0.076, 12, 10, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.5), hairMat);
        beard.scale.set(0.92, 0.88, 0.98);
        beard.position.set(0, -0.042, 0.03);
        headGroup.add(beard);
      }
    }

    return { headGroup, eyelids, jaw };
  }

  public spawnHuman(seed: number, customStyle?: Partial<PheranStyle>): RiggedHumanInstance {
    const group = new THREE.Group();
    // Prefer Xbot.glb for civilian/protagonist proportions (clean articulated limbs, no military helmet)
    const gltf = this.xbotGltf || this.soldierGltf;

    let mixer: THREE.AnimationMixer;
    const actions: Record<'idle' | 'walk' | 'run', THREE.AnimationAction | null> = { idle: null, walk: null, run: null };

    if (gltf) {
      const clone = SkeletonUtils.clone(gltf.scene);
      // Xbot.glb already faces +Z; only flip Soldier.glb which faces -Z in source
      clone.rotation.y = gltf === this.soldierGltf ? Math.PI : 0;

      // Style rigged skeleton meshes so ZERO pink robot joints or soldier visor ever show!
      const pStylePreview = { ...randomPheranStyle(seed), ...customStyle };
      const coatMat = new THREE.MeshStandardMaterial({ color: pStylePreview.fabricColor, roughness: 0.86, metalness: 0.04 });
      const trouserMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9, metalness: 0.05 });
      const skinFallbackMat = new THREE.MeshStandardMaterial({ color: this.createIdentity(seed).skinHex, roughness: 0.65 });

      clone.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (/visor|helmet|head|eye/i.test(m.name)) {
            m.visible = false;
          } else if (/joints/i.test(m.name)) {
            m.material = trouserMat;
          } else if (/surface/i.test(m.name)) {
            m.material = coatMat;
          } else {
            m.material = gltf === this.soldierGltf ? skinFallbackMat : coatMat;
          }
        }
      });
      // Hide original rig head bone cleanly so our sculpted Kashmiri head replaces it 1:1
      const origHead = clone.getObjectByName('mixamorig:Head');
      if (origHead) origHead.scale.setScalar(0.001);

      group.add(clone);
      mixer = new THREE.AnimationMixer(clone);

      const clips = gltf.animations;
      const findClip = (names: string[]) => clips.find(c => names.some(n => c.name.toLowerCase().includes(n))) || clips[0] || null;
      const cIdle = findClip(['idle']);
      const cWalk = findClip(['walk']);
      const cRun = findClip(['run']);
      if (cIdle) {
        actions.idle = mixer.clipAction(cIdle);
        actions.idle.play(); // Immediately play Idle so NEVER stuck in T-pose!
      }
      if (cWalk) actions.walk = mixer.clipAction(cWalk);
      if (cRun) actions.run = mixer.clipAction(cRun);
      // Force initial skeleton pose evaluation at t=0
      mixer.update(0.016);
    } else {
      const dummyRoot = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.72, 6, 12), new THREE.MeshStandardMaterial({ color: 0x334155 }));
      body.position.y = 0.9;
      dummyRoot.add(body);
      group.add(dummyRoot);
      mixer = new THREE.AnimationMixer(group);
    }

    const identity = this.createIdentity(seed);
    const { headGroup, eyelids, jaw } = this.createSculptedHead(seed % 12, identity);
    headGroup.position.set(0, 1.56, 0.01);
    group.add(headGroup);

    const pStyle = { ...randomPheranStyle(seed), ...customStyle, isFemale: identity.isFemale };
    const pheran = attachKashmiriPheran(group, pStyle);

    let currentAnim: HumanAnimState = 'idle';
    let activeClipKey: 'idle' | 'walk' | 'run' = 'idle';
    const setAnim = (next: HumanAnimState) => {
      if (next === currentAnim) return;
      currentAnim = next;
      const mapped: 'idle' | 'walk' | 'run' = next === 'walk' || next === 'run' ? next : 'idle';
      if (mapped !== activeClipKey) {
        const prevAct = actions[activeClipKey];
        const nextAct = actions[mapped] || actions.idle;
        if (nextAct && prevAct !== nextAct) {
          nextAct.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).play();
          if (prevAct) prevAct.crossFadeTo(nextAct, 0.2, true);
        }
        activeClipKey = mapped;
      }
    };

    let blinkTimer = 1.5 + (seed % 5) * 0.6;
    const updateVisuals = (dt: number, elapsed: number, speaking: boolean, winterMode: boolean) => {
      mixer.update(dt);
      const isCrouch = currentAnim === 'crouch';
      const isAim = currentAnim === 'aim' || currentAnim === 'shoot';
      const targetScaleY = isCrouch ? 0.78 : 1.0;
      group.scale.y += (targetScaleY - group.scale.y) * Math.min(1, dt * 12);
      headGroup.rotation.x = currentAnim === 'shoot' ? -0.14 : isAim ? -0.05 : Math.sin(elapsed * 1.4 + seed) * 0.04;

      // Hem sway synced to movement state
      const swayAmp = currentAnim === 'run' ? 0.14 : currentAnim === 'walk' ? 0.07 : 0.015;
      pheran.hemMesh.rotation.x = Math.sin(elapsed * (currentAnim === 'run' ? 12 : 6.5)) * swayAmp;

      // Eye blink animation
      blinkTimer -= dt;
      const blinking = blinkTimer < 0.11;
      if (blinkTimer <= 0) blinkTimer = 2.4 + Math.random() * 2.5;
      for (const lid of eyelids) {
        lid.scale.y = blinking ? 1.15 : 0.12;
      }

      // Subtle mouth/jaw movement during cutscenes/dialogue
      jaw.position.y = speaking ? -0.062 - Math.abs(Math.sin(elapsed * 14)) * 0.016 : -0.062;

      if (pheran.breathParticles) {
        pheran.breathParticles.visible = winterMode;
        if (winterMode) {
          pheran.breathParticles.position.z = ((elapsed * 0.4 + seed * 0.2) % 0.35);
        }
      }
    };

    return { group, mixer, actions, currentAnim, eyelids, jawMesh: jaw, pheran, setAnim, updateVisuals };
  }
}
