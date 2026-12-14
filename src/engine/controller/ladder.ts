import * as THREE from 'three';
import { ClimbLadder } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import {
  createAnimVariation,
  dampCameraFov,
  DEG2RAD,
  evalTimeHermite,
  findFrameIndex,
  randomizeAnimVariation,
  setCameraRay,
  syncCameraPose,
  wrapAngleDiff,
} from './math';
import { PlayerMotionState, resetMotionCameraOffsets } from './state';

const LADDER_MICRO_ROLL = 0.4 * DEG2RAD;

// [t, climbYAlpha (0->1 vertical), ledgeZAlpha (0->1 top step-over), pitchRad, rollRad, yawRad, lateralOff, fovOffset]
const LADDER_FRAMES: ReadonlyArray<readonly [number, number, number, number, number, number, number, number]> = [
  [0.00, 0.00, 0.00,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
  [0.12, 0.02, 0.00, 12.0 * DEG2RAD, -2.2 * DEG2RAD,  1.2 * DEG2RAD, -0.015, -0.8],
  [0.24, 0.18, 0.00, 18.0 * DEG2RAD,  3.6 * DEG2RAD, -2.0 * DEG2RAD,  0.028, -1.6],
  [0.36, 0.33, 0.00, 16.0 * DEG2RAD, -3.8 * DEG2RAD,  2.2 * DEG2RAD, -0.030, -2.0],
  [0.48, 0.52, 0.00, 18.5 * DEG2RAD,  3.7 * DEG2RAD, -2.1 * DEG2RAD,  0.030, -2.2],
  [0.60, 0.68, 0.00, 15.5 * DEG2RAD, -3.6 * DEG2RAD,  2.0 * DEG2RAD, -0.028, -2.2],
  [0.72, 0.86, 0.00, 17.0 * DEG2RAD,  3.4 * DEG2RAD, -1.8 * DEG2RAD,  0.025, -2.0],
  [0.82, 0.99, 0.18,  8.0 * DEG2RAD, -2.8 * DEG2RAD,  1.4 * DEG2RAD, -0.018, -1.6],
  [0.90, 1.02, 0.72, -9.5 * DEG2RAD,  2.0 * DEG2RAD, -0.8 * DEG2RAD,  0.010, -0.8],
  [0.96, 0.99, 0.97, -3.0 * DEG2RAD, -0.8 * DEG2RAD,  0.0 * DEG2RAD,  0.000, -0.2],
  [1.00, 1.00, 1.00,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
];

// [t, climbDownAlpha (0 top->1 bottom), mountAlpha (0->1 onto top rung), exitAlpha (0->1 step off bottom), pitchRad, rollRad, yawRad, lateralOff, fovOffset]
const LADDER_DOWN_FRAMES: ReadonlyArray<
  readonly [number, number, number, number, number, number, number, number, number]
> = [
  [0.00, 0.00, 0.00, 0.00,   0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
  [0.12, 0.04, 0.58, 0.00, -12.0 * DEG2RAD, -2.4 * DEG2RAD,  1.4 * DEG2RAD, -0.015, -0.9],
  [0.24, 0.14, 1.00, 0.00, -19.0 * DEG2RAD,  3.4 * DEG2RAD, -2.0 * DEG2RAD,  0.024, -1.8],
  [0.36, 0.31, 1.00, 0.00, -16.5 * DEG2RAD, -3.7 * DEG2RAD,  2.1 * DEG2RAD, -0.028, -2.1],
  [0.48, 0.49, 1.00, 0.00, -18.5 * DEG2RAD,  3.6 * DEG2RAD, -2.1 * DEG2RAD,  0.028, -2.2],
  [0.60, 0.66, 1.00, 0.00, -15.5 * DEG2RAD, -3.5 * DEG2RAD,  1.9 * DEG2RAD, -0.026, -2.1],
  [0.72, 0.83, 1.00, 0.00, -17.0 * DEG2RAD,  3.2 * DEG2RAD, -1.7 * DEG2RAD,  0.022, -1.9],
  [0.84, 0.96, 1.00, 0.22,  -9.5 * DEG2RAD, -2.2 * DEG2RAD,  1.1 * DEG2RAD, -0.014, -1.3],
  [0.93, 1.01, 1.00, 0.78,  -3.5 * DEG2RAD,  1.2 * DEG2RAD, -0.4 * DEG2RAD,  0.006, -0.5],
  [1.00, 1.00, 1.00, 1.00,   0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.0 * DEG2RAD,  0.000,  0.0],
];

export class LadderHandler {
  public isClimbing = false;
  public activeCandidate: ClimbLadder | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly animVar = createAnimVariation();
  private activeLadder: ClimbLadder | null = null;
  private candidateDir: 'up' | 'down' = 'up';
  private activeDir: 'up' | 'down' = 'up';
  private timer = 0;
  private originX = 0;
  private originY = 1.4;
  private originZ = 0;
  private startYaw = 0;
  private targetYaw = 0;
  private startPitch = 0;
  private camX = 0;
  private camY = 0;
  private camZ = 0;
  private pitchOffset = 0;
  private yawOffset = 0;
  private rollOffset = 0;

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    ladders: ClimbLadder[],
  ): ClimbLadder | null {
    if (!state.isGrounded || this.isClimbing) return null;

    let rayRange = 0;
    for (let i = 0; i < ladders.length; i++) {
      const l = ladders[i];

      if (Math.abs(state.feetY - l.bottomY) <= 0.45) {
        const dx = state.posX - l.bottomX;
        const dz = state.posZ - l.bottomZ;
        const forwardDist = dx * l.outX + dz * l.outZ;
        const sideDist = Math.abs(dx * -l.outZ + dz * l.outX);
        if (forwardDist >= -0.55 && forwardDist <= 0.55 && sideDist <= 0.65) {
          if (rayRange !== CONTROLLER_CONSTANTS.LADDER_RAY_RANGE) {
            rayRange = CONTROLLER_CONSTANTS.LADDER_RAY_RANGE;
            setCameraRay(camera, raycaster, rayRange);
          }
          this.rayHits.length = 0;
          raycaster.intersectObjects(l.interactMeshes, false, this.rayHits);
          if (this.rayHits.length > 0) {
            this.candidateDir = 'up';
            return l;
          }
        }
      }

      if (Math.abs(state.feetY - l.topY) <= 0.45) {
        const edgeX = l.topX + l.outX * 0.62;
        const edgeZ = l.topZ + l.outZ * 0.62;
        const tx = state.posX - edgeX;
        const tz = state.posZ - edgeZ;
        const backDist = -(tx * l.outX + tz * l.outZ);
        const topSideDist = Math.abs(tx * -l.outZ + tz * l.outX);
        if (backDist >= 0.05 && backDist <= 1.25 && topSideDist <= 0.72) {
          if (rayRange !== CONTROLLER_CONSTANTS.LADDER_TOP_RAY_RANGE) {
            rayRange = CONTROLLER_CONSTANTS.LADDER_TOP_RAY_RANGE;
            setCameraRay(camera, raycaster, rayRange);
          }
          this.rayHits.length = 0;
          raycaster.intersectObjects(l.interactMeshes, false, this.rayHits);
          if (this.rayHits.length > 0) {
            this.candidateDir = 'down';
            return l;
          }
        }
      }
    }
    return null;
  }

  public tryStart(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    ladders: ClimbLadder[],
  ): boolean {
    const l = this.findCandidate(camera, raycaster, state, ladders);
    if (!l) return false;

    this.originX = state.posX + Math.cos(state.yaw) * state.bobOffsetX;
    this.originY =
      state.feetY + state.currentEyeHeight + state.stepSmoothOffset + state.bobOffset + state.landingDip;
    this.originZ = state.posZ - Math.sin(state.yaw) * state.bobOffsetX;

    randomizeAnimVariation(this.animVar, 0.14, 0.05, 2.2, 0.025);

    this.startYaw = state.yaw;
    const rawDiff = wrapAngleDiff(l.intoYaw, state.yaw);
    if (this.candidateDir === 'down' && Math.abs(rawDiff) > 2.75) {
      const turnDir =
        this.animVar.sign < 0
          ? rawDiff > 0
            ? rawDiff - Math.PI * 2
            : rawDiff
          : rawDiff < 0
            ? rawDiff + Math.PI * 2
            : rawDiff;
      this.targetYaw = state.yaw + turnDir;
    } else {
      this.targetYaw = state.yaw + rawDiff;
    }
    this.startPitch = state.pitch;

    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.wantCrouch = false;
    state.isCrouchBlocked = false;
    resetMotionCameraOffsets(state);
    state.stepSmoothOffset = 0;

    this.camX = this.originX;
    this.camY = this.originY;
    this.camZ = this.originZ;
    this.pitchOffset = 0;
    this.yawOffset = 0;
    this.rollOffset = 0;

    this.activeLadder = l;
    this.activeDir = this.candidateDir;
    this.activeCandidate = null;
    this.isClimbing = true;
    this.timer = 0;
    return true;
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const l = this.activeLadder;
    if (!l) {
      this.isClimbing = false;
      return;
    }

    this.timer += dt;
    const v = this.animVar;
    const uNorm = Math.min(1, this.timer / (CONTROLLER_CONSTANTS.LADDER_DURATION * v.durScale));
    const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    const swayMult = v.sign * v.sway;
    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 24 + v.phase) * env;
    const rightX = -l.outZ;
    const rightZ = l.outX;

    if (this.activeDir === 'up') {
      const idx = findFrameIndex(LADDER_FRAMES, uNorm);
      const alignP = THREE.MathUtils.clamp(uNorm / 0.14, 0, 1);
      const alignSmooth = alignP * alignP * (3 - 2 * alignP);
      state.yaw = THREE.MathUtils.lerp(this.startYaw, this.targetYaw, alignSmooth);
      state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, alignSmooth);

      const climbAlpha = evalTimeHermite(LADDER_FRAMES, idx, 1, uNorm);
      const ledgeAlpha = THREE.MathUtils.clamp(evalTimeHermite(LADDER_FRAMES, idx, 2, uNorm), 0, 1);
      const climbHoriz = THREE.MathUtils.clamp(climbAlpha, 0, 1) * 0.48;
      const climbPosX = THREE.MathUtils.lerp(l.climbX, l.topX, climbHoriz);
      const climbPosZ = THREE.MathUtils.lerp(l.climbZ, l.topZ, climbHoriz);
      const baseX =
        ledgeAlpha <= 0
          ? THREE.MathUtils.lerp(this.originX, climbPosX, alignSmooth)
          : THREE.MathUtils.lerp(climbPosX, l.topX, ledgeAlpha);
      const baseZ =
        ledgeAlpha <= 0
          ? THREE.MathUtils.lerp(this.originZ, climbPosZ, alignSmooth)
          : THREE.MathUtils.lerp(climbPosZ, l.topZ, ledgeAlpha);

      const sideOff = evalTimeHermite(LADDER_FRAMES, idx, 6, uNorm) * swayMult;
      this.camX = baseX + rightX * sideOff;
      this.camZ = baseZ + rightZ * sideOff;
      this.camY =
        THREE.MathUtils.lerp(this.originY, l.topY + standEye, climbAlpha) +
        v.dipBias * env +
        micro * 0.003;
      this.pitchOffset = evalTimeHermite(LADDER_FRAMES, idx, 3, uNorm) + v.pitchBias * env;
      this.rollOffset =
        evalTimeHermite(LADDER_FRAMES, idx, 4, uNorm) * swayMult + micro * LADDER_MICRO_ROLL;
      this.yawOffset = evalTimeHermite(LADDER_FRAMES, idx, 5, uNorm) * swayMult;

      dampCameraFov(
        camera,
        state,
        CONTROLLER_CONSTANTS.FOV + evalTimeHermite(LADDER_FRAMES, idx, 7, uNorm),
        16,
        dt,
      );

      if (uNorm >= 1) {
        this.finishClimb(state, l.topX, l.topY, l.topZ);
      }
      return;
    }

    // Scripted descent: turn to face rungs over top edge, climb down rung-by-rung, step back onto floor
    const idx = findFrameIndex(LADDER_DOWN_FRAMES, uNorm);
    const alignP = THREE.MathUtils.clamp(uNorm / 0.22, 0, 1);
    const alignSmooth = alignP * alignP * (3 - 2 * alignP);
    state.yaw = THREE.MathUtils.lerp(this.startYaw, this.targetYaw, alignSmooth);
    state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, alignSmooth);

    const climbDownAlpha = evalTimeHermite(LADDER_DOWN_FRAMES, idx, 1, uNorm);
    const mountAlpha = THREE.MathUtils.clamp(evalTimeHermite(LADDER_DOWN_FRAMES, idx, 2, uNorm), 0, 1);
    const exitAlpha = THREE.MathUtils.clamp(evalTimeHermite(LADDER_DOWN_FRAMES, idx, 3, uNorm), 0, 1);

    const topLadderX = THREE.MathUtils.lerp(l.climbX, l.topX, 0.48);
    const topLadderZ = THREE.MathUtils.lerp(l.climbZ, l.topZ, 0.48);
    const downHoriz = THREE.MathUtils.clamp(climbDownAlpha, 0, 1);
    const ladderPosX = THREE.MathUtils.lerp(topLadderX, l.climbX, downHoriz);
    const ladderPosZ = THREE.MathUtils.lerp(topLadderZ, l.climbZ, downHoriz);

    const baseX =
      exitAlpha <= 0
        ? THREE.MathUtils.lerp(this.originX, ladderPosX, mountAlpha)
        : THREE.MathUtils.lerp(ladderPosX, l.bottomX, exitAlpha);
    const baseZ =
      exitAlpha <= 0
        ? THREE.MathUtils.lerp(this.originZ, ladderPosZ, mountAlpha)
        : THREE.MathUtils.lerp(ladderPosZ, l.bottomZ, exitAlpha);

    const sideOff = evalTimeHermite(LADDER_DOWN_FRAMES, idx, 7, uNorm) * swayMult;
    this.camX = baseX + rightX * sideOff;
    this.camZ = baseZ + rightZ * sideOff;
    this.camY =
      THREE.MathUtils.lerp(this.originY, l.bottomY + standEye, climbDownAlpha) +
      v.dipBias * env +
      micro * 0.003;
    this.pitchOffset = evalTimeHermite(LADDER_DOWN_FRAMES, idx, 4, uNorm) + v.pitchBias * env;
    this.rollOffset =
      evalTimeHermite(LADDER_DOWN_FRAMES, idx, 5, uNorm) * swayMult + micro * LADDER_MICRO_ROLL;
    this.yawOffset = evalTimeHermite(LADDER_DOWN_FRAMES, idx, 6, uNorm) * swayMult;

    dampCameraFov(
      camera,
      state,
      CONTROLLER_CONSTANTS.FOV + evalTimeHermite(LADDER_DOWN_FRAMES, idx, 8, uNorm),
      16,
      dt,
    );

    if (uNorm >= 1) {
      this.finishClimb(state, l.bottomX, l.bottomY, l.bottomZ);
    }
  }

  private finishClimb(state: PlayerMotionState, endX: number, endY: number, endZ: number): void {
    this.isClimbing = false;
    this.activeLadder = null;
    state.posX = endX;
    state.posZ = endZ;
    state.feetY = endY;
    state.fallPeakY = endY;
    state.velX = 0;
    state.velY = 0;
    state.velZ = 0;
    state.isGrounded = true;
    state.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
    state.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    state.yaw = this.targetYaw;
    state.pitch = 0;
    this.pitchOffset = 0;
    this.yawOffset = 0;
    this.rollOffset = 0;
  }

  public syncCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncCameraPose(
      camera,
      this.camX,
      this.camY,
      this.camZ,
      state.pitch + this.pitchOffset,
      state.yaw + this.yawOffset,
      this.rollOffset,
    );
  }
}
