import * as THREE from 'three';
import type { StealthController } from '../controller/StealthController';
import type { EnemyAIController, EnemyAIPlayerTarget, EnemyAISnapshot } from '../ai/types';
import { hasLineOfSight3D } from '../ai/vision';
import type { EnemyMeshHandle } from '../scene/enemyMesh';
import type { ColliderBox, ControllerState } from '../types';

export interface HideStandPose {
  x: number;
  z: number;
  yaw: number;
  arrived: boolean;
  witnessed: boolean;
  headYaw: number;
  headRoll: number;
  leanX: number;
  shock: number;
  bobPhase: number;
  bobAmp: number;
  settleBlend: number;
}

interface HideLeavePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  timer: number;
  leanX: number;
  rollZ: number;
  syncRootOnly: boolean;
}

export interface HidePullResult {
  snap: EnemyAISnapshot;
  standX: number;
  standZ: number;
  spot: NonNullable<ReturnType<StealthController['getActiveHideSpotInfo']>>;
  startRotX: number;
  startRotZ: number;
}

const HIDE_ENGAGE_RANGE = 1.65;

const smooth01 = (v: number): number => {
  const c = Math.max(0, Math.min(1, v));
  return c * c * (3 - 2 * c);
};

/**
 * Manages AI witness tracking when entering hiding spots, front-side approach
 * & anxious head-tilt scan choreography, fake-out leave blend-back, and dread FOV pulse.
 */
export class HideCheckController {
  private readonly sawHideMemory = new Map<EnemyAIController, number>();
  private readonly hideWaitTimer = new Map<EnemyAIController, number>();
  private readonly hideWaitTarget = new Map<EnemyAIController, number>();
  private readonly hideStandPose = new Map<EnemyAIController, HideStandPose>();
  private readonly hideFakeCheckCooldown = new Map<EnemyAIController, number>();
  private readonly hideLeavePose = new Map<EnemyAIController, HideLeavePose>();
  private readonly hidePathNudge = new Map<EnemyAIController, number>();

  public activeStandAnxiety = 0;
  public activeStandTime = 0;

  public isHoldingAi(ai: EnemyAIController): boolean {
    return this.hideStandPose.has(ai);
  }

  public clearActiveCheck(): void {
    this.sawHideMemory.clear();
    this.hideWaitTimer.clear();
    this.hideWaitTarget.clear();
    this.hideStandPose.clear();
  }

