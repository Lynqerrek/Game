import * as THREE from 'three';
import { ClimbLadder } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';
import { createHermiteCursor, evalHermiteField, prepareHermiteCursor } from './curves';
import { LADDER_DOWN_FRAMES, LADDER_FRAMES, LADDER_MICRO_ROLL, LadderBaseFrame } from './ladderFrames';
import {
  applyPoseActionLook,
  captureTransitionOrigin,
  clearPoseOffsets,
  commitPoseLook,
  createAnimVariation,
  createCameraOffsetPose,
  dampCameraFov,
  dampPoseActionLook,
  hasRayHit,
  randomizeAnimVariation,
  RaySyncState,
  syncPoseCamera,
  wrapAngleDiff,
} from './math';
import { PlayerMotionState, prepareTransitionStart, settleStandingState } from './state';

export class LadderHandler {
  public isClimbing = false;
  public activeCandidate: ClimbLadder | null = null;

  private readonly rayHits: THREE.Intersection[] = [];
  private readonly cursor = createHermiteCursor();
  private readonly animVar = createAnimVariation();
  private readonly pose = createCameraOffsetPose();
  private activeLadder: ClimbLadder | null = null;
  private candidateDir: 'up' | 'down' = 'up';
  private activeDir: 'up' | 'down' = 'up';
  private timer = 0;
  private startYaw = 0;
  private targetYaw = 0;
  private startPitch = 0;

