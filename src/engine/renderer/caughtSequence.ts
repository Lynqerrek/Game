import * as THREE from 'three';
import { setCabinetDoorAngles } from '../controller/cabinetFrames';
import { CONTROLLER_CONSTANTS } from '../controller/constants';
import type { StealthController } from '../controller/StealthController';
import type { EnemyMeshHandle } from '../scene/enemyMesh';

export type CaughtPhase = 'none' | 'hit' | 'fall' | 'down';
export type CaughtVariant = 'sideswing' | 'overhead' | 'uppercut' | 'rush' | 'underbed';

export type CaughtPullData = NonNullable<
  ReturnType<StealthController['beginPullOutFromHiding']>
> & {
  duration: number;
};

const CAUGHT_VARIANTS: readonly CaughtVariant[] = [
  'sideswing',
  'overhead',
  'uppercut',
  'rush',
];
let lastCaughtVariant: CaughtVariant | null = null;

function pickCaughtVariant(): CaughtVariant {
  const pool =
    lastCaughtVariant !== null
      ? CAUGHT_VARIANTS.filter((v) => v !== lastCaughtVariant)
      : CAUGHT_VARIANTS;
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  lastCaughtVariant = chosen;
  return chosen;
}

const smooth01 = (v: number): number => {
  const c = Math.max(0, Math.min(1, v));
  return c * c * (3 - 2 * c);
};

const easeOutCubic = (v: number): number => {
  const c = Math.max(0, Math.min(1, v));
  return 1 - Math.pow(1 - c, 3);
};

const easeOutBack = (v: number): number => {
  const c = Math.max(0, Math.min(1, v));
  const s = 1.45;
  const m = c - 1;
  return 1 + (s + 1) * m * m * m + s * m * m;
};

/**
 * Encapsulates the caught/jumpscare camera & attacker choreography sequence:
 * - Phase 0: optional hiding-spot pull-out (chest/locker/cabinet).
 * - Phase 1/2/3: variant-synced weapon swing, attacker lunge (or under-bed prone peek),
 *   player camera collapse, bounce, damped dual-sine shake, and dread FOV zoom.
 */
export class CaughtSequenceController {
  public active = false;
  public variant: CaughtVariant = 'sideswing';

  private timer = 0;
  private startCamX = 0;
  private startCamY = 1.4;
  private startCamZ = 0;
  private floorY = 0.14;
  private attackerX = 0;
  private attackerY = 0;
  private attackerEyeY = 1.48;
  private attackerZ = 0;
  private attackerYaw = 0;
  private attackerMesh: EnemyMeshHandle | null = null;
  private attackerStartX = 0;
  private attackerStartZ = 0;
  private attackerEndX = 0;
  private attackerEndZ = 0;
  private attackerStartRotX = 0;
  private attackerStartRotZ = 0;
  private proneTargetX = 0;
  private proneTargetZ = 0;
  private pull: CaughtPullData | null = null;
  private impactSide = 1;

  private readonly startQuat = new THREE.Quaternion();
  private readonly lookMat = new THREE.Matrix4();
  private readonly targetPos = new THREE.Vector3();
  private readonly targetQuat = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly eulerOffset = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly offsetQuat = new THREE.Quaternion();