  public checkWitnessHide(
    ai: EnemyAIController,
    snap: EnemyAISnapshot,
    eyeH: number,
    fovCos: number,
    sightRange: number,
    isHideAnimating: boolean,
    state: ControllerState,
    playerPose: EnemyAIPlayerTarget,
    controller: StealthController,
    camera: THREE.PerspectiveCamera,
    colliders: ColliderBox[],
    losScratch: ColliderBox[],
    dt: number,
  ): void {
    if (!snap.enabled || snap.ghostMode) {
      this.sawHideMemory.delete(ai);
      this.hideWaitTimer.delete(ai);
      this.hideWaitTarget.delete(ai);
      this.hideStandPose.delete(ai);
      this.hideFakeCheckCooldown.delete(ai);
      this.hideLeavePose.delete(ai);
      return;
    }
    if (isHideAnimating) {
      const dx = camera.position.x - snap.x;
      const dz = camera.position.z - snap.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      let canSenseAngle = false;
      if (Math.abs(playerPose.feetY - snap.y) <= 1.8) {
        if (snap.state === 'chase' && dist <= 7.5) {
          canSenseAngle = true;
        } else if (dist <= sightRange) {
          const invD = dist > 1e-4 ? 1 / dist : 0;
          const lookX = Math.sin(snap.gazeYaw);
          const lookZ = Math.cos(snap.gazeYaw);
          const dot = dx * invD * lookX + dz * invD * lookZ;
          canSenseAngle = dot >= fovCos || dist <= 1.4;
        }
      }
      // Require true 3D LOS, checking rim clearance on low chest/crate so walls don't blind AI watching you climb in
      const chestAnimSpot = state.isChestAnimating
        ? controller.getActiveHideSpotInfo(snap.x, snap.z, camera.position.x, camera.position.z, true)
        : null;
      const losDirect = hasLineOfSight3D(
        snap.x,
        snap.y + eyeH,
        snap.z,
        camera.position.x,
        camera.position.y,
        camera.position.z,
        colliders,
        losScratch,
      );
      const losChestRim =
        !losDirect &&
        chestAnimSpot &&
        chestAnimSpot.kind === 'chest' &&
        hasLineOfSight3D(
          snap.x,
          snap.y + eyeH,
          snap.z,
          chestAnimSpot.faceX,
          chestAnimSpot.floorY + 1.08,
          chestAnimSpot.faceZ,
          colliders,
          losScratch,
        );
      const witnessed = canSenseAngle && (losDirect || Boolean(losChestRim));
      if (witnessed) {
        this.sawHideMemory.set(ai, 15.0);
        if (snap.state === 'patrol') {
          ai.alertToNoise(playerPose.posX, playerPose.posZ, {
            y: playerPose.feetY,
            radius: 30,
            loudness: 1.0,
            kind: 'custom',
          });
        }
      }
    } else if (playerPose.isHidden) {
      const dtClamped = Math.min(Math.max(dt, 0), 0.05);
      // Keep witness memory alive while standing right beside the spot during the suspense pause
      if (this.hideStandPose.get(ai)?.witnessed) {
        this.sawHideMemory.set(ai, Math.max(this.sawHideMemory.get(ai) ?? 0, 2.5));
      } else {
        const rem = this.sawHideMemory.get(ai);
        if (rem !== undefined) {
          const next = rem - dtClamped;
          if (next <= 0) this.sawHideMemory.delete(ai);
          else this.sawHideMemory.set(ai, next);
        }
      }
      const cd = this.hideFakeCheckCooldown.get(ai);
      if (cd !== undefined) {
        const nextCd = cd - dtClamped;
        if (nextCd <= 0) this.hideFakeCheckCooldown.delete(ai);
        else this.hideFakeCheckCooldown.set(ai, nextCd);
      }
      const pn = this.hidePathNudge.get(ai);
      if (pn !== undefined) {
        const nextPn = pn - dtClamped;
        if (nextPn <= 0) this.hidePathNudge.delete(ai);
        else this.hidePathNudge.set(ai, nextPn);
      }
    } else {
      this.sawHideMemory.delete(ai);
      this.hideWaitTimer.delete(ai);
      this.hideWaitTarget.delete(ai);
      this.hideStandPose.delete(ai);
      this.hideFakeCheckCooldown.delete(ai);
      this.hideLeavePose.delete(ai);
      this.hidePathNudge.delete(ai);
    }
  }

  public evaluatePullSnap(
    ai: EnemyAIController,
    snap: EnemyAISnapshot,
    mesh: EnemyMeshHandle,
    playerPose: EnemyAIPlayerTarget,
    controller: StealthController,
    camera: THREE.PerspectiveCamera,
    colliders: ColliderBox[],
    losScratch: ColliderBox[],
    dt: number,
  ): HidePullResult | null {
    this.activeStandAnxiety = 0;
    this.activeStandTime = 0;
    const stepDt = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.05) : 0;

    if (!snap.enabled || snap.ghostMode || Math.abs(playerPose.feetY - snap.y) > 1.25) {
      this.hideWaitTimer.delete(ai);
      this.hideWaitTarget.delete(ai);
      this.hideStandPose.delete(ai);
      this.hideLeavePose.delete(ai);
      this.hidePathNudge.delete(ai);
      mesh.root.rotation.x = 0;
      mesh.root.rotation.z = 0;
      return null;
    }

    // Smooth blend-back when leaving after a non-witnessed fake check
    const leaving = this.hideLeavePose.get(ai);
    if (leaving) {
      this.stepLeavePose(ai, snap, mesh, leaving, colliders, losScratch, stepDt);
      return null;
    }

    const spot = controller.getActiveHideSpotInfo(
      snap.x,
      snap.z,
      camera.position.x,
      camera.position.z,
    );
    if (!spot) {
      this.hideWaitTimer.delete(ai);
      this.hideWaitTarget.delete(ai);
      this.hideStandPose.delete(ai);
      mesh.root.rotation.x = 0;
      mesh.root.rotation.z = 0;
      return null;
    }

