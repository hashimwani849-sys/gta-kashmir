import * as THREE from 'three';

export interface CutsceneShot {
  focus: THREE.Vector3;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  duration: number;
  subtitle: string;
}

/**
 * GTA V style letterbox Cutscene Camera with smooth dolly/orbit framing & skippable subtitles.
 */
export class CinematicCamera {
  public active = false;
  public subtitle = '';
  private timer = 0;
  private shot: CutsceneShot | null = null;
  private onComplete?: () => void;

  public start(shot: CutsceneShot, onComplete?: () => void) {
    this.shot = shot;
    this.subtitle = shot.subtitle;
    this.timer = 0;
    this.active = true;
    this.onComplete = onComplete;
  }

  public skip() {
    if (!this.active) return;
    this.active = false;
    this.subtitle = '';
    const cb = this.onComplete;
    this.onComplete = undefined;
    cb?.();
  }

  public update(dt: number, camera: THREE.PerspectiveCamera) {
    if (!this.active || !this.shot) return;
    this.timer += dt;
    const t = Math.min(1, this.timer / Math.max(0.2, this.shot.duration));
    // Smooth cubic ease in-out dolly
    const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    camera.position.lerpVectors(this.shot.startPos, this.shot.endPos, ease);
    camera.lookAt(this.shot.focus);
    if (this.timer >= this.shot.duration) {
      this.skip();
    }
  }
}