  public beginPullOut(
    pullData: NonNullable<ReturnType<StealthController['beginPullOutFromHiding']>>,
    attackerX: number,
    attackerY: number,
    attackerZ: number,
    attackerEyeHeight: number,
    attackerMesh: EnemyMeshHandle | null,
    camera: THREE.PerspectiveCamera,
    startRotX = 0,
    startRotZ = 0,
  ): void {
    this.attackerStartRotX = startRotX;
    this.attackerStartRotZ = startRotZ;
    this.pull = {
      ...pullData,
      duration: pullData.kind === 'chest' ? 0.62 : 0.54,
    };
    this.active = true;
    this.timer = 0;
    this.startCamX = pullData.endX;
    this.startCamY = pullData.endY;
    this.startCamZ = pullData.endZ;
    this.floorY = pullData.floorY + 0.14;
    this.attackerStartX = attackerX;
    this.attackerStartZ = attackerZ;
    this.attackerEndX = pullData.attackerTargetX;
    this.attackerEndZ = pullData.attackerTargetZ;
    this.attackerX = attackerX;
    this.attackerY = attackerY;
    this.attackerEyeY = attackerY + attackerEyeHeight;
    this.attackerZ = attackerZ;
    this.attackerYaw = Math.atan2(
      pullData.endX - pullData.attackerTargetX,
      pullData.endZ - pullData.attackerTargetZ,
    );
    this.attackerMesh = attackerMesh;
    this.variant = pickCaughtVariant();
    this.impactSide = Math.random() < 0.5 ? -1 : 1;
    this.startQuat.copy(camera.quaternion);
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  public beginUnderbed(
    proneTargetX: number,
    proneTargetZ: number,
    attackerX: number,
    attackerZ: number,
    floorY: number,
    attackerMesh: EnemyMeshHandle | null,
    camera: THREE.PerspectiveCamera,
    startRotX = 0,
    startRotZ = 0,
  ): void {
    this.attackerStartRotX = startRotX;
    this.attackerStartRotZ = startRotZ;
    this.pull = null;
    this.proneTargetX = proneTargetX;
    this.proneTargetZ = proneTargetZ;
    this.active = true;
    this.timer = 0;
    this.startCamX = camera.position.x;
    this.startCamY = floorY + CONTROLLER_CONSTANTS.BED_EYE_HEIGHT;
    this.startCamZ = camera.position.z;
    this.floorY = floorY + 0.11;
    this.attackerStartX = attackerX;
    this.attackerStartZ = attackerZ;
    this.attackerEndX = attackerX;
    this.attackerEndZ = attackerZ;
    this.attackerX = attackerX;
    this.attackerY = floorY;
    this.attackerEyeY = floorY + 0.30;
    this.attackerZ = attackerZ;
    this.attackerYaw = Math.atan2(
      camera.position.x - proneTargetX,
      camera.position.z - proneTargetZ,
    );
    this.attackerMesh = attackerMesh;
    this.variant = 'underbed';
    this.impactSide = Math.random() < 0.5 ? -1 : 1;
    this.startQuat.copy(camera.quaternion);
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  public beginStanding(
    attackerX: number,
    attackerY: number,
    attackerZ: number,
    attackerEyeHeight: number,
    playerFeetY: number,
    attackerMesh: EnemyMeshHandle | null,
    camera: THREE.PerspectiveCamera,
    startRotX = 0,
    startRotZ = 0,
  ): void {
    this.attackerStartRotX = startRotX;
    this.attackerStartRotZ = startRotZ;
    this.pull = null;
    this.active = true;
    this.timer = 0;
    this.startCamX = camera.position.x;
    this.startCamY = camera.position.y;
    this.startCamZ = camera.position.z;
    this.floorY = playerFeetY + 0.14;
    this.attackerStartX = attackerX;
    this.attackerStartZ = attackerZ;
    this.attackerEndX = attackerX;
    this.attackerEndZ = attackerZ;
    this.attackerX = attackerX;
    this.attackerY = attackerY;
    this.attackerEyeY = attackerY + attackerEyeHeight;
    this.attackerZ = attackerZ;
    this.attackerYaw = Math.atan2(
      camera.position.x - attackerX,
      camera.position.z - attackerZ,
    );
    this.attackerMesh = attackerMesh;
    this.variant = pickCaughtVariant();
    this.impactSide = Math.random() < 0.5 ? -1 : 1;
    this.startQuat.copy(camera.quaternion);
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
  }

  /**
   * Advances the caught animation by `dt` seconds.
   * Returns the current `CaughtPhase` if past pull-out, or `null` while still pulling out.
   */
  public step(dt: number, camera: THREE.PerspectiveCamera): CaughtPhase | null {
    const cdt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.05) : 0;
    this.timer += cdt;

    const pullDur = this.pull ? this.pull.duration : 0;

    // Phase 0: Pull player out of the hiding spot FIRST
    if (this.pull && this.timer < pullDur) {
      this.stepPullOut(cdt, camera, pullDur);
      return null;
    }

    // Snap lid/door cleanly to final open angle once pull finishes
    if (this.pull) {
      if (this.pull.chest) this.pull.chest.lidPivot.rotation.x = this.pull.targetDoorAngle;
      if (this.pull.locker) this.pull.locker.doorPivot.rotation.y = this.pull.targetDoorAngle;
      if (this.pull.cabinet) {
        setCabinetDoorAngles(
          this.pull.cabinet,
          this.pull.targetDoorAngle,
          this.pull.targetDoorAngle,
        );
      }
    }

    const t = this.timer - pullDur;
    const attackOriginX = this.pull ? this.attackerEndX : this.attackerStartX;
    const attackOriginZ = this.pull ? this.attackerEndZ : this.attackerStartZ;
    const entryRotX = this.pull ? 0.02 : this.attackerStartRotX;
    const entryRotZ = this.pull ? 0 : this.attackerStartRotZ;

    const variant = this.variant;
    // Synced 1:1 with enemyMesh.ts C1 weapon swing keyframes
    const fallStartT =
      variant === 'underbed'
        ? 0.56
        : variant === 'overhead'
          ? 0.46
          : variant === 'uppercut'
            ? 0.42
            : variant === 'rush'
              ? 0.88
              : 0.42;
    const downStartT =
      variant === 'underbed'
        ? 1.72
        : variant === 'overhead'
          ? 1.70
          : variant === 'uppercut'
            ? 1.74
            : variant === 'rush'
              ? 2.20
              : 1.66;
    const nextPhase: CaughtPhase =
      t >= downStartT ? 'down' : t >= fallStartT ? 'fall' : 'hit';

    // Attacker direction vector (player -> attacker)
    const adx = attackOriginX - this.startCamX;
    const adz = attackOriginZ - this.startCamZ;
    const aDist = Math.sqrt(adx * adx + adz * adz) || 1;
    const dirX = adx / aDist;
    const dirZ = adz / aDist;

    this.stepAttacker(t, variant, attackOriginX, attackOriginZ, entryRotX, entryRotZ, aDist, dirX, dirZ);
    this.stepCameraFall(t, cdt, variant, fallStartT, dirX, dirZ, camera);

    return nextPhase;
  }

  private stepPullOut(cdt: number, camera: THREE.PerspectiveCamera, pullDur: number): void {
    const pt = this.timer;
    const pull = this.pull!;
    const doorDur = pull.kind === 'chest' ? 0.28 : 0.26;
    const doorU = Math.min(1, pt / doorDur);
    const doorEase = easeOutBack(doorU);

    if (pull.chest) {
      pull.chest.lidPivot.rotation.x = Math.max(
        -1.98,
        THREE.MathUtils.lerp(pull.startDoorAngle, pull.targetDoorAngle, doorEase),
      );
    } else if (pull.locker) {
      pull.locker.doorPivot.rotation.y = Math.max(
        -1.96,
        THREE.MathUtils.lerp(pull.startDoorAngle, pull.targetDoorAngle, doorEase),
      );
    } else if (pull.cabinet) {
      const leftDeg = Math.min(
        112,
        Math.max(0, THREE.MathUtils.lerp(pull.startDoorAngle, pull.targetDoorAngle, doorEase)),
      );
      const rightDeg = Math.min(
        112,
        Math.max(0, THREE.MathUtils.lerp(pull.startDoorRightDeg, pull.targetDoorAngle, doorEase)),
      );
      setCabinetDoorAngles(pull.cabinet, leftDeg, rightDeg);
    }

    const moveStart = pull.kind === 'chest' ? 0.16 : 0.14;
    const moveDur = Math.max(0.24, pullDur - moveStart);
    const moveU = smooth01((pt - moveStart) / moveDur);

    let camX: number;
    let camY: number;
    let camZ: number;
    if (pull.kind === 'chest') {
      const riseU = smooth01((pt - moveStart) / (moveDur * 0.62));
      const dropU = smooth01((pt - (moveStart + moveDur * 0.56)) / (moveDur * 0.44));
      const horizU = smooth01((pt - (moveStart + moveDur * 0.28)) / (moveDur * 0.72));
      camX = THREE.MathUtils.lerp(pull.startCamX, pull.endX, horizU);
      camZ = THREE.MathUtils.lerp(pull.startCamZ, pull.endZ, horizU);
      const upY = THREE.MathUtils.lerp(pull.startCamY, pull.peakY, riseU);
      camY = THREE.MathUtils.lerp(upY, pull.endY, dropU);
    } else {
      camX = THREE.MathUtils.lerp(pull.startCamX, pull.endX, moveU);
      camZ = THREE.MathUtils.lerp(pull.startCamZ, pull.endZ, moveU);
      const arcLift = Math.sin(moveU * Math.PI) * 0.04;
      camY = THREE.MathUtils.lerp(pull.startCamY, pull.endY, moveU) + arcLift;
    }

    const stepU = smooth01(pt / pullDur);
    this.attackerX = THREE.MathUtils.lerp(this.attackerStartX, this.attackerEndX, stepU);
    this.attackerZ = THREE.MathUtils.lerp(this.attackerStartZ, this.attackerEndZ, stepU);
    const pullLean = THREE.MathUtils.lerp(
      this.attackerStartRotX,
      0.09 * Math.sin(stepU * Math.PI),
      smooth01(pt / 0.25),
    );
    const pullRoll = THREE.MathUtils.lerp(
      this.attackerStartRotZ,
      -0.04 * Math.sin(stepU * Math.PI),
      smooth01(pt / 0.25),
    );
    this.attackerYaw = Math.atan2(camX - this.attackerX, camZ - this.attackerZ);

    if (this.attackerMesh) {
      this.attackerMesh.root.rotation.order = 'YXZ';
      this.attackerMesh.root.position.set(this.attackerX, this.attackerY, this.attackerZ);
      this.attackerMesh.root.rotation.set(pullLean, this.attackerYaw, pullRoll);
      this.attackerMesh.setPullReach?.(smooth01(pt / (pullDur * 0.85)));
      this.attackerMesh.setFovVisible(false);
    }

    camera.position.set(camX, camY, camZ);
    const lookU = smooth01(pt / Math.max(0.24, pullDur * 0.65));
    const rimLookY =
      pull.kind === 'chest'
        ? THREE.MathUtils.lerp(pull.floorY + 1.05, this.attackerEyeY, lookU)
        : this.attackerEyeY;
    this.targetPos.set(this.attackerX, rimLookY, this.attackerZ);
    this.lookMat.lookAt(camera.position, this.targetPos, this.up);
    this.targetQuat.setFromRotationMatrix(this.lookMat);
    camera.quaternion.copy(this.startQuat).slerp(this.targetQuat, lookU);

    const tugRoll = Math.sin(moveU * Math.PI) * 0.075 * this.impactSide;
    const tugPitch = Math.sin(doorU * Math.PI) * 0.045;
    this.eulerOffset.set(tugPitch, 0, tugRoll);
    this.offsetQuat.setFromEuler(this.eulerOffset);
    camera.quaternion.multiply(this.offsetQuat);

    const targetFov = Math.max(44, CONTROLLER_CONSTANTS.FOV - 6 * stepU);
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-cdt * 10));
    camera.updateProjectionMatrix();
  }

  private stepAttacker(
    t: number,
    variant: CaughtVariant,
    attackOriginX: number,
    attackOriginZ: number,
    entryRotX: number,
    entryRotZ: number,
    aDist: number,
    dirX: number,
    dirZ: number,
  ): void {
    if (!this.attackerMesh) return;
    const root = this.attackerMesh.root;
    root.rotation.order = 'YXZ';

    if (variant === 'underbed') {
      const dropEase = smooth01(t / 0.40);
      const baseX = THREE.MathUtils.lerp(attackOriginX, this.proneTargetX, dropEase);
      const baseZ = THREE.MathUtils.lerp(attackOriginZ, this.proneTargetZ, dropEase);
      const pdx = baseX - this.startCamX;
      const pdz = baseZ - this.startCamZ;
      const pDist = Math.sqrt(pdx * pdx + pdz * pdz) || 1;
      const pDirX = pdx / pDist;
      const pDirZ = pdz / pDist;
      const lungeU = t >= 0.50 ? smooth01((t - 0.50) / 0.24) : 0;
      const lunge = Math.max(0, pDist - 0.62) * lungeU;
      const breatheYaw = t >= 0.40 && t < 0.56 ? Math.sin((t - 0.40) * 14) * 0.012 : 0;
      this.attackerX = baseX - pDirX * lunge;
      this.attackerZ = baseZ - pDirZ * lunge;
      root.position.set(this.attackerX, this.attackerY, this.attackerZ);
      root.rotation.set(0, this.attackerYaw + breatheYaw, breatheYaw * 0.4);
      this.attackerMesh.setPronePeek?.(dropEase);
      this.attackerMesh.setFovVisible(false);
      return;
    }

    let lunge = 0;
    let tiltX = 0;
    let twistZ = 0;
    let liftY = 0;
    const windBlend = smooth01(t / 0.16);
    const side = this.impactSide;

    if (variant === 'overhead') {
      if (t < 0.34) {
        const e = smooth01(t / 0.34);
        tiltX = -0.20 * e;
        liftY = 0.07 * e;
        lunge = -0.05 * e;
      } else if (t < 0.46) {
        const e = smooth01((t - 0.34) / 0.12);
        tiltX = THREE.MathUtils.lerp(-0.20, 0.32, e);
        liftY = THREE.MathUtils.lerp(0.07, -0.04, e);
        lunge = THREE.MathUtils.lerp(-0.05, 0.24, e);
      } else {
        const s = easeOutCubic((t - 0.46) / 0.78);
        tiltX = THREE.MathUtils.lerp(0.32, 0.12, s);
        liftY = THREE.MathUtils.lerp(-0.04, 0, s);
        lunge = THREE.MathUtils.lerp(0.24, 0.15, s);
      }
    } else if (variant === 'uppercut') {
      if (t < 0.30) {
        const e = smooth01(t / 0.30);
        tiltX = 0.18 * e;
        twistZ = side * 0.14 * e;
        liftY = -0.08 * e;
        lunge = -0.04 * e;
      } else if (t < 0.42) {
        const e = smooth01((t - 0.30) / 0.12);
        tiltX = THREE.MathUtils.lerp(0.18, -0.16, e);
        twistZ = side * THREE.MathUtils.lerp(0.14, -0.20, e);
        liftY = THREE.MathUtils.lerp(-0.08, 0.06, e);
        lunge = THREE.MathUtils.lerp(-0.04, 0.24, e);
      } else {
        const s = easeOutCubic((t - 0.42) / 0.76);
        tiltX = THREE.MathUtils.lerp(-0.16, 0.08, s);
        twistZ = side * THREE.MathUtils.lerp(-0.20, 0, s);
        liftY = THREE.MathUtils.lerp(0.06, 0, s);
        lunge = THREE.MathUtils.lerp(0.24, 0.14, s);
      }
    } else if (variant === 'rush') {
      if (t < 0.18) {
        const e = smooth01(t / 0.18);
        tiltX = -0.09 * e;
        lunge = -0.05 * e;
      } else if (t < 0.30) {
        const e = smooth01((t - 0.18) / 0.12);
        tiltX = THREE.MathUtils.lerp(-0.09, 0.22, e);
        lunge = THREE.MathUtils.lerp(-0.05, 0.20, e);
      } else if (t < 0.74) {
        const e = smooth01((t - 0.30) / 0.44);
        tiltX = THREE.MathUtils.lerp(0.22, -0.14, e);
        twistZ = side * 0.16 * e;
        liftY = 0.04 * e;
        lunge = THREE.MathUtils.lerp(0.20, 0.24, e);
      } else if (t < 0.88) {
        const e = smooth01((t - 0.74) / 0.14);
        tiltX = THREE.MathUtils.lerp(-0.14, 0.30, e);
        twistZ = side * THREE.MathUtils.lerp(0.16, -0.22, e);
        liftY = THREE.MathUtils.lerp(0.04, -0.03, e);
        lunge = THREE.MathUtils.lerp(0.24, 0.36, e);
      } else {
        const s = easeOutCubic((t - 0.88) / 0.76);
        tiltX = THREE.MathUtils.lerp(0.30, 0.10, s);
        twistZ = side * THREE.MathUtils.lerp(-0.22, 0, s);
        liftY = THREE.MathUtils.lerp(-0.03, 0, s);
        lunge = THREE.MathUtils.lerp(0.36, 0.24, s);
      }
    } else {
      // Default: smooth forehand sideswing synced to 0.42s impact
      if (t < 0.30) {
        const e = smooth01(t / 0.30);
        tiltX = -0.12 * e;
        twistZ = side * 0.13 * e;
        liftY = 0.04 * e;
        lunge = -0.04 * e;
      } else if (t < 0.42) {
        const e = smooth01((t - 0.30) / 0.12);
        tiltX = THREE.MathUtils.lerp(-0.12, 0.28, e);
        twistZ = side * THREE.MathUtils.lerp(0.13, -0.22, e);
        liftY = THREE.MathUtils.lerp(0.04, -0.02, e);
        lunge = THREE.MathUtils.lerp(-0.04, 0.24, e);
      } else {
        const s = easeOutCubic((t - 0.42) / 0.74);
        tiltX = THREE.MathUtils.lerp(0.28, 0.08, s);
        twistZ = side * THREE.MathUtils.lerp(-0.22, 0, s);
        liftY = THREE.MathUtils.lerp(-0.02, 0, s);
        lunge = THREE.MathUtils.lerp(0.24, 0.13, s);
      }
    }

    const safeLunge = Math.min(lunge, Math.max(0, aDist - 0.88));
    this.attackerX = attackOriginX - dirX * safeLunge;
    this.attackerZ = attackOriginZ - dirZ * safeLunge;
    root.position.set(this.attackerX, this.attackerY + liftY, this.attackerZ);
    root.rotation.set(
      THREE.MathUtils.lerp(entryRotX, tiltX, windBlend),
      this.attackerYaw,
      THREE.MathUtils.lerp(entryRotZ, twistZ, windBlend),
    );
    this.attackerMesh.setAttackSwing?.(t, side, variant);
    this.attackerMesh.setFovVisible(false);
  }

  private stepCameraFall(
    t: number,
    cdt: number,
    variant: CaughtVariant,
    fallStartT: number,
    dirX: number,
    dirZ: number,
    camera: THREE.PerspectiveCamera,
  ): void {
    let camX = this.startCamX;
    let camY = this.startCamY;
    let camZ = this.startCamZ;
    const startDrop = Math.max(0, this.startCamY - this.floorY);
    const side = this.impactSide;
    let impactYaw = 0;
    let impactPitch = 0;
    let impactRoll = 0;
    let collapseRoll = 0;
    let floorUpTilt = 0;
    let lookTargetY = this.attackerEyeY;
    let shakeAmp = 0;

    if (variant === 'underbed') {
      const dropEase = smooth01(t / 0.40);
      lookTargetY = THREE.MathUtils.lerp(this.attackerY + 0.52, this.attackerY + 0.30, dropEase);
      if (t < 0.56) {
        const rec = smooth01(t / 0.50) * 0.04;
        camX = this.startCamX - dirX * rec;
        camZ = this.startCamZ - dirZ * rec;
        camY = this.startCamY;
        shakeAmp = t > 0.40 ? 0.004 : 0;
      } else {
        const ft = t - 0.56;
        const settleEase = easeOutCubic(ft / 0.28);
        camY = THREE.MathUtils.lerp(this.startCamY, this.floorY, settleEase);
        camX = this.startCamX - dirX * (0.04 + 0.09 * settleEase);
        camZ = this.startCamZ - dirZ * (0.04 + 0.09 * settleEase);
        impactRoll = side * 0.30 * Math.sin(Math.min(1, ft / 0.28) * Math.PI);
        collapseRoll = side * 1.04 * easeOutCubic(ft / 0.46);
        floorUpTilt = 0.06 * smooth01(ft / 0.36);
        shakeAmp = ft < 0.36 ? Math.pow(1 - ft / 0.36, 1.8) * 0.085 : 0;
      }
    } else if (variant === 'overhead') {
      if (t < 0.46) {
        camY = this.startCamY;
        lookTargetY = this.attackerEyeY + 0.08 * smooth01(t / 0.32);
      } else {
        const ft = t - 0.46;
        const dropDur = 0.34;
        if (ft < dropDur) {
          const u = ft / dropDur;
          camY = this.startCamY - startDrop * (u * u);
          const dropFwd = 0.14 * smooth01(u);
          camX = this.startCamX + dirX * dropFwd * 0.35;
          camZ = this.startCamZ + dirZ * dropFwd * 0.35;
        } else {
          const bt = ft - dropDur;
          const bounce = Math.abs(Math.sin(bt * 10.5)) * 0.055 * Math.exp(-bt * 6.8);
          camY = this.floorY + bounce;
          camX = this.startCamX + dirX * 0.05;
          camZ = this.startCamZ + dirZ * 0.05;
        }
        lookTargetY = THREE.MathUtils.lerp(
          this.attackerY + 0.38,
          this.attackerY + 1.05,
          smooth01((ft - 0.22) / 0.36),
        );
      }
      if (t >= 0.46 && t < 0.78) {
        const p = Math.sin(((t - 0.46) / 0.32) * Math.PI);
        impactPitch = -0.44 * p;
        impactRoll = side * 0.13 * p;
      }
      collapseRoll = t > 0.52 ? side * 0.24 * easeOutCubic((t - 0.52) / 0.44) : 0;
      floorUpTilt = t > 0.74 ? 0.18 * smooth01((t - 0.74) / 0.42) : 0;
      const h1 = t >= 0.46 && t < 0.76 ? Math.pow(1 - (t - 0.46) / 0.30, 1.8) : 0;
      const h2 = t >= 0.80 && t < 1.06 ? Math.pow(1 - (t - 0.80) / 0.26, 1.8) : 0;
      shakeAmp = h1 * 0.09 + h2 * 0.04;
    } else if (variant === 'uppercut') {
      if (t < 0.42) {
        camY = this.startCamY;
        lookTargetY = this.attackerEyeY - 0.08 * smooth01(t / 0.30);
      } else {
        const ft = t - 0.42;
        const dropDur = 0.60;
        if (ft < dropDur) {
          const u = ft / dropDur;
          const arc = Math.sin(u * Math.PI) * 0.11;
          const dropFrac = Math.pow(u, 2.2);
          camY = this.startCamY + arc - startDrop * dropFrac;
          const back = 0.34 * easeOutCubic(u);
          camX = this.startCamX - dirX * back;
          camZ = this.startCamZ - dirZ * back;
        } else {
          const bt = ft - dropDur;
          const bounce = Math.abs(Math.sin(bt * 8.2)) * 0.075 * Math.exp(-bt * 5.6);
          camY = this.floorY + bounce;
          const slide = smooth01(bt / 0.42);
          camX = this.startCamX - dirX * (0.34 + slide * 0.08);
          camZ = this.startCamZ - dirZ * (0.34 + slide * 0.08);
        }
        lookTargetY = this.attackerEyeY + 0.15;
      }
      if (t >= 0.42 && t < 0.82) {
        const p = Math.sin(((t - 0.42) / 0.40) * Math.PI);
        impactPitch = 0.54 * p;
        impactYaw = side * 0.24 * p;
        impactRoll = -side * 0.32 * p;
      }
      collapseRoll = t > 0.54 ? -side * 0.88 * easeOutCubic((t - 0.54) / 0.60) : 0;
      floorUpTilt = t > 0.80 ? 0.40 * smooth01((t - 0.80) / 0.46) : 0;
      const h1 = t >= 0.42 && t < 0.72 ? Math.pow(1 - (t - 0.42) / 0.30, 1.8) : 0;
      const h2 = t >= 1.02 && t < 1.26 ? Math.pow(1 - (t - 1.02) / 0.24, 1.8) : 0;
      shakeAmp = h1 * 0.08 + h2 * 0.045;
    } else if (variant === 'rush') {
      if (t < 0.30) {
        camY = this.startCamY;
        lookTargetY = this.attackerEyeY;
      } else if (t < 0.88) {
        const kneel = easeOutCubic((t - 0.30) / 0.32);
        camY = this.startCamY - startDrop * 0.46 * kneel;
        const back = 0.20 * kneel;
        camX = this.startCamX - dirX * back;
        camZ = this.startCamZ - dirZ * back;
        lookTargetY = this.attackerEyeY;
      } else {
        const ft = t - 0.88;
        const kneelY = this.startCamY - startDrop * 0.46;
        const dropDur = 0.40;
        if (ft < dropDur) {
          const u = ft / dropDur;
          camY = kneelY - (kneelY - this.floorY) * (u * u);
          const back = 0.20 + 0.18 * easeOutCubic(u);
          camX = this.startCamX - dirX * back;
          camZ = this.startCamZ - dirZ * back;
        } else {
          const bt = ft - dropDur;
          const bounce = Math.abs(Math.sin(bt * 9.0)) * 0.06 * Math.exp(-bt * 6.0);
          camY = this.floorY + bounce;
          const slide = smooth01(bt / 0.42);
          camX = this.startCamX - dirX * (0.38 + slide * 0.06);
          camZ = this.startCamZ - dirZ * (0.38 + slide * 0.06);
        }
        lookTargetY = THREE.MathUtils.lerp(
          this.attackerEyeY - 0.1,
          this.attackerY + 0.92,
          smooth01((ft - 0.26) / 0.36),
        );
      }
      if (t >= 0.30 && t < 0.56) {
        const p = Math.sin(((t - 0.30) / 0.26) * Math.PI);
        impactPitch = -0.20 * p;
        impactRoll = -side * 0.16 * p;
      } else if (t >= 0.88 && t < 1.22) {
        const p = Math.sin(((t - 0.88) / 0.34) * Math.PI);
        impactYaw = -side * 0.38 * p;
        impactPitch = -0.17 * p;
        impactRoll = side * 0.48 * p;
      }
      collapseRoll =
        t > 0.92
          ? THREE.MathUtils.lerp(-side * 0.10, side * 1.22, easeOutCubic((t - 0.92) / 0.54))
          : t > 0.34
            ? -side * 0.10 * smooth01((t - 0.34) / 0.24)
            : 0;
      floorUpTilt = t > 1.26 ? 0.12 * smooth01((t - 1.26) / 0.44) : 0;
      const h1 = t >= 0.30 && t < 0.54 ? Math.pow(1 - (t - 0.30) / 0.24, 1.8) : 0;
      const h2 = t >= 0.88 && t < 1.18 ? Math.pow(1 - (t - 0.88) / 0.30, 1.8) : 0;
      const h3 = t >= 1.28 && t < 1.52 ? Math.pow(1 - (t - 1.28) / 0.24, 1.8) : 0;
      shakeAmp = h1 * 0.055 + h2 * 0.09 + h3 * 0.035;
    } else {
      // Default: smooth forehand sideswing synced to 0.42s impact
      if (t < 0.42) {
        camY = this.startCamY;
      } else {
        const ft = Math.max(0, t - 0.42);
        const dropDur = 0.48;
        if (ft < dropDur) {
          const u = ft / dropDur;
          const dropFrac = u * u * (0.4 + 0.6 * u);
          camY = this.startCamY - startDrop * dropFrac;
          const stumble = 0.28 * easeOutCubic(u);
          camX = this.startCamX - dirX * stumble;
          camZ = this.startCamZ - dirZ * stumble;
        } else {
          const bt = ft - dropDur;
          const bounce = Math.abs(Math.sin(bt * 9.0)) * 0.065 * Math.exp(-bt * 6.0);
          camY = this.floorY + bounce;
          const slide = smooth01(bt / 0.45);
          camX = this.startCamX - dirX * (0.28 + slide * 0.08);
          camZ = this.startCamZ - dirZ * (0.28 + slide * 0.08);
        }
      }
      lookTargetY = THREE.MathUtils.lerp(
        this.attackerEyeY - 0.08 * smooth01((t - 0.42) / 0.40),
        this.attackerY + 0.92,
        smooth01((t - 0.80) / 0.36),
      );
      if (t >= 0.42 && t < 0.74) {
        const p = Math.sin(((t - 0.42) / 0.32) * Math.PI);
        impactYaw = -side * 0.36 * p;
        impactPitch = -0.17 * p;
        impactRoll = side * 0.46 * p;
      }
      collapseRoll = t > 0.50 ? side * 1.18 * easeOutCubic((t - 0.50) / 0.58) : 0;
      floorUpTilt = t > 0.86 ? 0.10 * smooth01((t - 0.86) / 0.45) : 0;
      const h1 = t >= 0.42 && t < 0.72 ? Math.pow(1 - (t - 0.42) / 0.30, 1.8) : 0;
      const h2 = t >= 0.88 && t < 1.12 ? Math.pow(1 - (t - 0.88) / 0.24, 1.8) : 0;
      shakeAmp = h1 * 0.08 + h2 * 0.035;
    }

    camera.position.set(camX, camY, camZ);
    const lookEase = this.pull ? 1 : easeOutCubic(t / 0.18);
    this.targetPos.set(this.attackerX, lookTargetY, this.attackerZ);
    this.lookMat.lookAt(camera.position, this.targetPos, this.up);
    this.targetQuat.setFromRotationMatrix(this.lookMat);
    camera.quaternion.copy(this.startQuat).slerp(this.targetQuat, lookEase);

    const shakeX =
      shakeAmp > 0 ? (Math.cos(t * 28) * 0.7 + Math.cos(t * 41) * 0.3) * shakeAmp * 0.65 : 0;
    const shakeZ =
      shakeAmp > 0 ? (Math.sin(t * 31) * 0.7 + Math.sin(t * 46) * 0.3) * shakeAmp : 0;
    const dizzyBreath = t > fallStartT + 0.55 ? Math.sin(t * 2.0) * 0.015 : 0;

    this.eulerOffset.set(
      impactPitch + shakeX + floorUpTilt + dizzyBreath * 0.5,
      impactYaw,
      collapseRoll + impactRoll + shakeZ + dizzyBreath,
    );
    this.offsetQuat.setFromEuler(this.eulerOffset);
    camera.quaternion.multiply(this.offsetQuat);

    const targetFov =
      variant === 'underbed'
        ? t < 0.56
          ? Math.max(40, CONTROLLER_CONSTANTS.FOV - 14)
          : t < 0.86
            ? CONTROLLER_CONSTANTS.FOV + 9
            : CONTROLLER_CONSTANTS.FOV + 3
        : t < fallStartT
          ? Math.max(44, CONTROLLER_CONSTANTS.FOV - 9)
          : t < fallStartT + 0.40
            ? CONTROLLER_CONSTANTS.FOV + 12
            : CONTROLLER_CONSTANTS.FOV + 4;
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-cdt * 10.5));
    camera.updateProjectionMatrix();
  }
}