    const witnessedNow = (this.sawHideMemory.get(ai) ?? 0) > 0;
    const existing = this.hideStandPose.get(ai);
    if (existing && witnessedNow) {
      existing.witnessed = true;
    }

    const canFakeCheck =
      !witnessedNow &&
      (this.hideFakeCheckCooldown.get(ai) ?? 0) <= 0 &&
      (snap.state === 'search' || snap.state === 'chase');

    if (!existing && !witnessedNow && !canFakeCheck) {
      return null;
    }

    const hdx = spot.standX - snap.x;
    const hdz = spot.standZ - snap.z;
    const distToStand = Math.sqrt(hdx * hdx + hdz * hdz);
    const engageRange = witnessedNow ? 2.05 : HIDE_ENGAGE_RANGE;
    if (!existing) {
      const frontDot = (snap.x - spot.standX) * spot.outX + (snap.z - spot.standZ) * spot.outZ;
      const frontFromFace = (snap.x - spot.faceX) * spot.outX + (snap.z - spot.faceZ) * spot.outZ;
      const onFrontSide =
        spot.kind === 'bed'
          ? frontDot >= (witnessedNow ? -0.45 : -0.25)
          : frontFromFace >= 0.25 && frontDot >= (witnessedNow ? -0.78 : -0.60);
      const clearLow = hasLineOfSight3D(
        snap.x,
        snap.y + 0.35,
        snap.z,
        spot.standX,
        spot.floorY + 0.35,
        spot.standZ,
        colliders,
        losScratch,
      );
      const clearMid = hasLineOfSight3D(
        snap.x,
        snap.y + 1.0,
        snap.z,
        spot.standX,
        spot.floorY + 1.0,
        spot.standZ,
        colliders,
        losScratch,
      );
      if (!onFrontSide || !clearLow || !clearMid || distToStand > engageRange) {
        if (distToStand <= 5.5 && (this.hidePathNudge.get(ai) ?? 0) <= 0) {
          this.hidePathNudge.set(ai, 1.05);
          ai.alertToNoise(spot.standX, spot.standZ, {
            y: spot.floorY,
            radius: 30,
            loudness: 1.0,
            kind: 'custom',
          });
        }
        return null;
      }
    }

    const pose = existing ?? {
      x: snap.x,
      z: snap.z,
      yaw: snap.yaw,
      arrived: false,
      witnessed: witnessedNow,
      headYaw: 0,
      headRoll: 0,
      leanX: 0,
      shock: 0,
      bobPhase: 0,
      bobAmp: 0,
      settleBlend: 0,
    };
    if (!existing) {
      this.hideStandPose.set(ai, pose);
    }

    // Smooth ease-out creeping approach onto the front standing spot
    const toX = spot.standX - pose.x;
    const toZ = spot.standZ - pose.z;
    const rem = Math.sqrt(toX * toX + toZ * toZ);
    let speedNow = 0;
    if (rem > 0.035) {
      speedNow = Math.min(1.52, Math.max(0.28, rem * 3.0));
      const move = Math.min(rem, speedNow * stepDt);
      pose.x += (toX / rem) * move;
      pose.z += (toZ / rem) * move;
      pose.arrived = rem <= 0.09;
    } else {
      pose.x += (spot.standX - pose.x) * (1 - Math.exp(-stepDt * 12));
      pose.z += (spot.standZ - pose.z) * (1 - Math.exp(-stepDt * 12));
      pose.arrived = true;
    }
    const targetBobAmp = Math.min(1, speedNow / 1.15) * 0.020;
    pose.bobAmp += (targetBobAmp - pose.bobAmp) * (1 - Math.exp(-stepDt * 9));
    pose.bobPhase += stepDt * (4.2 + speedNow * 2.4);
    const walkBob = Math.abs(Math.sin(pose.bobPhase)) * pose.bobAmp;