  public findCandidate(
    camera: THREE.PerspectiveCamera,
    raycaster: THREE.Raycaster,
    state: PlayerMotionState,
    ladders: ClimbLadder[],
    raySync?: RaySyncState,
  ): ClimbLadder | null {
    if (!state.isGrounded || this.isClimbing) return null;

    for (let i = 0; i < ladders.length; i++) {
      const l = ladders[i];
      if (Math.abs(state.feetY - l.bottomY) <= 0.45) {
        const dx = state.posX - l.bottomX;
        const dz = state.posZ - l.bottomZ;
        const forwardDist = dx * l.outX + dz * l.outZ;
        const sideDist = Math.abs(dx * -l.outZ + dz * l.outX);
        if (forwardDist >= -0.55 && forwardDist <= 0.55 && sideDist <= 0.65) {
          if (hasRayHit(camera, raycaster, CONTROLLER_CONSTANTS.LADDER_RAY_RANGE, l.interactMeshes, this.rayHits, raySync)) {
            this.candidateDir = 'up';
            return l;
          }
        }
      }

      if (Math.abs(state.feetY - l.topY) <= 0.45) {
        const tx = state.posX - (l.topX + l.outX * 0.62);
        const tz = state.posZ - (l.topZ + l.outZ * 0.62);
        const backDist = -(tx * l.outX + tz * l.outZ);
        const topSideDist = Math.abs(tx * -l.outZ + tz * l.outX);
        if (backDist >= 0.05 && backDist <= 1.25 && topSideDist <= 0.72) {
          if (hasRayHit(camera, raycaster, CONTROLLER_CONSTANTS.LADDER_TOP_RAY_RANGE, l.interactMeshes, this.rayHits, raySync)) {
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

    captureTransitionOrigin(state, this.pose);
    randomizeAnimVariation(this.animVar, 0.14, 0.05, 2.2, 0.025);

    this.startYaw = state.yaw;
    const rawDiff = wrapAngleDiff(l.intoYaw, state.yaw);
    if (this.candidateDir === 'down' && Math.abs(rawDiff) > 2.75) {
      const turnDir =
        this.animVar.sign < 0
          ? rawDiff > 0 ? rawDiff - Math.PI * 2 : rawDiff
          : rawDiff < 0 ? rawDiff + Math.PI * 2 : rawDiff;
      this.targetYaw = state.yaw + turnDir;
    } else {
      this.targetYaw = state.yaw + rawDiff;
    }
    this.startPitch = state.pitch;

    prepareTransitionStart(state);
    this.activeLadder = l;
    this.activeDir = this.candidateDir;
    this.activeCandidate = null;
    this.isClimbing = true;
    this.timer = 0;
    return true;
  }

  public applyActionLookDelta(dx: number, dy: number): void {
    applyPoseActionLook(
      this.pose,
      dx,
      dy,
      CONTROLLER_CONSTANTS.LADDER_LOOK_MAX_YAW,
      CONTROLLER_CONSTANTS.LADDER_LOOK_MAX_PITCH,
    );
  }

  public update(dt: number, camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    const l = this.activeLadder;
    if (!l) {
      this.isClimbing = false;
      return;
    }

    this.timer += dt;
    dampPoseActionLook(this.pose, dt);
    const v = this.animVar;
    const uNorm = Math.min(1, this.timer / (CONTROLLER_CONSTANTS.LADDER_DURATION * v.durScale));
    const standEye = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
    const swayMult = v.sign * v.sway;
    const env = Math.sin(uNorm * Math.PI);
    const micro = Math.sin(uNorm * 24 + v.phase) * env;
    const rightX = -l.outZ;
    const rightZ = l.outX;
    const isUp = this.activeDir === 'up';
    const frames: ReadonlyArray<LadderBaseFrame> = isUp ? LADDER_FRAMES : LADDER_DOWN_FRAMES;
    const c = this.cursor;
    prepareHermiteCursor(frames, uNorm, c);

    const alignP = THREE.MathUtils.clamp(uNorm / (isUp ? 0.14 : 0.22), 0, 1);
    const alignSmooth = alignP * alignP * (3 - 2 * alignP);
    state.yaw = THREE.MathUtils.lerp(this.startYaw, this.targetYaw, alignSmooth);
    state.pitch = THREE.MathUtils.lerp(this.startPitch, 0, alignSmooth);

    let baseX: number;
    let baseZ: number;
    let endY: number;
    const yAlpha = evalHermiteField(frames, c, 'climbY');

    if (isUp) {
      const ledgeAlpha = THREE.MathUtils.clamp(evalHermiteField(LADDER_FRAMES, c, 'ledgeZ'), 0, 1);
      const climbHoriz = THREE.MathUtils.clamp(yAlpha, 0, 1) * 0.48;
      const climbPosX = THREE.MathUtils.lerp(l.climbX, l.topX, climbHoriz);
      const climbPosZ = THREE.MathUtils.lerp(l.climbZ, l.topZ, climbHoriz);
      baseX = ledgeAlpha <= 0
        ? THREE.MathUtils.lerp(this.pose.originX, climbPosX, alignSmooth)
        : THREE.MathUtils.lerp(climbPosX, l.topX, ledgeAlpha);
      baseZ = ledgeAlpha <= 0
        ? THREE.MathUtils.lerp(this.pose.originZ, climbPosZ, alignSmooth)
        : THREE.MathUtils.lerp(climbPosZ, l.topZ, ledgeAlpha);
      endY = l.topY + standEye;
    } else {
      const mountAlpha = THREE.MathUtils.clamp(evalHermiteField(LADDER_DOWN_FRAMES, c, 'mount'), 0, 1);
      const exitAlpha = THREE.MathUtils.clamp(evalHermiteField(LADDER_DOWN_FRAMES, c, 'exit'), 0, 1);
      const downHoriz = THREE.MathUtils.clamp(yAlpha, 0, 1);
      const ladderPosX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(l.climbX, l.topX, 0.48), l.climbX, downHoriz);
      const ladderPosZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(l.climbZ, l.topZ, 0.48), l.climbZ, downHoriz);
      baseX = exitAlpha <= 0
        ? THREE.MathUtils.lerp(this.pose.originX, ladderPosX, mountAlpha)
        : THREE.MathUtils.lerp(ladderPosX, l.bottomX, exitAlpha);
      baseZ = exitAlpha <= 0
        ? THREE.MathUtils.lerp(this.pose.originZ, ladderPosZ, mountAlpha)
        : THREE.MathUtils.lerp(ladderPosZ, l.bottomZ, exitAlpha);
      endY = l.bottomY + standEye;
    }

    const sideOff = evalHermiteField(frames, c, 'sideOff') * swayMult;
    this.pose.camX = baseX + rightX * sideOff;
    this.pose.camZ = baseZ + rightZ * sideOff;
    this.pose.camY = THREE.MathUtils.lerp(this.pose.originY, endY, yAlpha) + v.dipBias * env + micro * 0.003;
    this.pose.pitchOffset = evalHermiteField(frames, c, 'pitch') + v.pitchBias * env;
    this.pose.rollOffset = evalHermiteField(frames, c, 'roll') * swayMult + micro * LADDER_MICRO_ROLL;
    this.pose.yawOffset = evalHermiteField(frames, c, 'yaw') * swayMult;

    dampCameraFov(camera, state, CONTROLLER_CONSTANTS.FOV + evalHermiteField(frames, c, 'fov'), 16, dt);

    if (uNorm >= 1) {
      this.isClimbing = false;
      this.activeLadder = null;
      settleStandingState(state, isUp ? l.topX : l.bottomX, isUp ? l.topY : l.bottomY, isUp ? l.topZ : l.bottomZ);
      state.yaw = this.targetYaw;
      state.pitch = 0;
      commitPoseLook(state, this.pose);
      clearPoseOffsets(this.pose);
    }
  }

  public syncCamera(camera: THREE.PerspectiveCamera, state: PlayerMotionState): void {
    syncPoseCamera(camera, state, this.pose);
  }
}
