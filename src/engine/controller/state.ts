import { DEFAULT_PLAYER_SPAWN, PlayerSpawnConfig } from '../config';
import { ControllerState } from '../types';
import { CONTROLLER_CONSTANTS } from './constants';

export interface PlayerMotionState {
  posX: number;
  feetY: number;
  posZ: number;
  velX: number;
  velY: number;
  velZ: number;
  isGrounded: boolean;
  yaw: number;
  pitch: number;
  wantCrouch: boolean;
  isCrouchBlocked: boolean;
  wantSquint: boolean;
  squintAlpha: number;
  currentHeight: number;
  currentEyeHeight: number;
  stepSmoothOffset: number;
  currentFov: number;
  bobPhase: number;
  idleBreathPhase: number;
  bobOffset: number;
  bobOffsetX: number;
  bobRoll: number;
  bobPitch: number;
  limpYaw: number;
  limpSide: number;
  limpStepVar: number;
  limpTimer: number;
  limpDuration: number;
  limpPrevCycle: number;
  landingDip: number;
  landingDipTarget: number;
  landingPitch: number;
  landingPitchTarget: number;
  landingRoll: number;
  landingRollTarget: number;
  airPitch: number;
  strafeRoll: number;
  turnRoll: number;
  turnRollTarget: number;
  landingRecoveryTimer: number;
  fallPeakY: number;
  fallVarScale: number;
  fallRollBias: number;
  fallAirSwayPhase: number;
  isChased: boolean;
  isTrapped?: boolean;
}

export function createInitialMotionState(spawn?: Partial<PlayerSpawnConfig>): PlayerMotionState {
  const posX = spawn?.posX ?? DEFAULT_PLAYER_SPAWN.posX;
  const feetY = spawn?.feetY ?? DEFAULT_PLAYER_SPAWN.feetY;
  const posZ = spawn?.posZ ?? DEFAULT_PLAYER_SPAWN.posZ;
  const yaw = spawn?.yaw ?? DEFAULT_PLAYER_SPAWN.yaw;
  const pitch = spawn?.pitch ?? DEFAULT_PLAYER_SPAWN.pitch;

  return {
    posX,
    feetY,
    posZ,
    velX: 0,
    velY: 0,
    velZ: 0,
    isGrounded: true,
    yaw,
    pitch,
    wantCrouch: false,
    isCrouchBlocked: false,
    wantSquint: false,
    squintAlpha: 0,
    currentHeight: CONTROLLER_CONSTANTS.STAND_HEIGHT,
    currentEyeHeight: CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT,
    stepSmoothOffset: 0,
    currentFov: CONTROLLER_CONSTANTS.FOV,
    bobPhase: 0,
    idleBreathPhase: 0,
    bobOffset: 0,
    bobOffsetX: 0,
    bobRoll: 0,
    bobPitch: 0,
    limpYaw: 0,
    limpSide: 1,
    limpStepVar: 1,
    limpTimer: 0,
    limpDuration: 0,
    limpPrevCycle: 0,
    landingDip: 0,
    landingDipTarget: 0,
    landingPitch: 0,
    landingPitchTarget: 0,
    landingRoll: 0,
    landingRollTarget: 0,
    airPitch: 0,
    strafeRoll: 0,
    turnRoll: 0,
    turnRollTarget: 0,
    landingRecoveryTimer: 0,
    fallPeakY: feetY,
    fallVarScale: 1,
    fallRollBias: 1,
    fallAirSwayPhase: 0,
    isChased: false,
    isTrapped: false,
  };
}

export function createDefaultControllerState(): ControllerState {
  return {
    isCrouched: false,
    isFalling: false,
    isHardLanding: false,
    isCrouchBlocked: false,
    isPointerLocked: false,
    canVault: false,
    isVaulting: false,
    canClimb: false,
    isClimbing: false,
    canHide: false,
    isHiding: false,
    isBedHiding: false,
    isChestHiding: false,
    isLockerAnimating: false,
    isCabinetAnimating: false,
    isBedAnimating: false,
    isChestAnimating: false,
    canPickup: false,
    hasHeldItem: false,
    heldItemKind: null,
    heldItemUses: 0,
    heldItemMaxUses: 0,
    heldItemLabel: null,
    canDoorOpen: false,
    canDoorClose: false,
    isDoorAnimating: false,
    isSquinting: false,
    isUsingGamepad: false,
    isTrapped: false,
    canRemoveTrap: false,
    trapEscapeProgress: 0,
    trapAutoReleaseRemainingSec: 0,
    trapAutoReleaseProgress: 0,
  };
}

export function resetMotionCameraOffsets(state: PlayerMotionState): void {
  state.bobPhase = 0;
  state.bobOffset = 0;
  state.bobOffsetX = 0;
  state.bobRoll = 0;
  state.bobPitch = 0;
  state.limpYaw = 0;
  state.limpPrevCycle = 0;
  state.landingDip = 0;
  state.landingDipTarget = 0;
  state.landingPitch = 0;
  state.landingPitchTarget = 0;
  state.landingRoll = 0;
  state.landingRollTarget = 0;
  state.airPitch = 0;
  state.strafeRoll = 0;
  state.turnRoll = 0;
  state.turnRollTarget = 0;
  state.landingRecoveryTimer = 0;
}

export function prepareTransitionStart(state: PlayerMotionState): void {
  state.velX = 0;
  state.velY = 0;
  state.velZ = 0;
  state.wantCrouch = false;
  state.isCrouchBlocked = false;
  state.wantSquint = false;
  state.squintAlpha = 0;
  resetMotionCameraOffsets(state);
  state.stepSmoothOffset = 0;
}

export function settleStandingState(
  state: PlayerMotionState,
  x: number,
  y: number,
  z: number,
): void {
  state.posX = x;
  state.feetY = y;
  state.posZ = z;
  state.fallPeakY = y;
  state.velX = 0;
  state.velY = 0;
  state.velZ = 0;
  state.isGrounded = true;
  state.currentHeight = CONTROLLER_CONSTANTS.STAND_HEIGHT;
  state.currentEyeHeight = CONTROLLER_CONSTANTS.STAND_EYE_HEIGHT;
}