    const faceYaw = Math.atan2(spot.faceX - pose.x, spot.faceZ - pose.z);
    const walkYaw = rem > 0.22 ? Math.atan2(toX, toZ) : faceYaw;
    const yawBlend = Math.max(0, Math.min(1, (rem - 0.16) / 0.26));
    const sinT = Math.sin(faceYaw) * (1 - yawBlend) + Math.sin(walkYaw) * yawBlend;
    const cosT = Math.cos(faceYaw) * (1 - yawBlend) + Math.cos(walkYaw) * yawBlend;
    const targetYaw = Math.atan2(sinT, cosT);
    let dyaw = targetYaw - pose.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    pose.yaw += dyaw * (1 - Math.exp(-stepDt * (pose.arrived ? 5.2 : 6.5)));

    const waitElapsed = this.hideWaitTimer.get(ai) ?? 0;
    const targetDelayForPose = this.hideWaitTarget.get(ai) ?? 3.5;
    const progress = pose.arrived ? Math.min(1, waitElapsed / Math.max(1, targetDelayForPose)) : 0;
    pose.settleBlend += ((pose.arrived ? 1 : 0) - pose.settleBlend) * (1 - Math.exp(-stepDt * 5.8));

    let desiredHeadYaw = 0;
    let desiredHeadRoll = 0;
    let desiredLeanX = 0;
    let desiredShock = 0;
    if (pose.arrived) {
      const lookLeft =
        smooth01((waitElapsed - 0.45) / 0.36) * (1 - smooth01((waitElapsed - 1.25) / 0.34));
      const lookRight =
        smooth01((waitElapsed - 1.65) / 0.36) * (1 - smooth01((waitElapsed - 2.45) / 0.34));
      const lockOn = smooth01((waitElapsed - 2.55) / 0.48);
      desiredHeadYaw = -0.24 * lookLeft + 0.26 * lookRight;
      desiredHeadRoll = 0.048 * lookLeft - 0.052 * lookRight + 0.026 * lockOn;
      desiredLeanX =
        (spot.kind === 'chest' ? 0.11 : 0.085) * smooth01(waitElapsed / 1.4) + 0.045 * lockOn;
      desiredShock =
        0.35 * (1 - lookLeft) * (1 - lookRight) * smooth01(waitElapsed / 0.9) + 0.55 * lockOn;
      if (progress > this.activeStandAnxiety) {
        this.activeStandAnxiety = progress;
        this.activeStandTime = waitElapsed;
      }
    }
    const headLerp = 1 - Math.exp(-stepDt * 5.5);
    pose.headYaw += (desiredHeadYaw - pose.headYaw) * headLerp;
    pose.headRoll += (desiredHeadRoll - pose.headRoll) * headLerp;
    pose.leanX += (desiredLeanX - pose.leanX) * (1 - Math.exp(-stepDt * 3.8));
    pose.shock += (desiredShock - pose.shock) * headLerp;

    const breathY = pose.settleBlend * Math.sin(waitElapsed * 2.2) * 0.011;
    const eyePitch =
      spot.kind === 'bed'
        ? 0.24 + 0.06 * progress
        : spot.kind === 'chest'
          ? 0.18 + 0.06 * progress
          : 0.04 + 0.04 * progress;

    mesh.setPose(
      pose.x,
      spot.floorY + walkBob + breathY,
      pose.z,
      pose.yaw,
      'search',
      pose.headYaw,
      eyePitch,
      0,
      1.0,
      1.0,
      pose.shock,
      0.45 + 0.30 * progress,
      0,
      pose.arrived && progress > 0.58,
    );
    mesh.root.rotation.order = 'YXZ';
    mesh.root.rotation.x = pose.leanX;
    mesh.root.rotation.z = pose.headRoll;
    mesh.setFovVisible(false);
    ai.syncPose?.(pose.x, spot.floorY, pose.z, pose.yaw);

