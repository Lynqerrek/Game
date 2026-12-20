export interface MovementModifiers {
  frozen: boolean;
  gravityScale: number;
  jumpEnabled: boolean;
  jumpStrength: number;
  airJumpEnabled: boolean;
  maxAirJumps: number;
  autoBunnyHop: boolean;
  jumpKey: string;
  sprintEnabled: boolean;
  sprintMultiplier: number;
  sprintKey: string;
  speedScale: number;
  crouchSpeedScale: number;
  accelScale: number;
  frictionScale: number;
  airControlScale: number;
  airDragScale: number;
  forceCrouch: boolean | null;
  allowCrouch: boolean;
  bobScale: number;
  fovDynamicScale: number;
  invertMoveX: boolean;
  invertMoveZ: boolean;
}

export interface LookModifiers {
  sensitivityScale: number;
  invertX: boolean;
  invertY: boolean;
  lockLook: boolean;
  maxPitchRad: number | null;
  turnRollScale: number;
}

export type CameraMode = 'first-person' | 'third-person' | 'freecam' | 'fixed';

export interface CameraModPatch {
  mode?: CameraMode;
  fov?: number | null;
  viewModelFov?: number | null;
  near?: number | null;
  far?: number | null;
  zoom?: number | null;
  aspect?: number | null;
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
  roll?: number;
  thirdPersonDistance?: number;
  thirdPersonCollision?: boolean;
  freecamSpeed?: number;
  hideViewModel?: boolean | null;
  bobScale?: number;
  fovDynamicScale?: number;
  sensitivityScale?: number;
  invertX?: boolean;
  invertY?: boolean;
  lockLook?: boolean;
  maxPitchRad?: number | null;
  turnRollScale?: number;
}

export interface CameraModSnapshot {
  mode: CameraMode;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
  viewModelFov: number;
  near: number;
  far: number;
  zoom: number;
  aspect: number;
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  thirdPersonDistance: number;
  thirdPersonCollision: boolean;
  freecamSpeed: number;
  shakeActive: boolean;
  bobScale: number;
  sensitivityScale: number;
  invertX: boolean;
  invertY: boolean;
  lockLook: boolean;
}

export function createDefaultMovementModifiers(): MovementModifiers {
  return {
    frozen: false,
    gravityScale: 1,
    jumpEnabled: false,
    jumpStrength: 6.8,
    airJumpEnabled: false,
    maxAirJumps: 1,
    autoBunnyHop: false,
    jumpKey: 'Space',
    sprintEnabled: false,
    sprintMultiplier: 1.65,
    sprintKey: 'ShiftLeft',
    speedScale: 1,
    crouchSpeedScale: 1,
    accelScale: 1,
    frictionScale: 1,
    airControlScale: 1,
    airDragScale: 1,
    forceCrouch: null,
    allowCrouch: true,
    bobScale: 1,
    fovDynamicScale: 1,
    invertMoveX: false,
    invertMoveZ: false,
  };
}

export function createDefaultLookModifiers(): LookModifiers {
  return {
    sensitivityScale: 1,
    invertX: false,
    invertY: false,
    lockLook: false,
    maxPitchRad: null,
    turnRollScale: 1,
  };
}

export function finiteClamp(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback;
}

export function applyMovementModifiersPatch(
  target: MovementModifiers,
  patch: Partial<MovementModifiers>,
): void {
  if (patch.frozen !== undefined) target.frozen = Boolean(patch.frozen);
  if (patch.gravityScale !== undefined) {
    target.gravityScale = finiteClamp(patch.gravityScale, target.gravityScale, -5, 10);
  }
  if (patch.jumpEnabled !== undefined) target.jumpEnabled = Boolean(patch.jumpEnabled);
  if (patch.jumpStrength !== undefined) {
    target.jumpStrength = finiteClamp(patch.jumpStrength, target.jumpStrength, 0, 40);
  }
  if (patch.airJumpEnabled !== undefined) target.airJumpEnabled = Boolean(patch.airJumpEnabled);
  if (patch.maxAirJumps !== undefined) {
    target.maxAirJumps = Math.round(finiteClamp(patch.maxAirJumps, target.maxAirJumps, 0, 20));
  }
  if (patch.autoBunnyHop !== undefined) target.autoBunnyHop = Boolean(patch.autoBunnyHop);
  if (typeof patch.jumpKey === 'string' && patch.jumpKey.length > 0) target.jumpKey = patch.jumpKey;
  if (patch.sprintEnabled !== undefined) target.sprintEnabled = Boolean(patch.sprintEnabled);
  if (patch.sprintMultiplier !== undefined) {
    target.sprintMultiplier = finiteClamp(patch.sprintMultiplier, target.sprintMultiplier, 0.25, 8);
  }
  if (typeof patch.sprintKey === 'string' && patch.sprintKey.length > 0) {
    target.sprintKey = patch.sprintKey;
  }
  if (patch.speedScale !== undefined) {
    target.speedScale = finiteClamp(patch.speedScale, target.speedScale, 0.05, 15);
  }
  if (patch.crouchSpeedScale !== undefined) {
    target.crouchSpeedScale = finiteClamp(patch.crouchSpeedScale, target.crouchSpeedScale, 0.05, 10);
  }
  if (patch.accelScale !== undefined) {
    target.accelScale = finiteClamp(patch.accelScale, target.accelScale, 0.02, 20);
  }
  if (patch.frictionScale !== undefined) {
    target.frictionScale = finiteClamp(patch.frictionScale, target.frictionScale, 0, 10);
  }
  if (patch.airControlScale !== undefined) {
    target.airControlScale = finiteClamp(patch.airControlScale, target.airControlScale, 0, 20);
  }
  if (patch.airDragScale !== undefined) {
    target.airDragScale = finiteClamp(patch.airDragScale, target.airDragScale, 0, 20);
  }
  if (patch.forceCrouch !== undefined) {
    target.forceCrouch = patch.forceCrouch === null ? null : Boolean(patch.forceCrouch);
  }
  if (patch.allowCrouch !== undefined) target.allowCrouch = Boolean(patch.allowCrouch);
  if (patch.bobScale !== undefined) {
    target.bobScale = finiteClamp(patch.bobScale, target.bobScale, 0, 5);
  }
  if (patch.fovDynamicScale !== undefined) {
    target.fovDynamicScale = finiteClamp(patch.fovDynamicScale, target.fovDynamicScale, 0, 5);
  }
  if (patch.invertMoveX !== undefined) target.invertMoveX = Boolean(patch.invertMoveX);
  if (patch.invertMoveZ !== undefined) target.invertMoveZ = Boolean(patch.invertMoveZ);
}

export function applyLookModifiersPatch(
  target: LookModifiers,
  patch: Partial<LookModifiers>,
): void {
  if (patch.sensitivityScale !== undefined) {
    target.sensitivityScale = finiteClamp(patch.sensitivityScale, target.sensitivityScale, 0, 10);
  }
  if (patch.invertX !== undefined) target.invertX = Boolean(patch.invertX);
  if (patch.invertY !== undefined) target.invertY = Boolean(patch.invertY);
  if (patch.lockLook !== undefined) target.lockLook = Boolean(patch.lockLook);
  if (patch.maxPitchRad !== undefined) {
    target.maxPitchRad =
      patch.maxPitchRad === null
        ? null
        : finiteClamp(patch.maxPitchRad, Math.PI * 0.48, 0.05, Math.PI * 0.495);
  }
  if (patch.turnRollScale !== undefined) {
    target.turnRollScale = finiteClamp(patch.turnRollScale, target.turnRollScale, 0, 8);
  }
}