    if (!pose.arrived) {
      return null;
    }
    let targetDelay = this.hideWaitTarget.get(ai);
    if (targetDelay === undefined) {
      targetDelay = 2.4 + Math.random() * 2.0;
      this.hideWaitTarget.set(ai, targetDelay);
      this.hideWaitTimer.set(ai, 0);
    }
    const nextWait = waitElapsed + stepDt;
    this.hideWaitTimer.set(ai, nextWait);
    if (nextWait >= targetDelay) {
      if (pose.witnessed) {
        return {
          snap,
          standX: pose.x,
          standZ: pose.z,
          spot,
          startRotX: pose.leanX,
          startRotZ: pose.headRoll,
        };
      }
      const syncedLeave = Boolean(ai.finishHidingCheck);
      if (syncedLeave) {
        ai.finishHidingCheck!(pose.x, spot.floorY, pose.z, pose.yaw);
      }
      this.hideLeavePose.set(ai, {
        x: pose.x,
        y: spot.floorY,
        z: pose.z,
        yaw: pose.yaw,
        timer: 0,
        leanX: pose.leanX,
        rollZ: pose.headRoll,
        syncRootOnly: syncedLeave,
      });
      this.hideStandPose.delete(ai);
      this.hideWaitTimer.delete(ai);
      this.hideWaitTarget.delete(ai);
      this.hideFakeCheckCooldown.set(ai, 12.0);
      const traits = ai.getTraits();
      mesh.setFovVisible(!(traits.blind || traits.hideFov));
    }
    return null;
  }

  private stepLeavePose(
    ai: EnemyAIController,
    snap: EnemyAISnapshot,
    mesh: EnemyMeshHandle,
    leaving: HideLeavePose,
    colliders: ColliderBox[],
    losScratch: ColliderBox[],
    stepDt: number,
  ): void {
    leaving.timer += stepDt;
    const relax = 1 - Math.exp(-stepDt * 5.2);
    leaving.leanX += (0 - leaving.leanX) * relax;
    leaving.rollZ += (0 - leaving.rollZ) * relax;
    if (leaving.syncRootOnly) {
      if (
        leaving.timer >= 1.0 ||
        (Math.abs(leaving.leanX) < 0.002 && Math.abs(leaving.rollZ) < 0.002)
      ) {
        this.hideLeavePose.delete(ai);
        mesh.root.rotation.x = 0;
        mesh.root.rotation.z = 0;
      } else {
        mesh.root.rotation.order = 'YXZ';
        mesh.root.rotation.x = leaving.leanX;
        mesh.root.rotation.z = leaving.rollZ;
      }
      return;
    }
    const dx = snap.x - leaving.x;
    const dz = snap.z - leaving.z;
    const rem = Math.sqrt(dx * dx + dz * dz);
    const clearLow = hasLineOfSight3D(
      leaving.x,
      leaving.y + 0.35,
      leaving.z,
      snap.x,
      snap.y + 0.35,
      snap.z,
      colliders,
      losScratch,
    );
    const clearMid = hasLineOfSight3D(
      leaving.x,
      leaving.y + 1.0,
      leaving.z,
      snap.x,
      snap.y + 1.0,
      snap.z,
      colliders,
      losScratch,
    );
    if (rem <= 0.14 || leaving.timer >= 1.25 || (!clearLow && !clearMid)) {
      this.hideLeavePose.delete(ai);
      mesh.root.rotation.x = 0;
      mesh.root.rotation.z = 0;
      return;
    }
    const speed = Math.min(1.42, 0.55 + rem * 1.4);
    const move = Math.min(rem, speed * stepDt);
    leaving.x += (dx / rem) * move;
    leaving.z += (dz / rem) * move;
    leaving.y += (snap.y - leaving.y) * Math.min(1, stepDt * 6);
    const awayYaw = Math.atan2(dx, dz);
    let dyaw = awayYaw - leaving.yaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    leaving.yaw += dyaw * (1 - Math.exp(-stepDt * 4.8));
    const bobFade = Math.min(1, leaving.timer / 0.28) * Math.min(1, rem / 0.25);
    const walkBob = Math.abs(Math.sin(leaving.timer * 6.8)) * 0.018 * bobFade;
    mesh.setPose(
      leaving.x,
      leaving.y + walkBob,
      leaving.z,
      leaving.yaw,
      snap.state === 'chase' ? 'chase' : snap.state === 'search' ? 'search' : 'patrol',
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      false,
    );
    mesh.root.rotation.order = 'YXZ';
    mesh.root.rotation.x = leaving.leanX;
    mesh.root.rotation.z = leaving.rollZ;
    const traits = ai.getTraits();
    mesh.setFovVisible(!(traits.blind || traits.hideFov));
  }
}
