import type * as THREE from 'three';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  disabled?: boolean;
  collisionMask?: 'all' | 'player' | 'item';
}

export interface VaultWall {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
  centerX: number;
  meshes: THREE.Object3D[];
}

export interface HidingLocker {
  centerX: number;
  centerZ: number;
  outX: number;
  outZ: number;
  intoYaw: number;
  outYaw: number;
  floorY: number;
  frontAnchorDist: number;
  insideDist: number;
  doorPivot: THREE.Object3D;
  interactMeshes: THREE.Object3D[];
  doorCollider: ColliderBox;
}

export type CabinetVariant = 'single' | 'double';

export interface HidingCabinet {
  variant: CabinetVariant;
  centerX: number;
  centerZ: number;
  outX: number;
  outZ: number;
  intoYaw: number;
  outYaw: number;
  floorY: number;
  frontAnchorDist: number;
  insideDist: number;
  leftDoorPivot: THREE.Object3D;
  rightDoorPivot: THREE.Object3D | null;
  interactMeshes: THREE.Object3D[];
  doorCollider: ColliderBox;
}

export interface HidingBed {
  centerX: number;
  centerZ: number;
  sideX: number;
  sideZ: number;
  fwdX: number;
  fwdZ: number;
  rotY: number;
  halfW: number;
  halfL: number;
  floorY: number;
  frontOffset: number;
  interactMeshes: THREE.Object3D[];
}

export interface HidingChest {
  centerX: number;
  centerZ: number;
  sideX: number;
  sideZ: number;
  outX: number;
  outZ: number;
  intoYaw: number;
  outYaw: number;
  halfW: number;
  halfD: number;
  floorY: number;
  insideFloorY: number;
  boxTopY: number;
  frontAnchorDist: number;
  lidPivot: THREE.Object3D;
  interactMeshes: THREE.Object3D[];
  lidCollider: ColliderBox;
}

export interface ClimbLadder {
  bottomX: number;
  bottomZ: number;
  bottomY: number;
  climbX: number;
  climbZ: number;
  topX: number;
  topZ: number;
  topY: number;
  outX: number;
  outZ: number;
  intoYaw: number;
  interactMeshes: THREE.Object3D[];
}

export interface SceneDoor {
  centerX: number;
  centerZ: number;
  fwdX: number;
  fwdZ: number;
  doorPivot: THREE.Object3D;
  handlePivot: THREE.Object3D;
  openAngle: number;
  isOpen: boolean;
  isAnimating: boolean;
  isOpeningAnim: boolean;
  animTime: number;
  fromAngle: number;
  toAngle: number;
  closedCollider: ColliderBox;
  openPosCollider: ColliderBox;
  openNegCollider: ColliderBox;
  pendingCollider: ColliderBox | null;
  interactMeshes: THREE.Object3D[];
  isCabinetDoor?: boolean;
  fixedOpenAngle?: number;
}

export interface PickupGlowHandle {
  update: (dt: number, elapsed: number, isHeld: boolean, isTargeted: boolean) => void;
}

export type PickupItemKind = 'standard' | 'pepper_spray' | 'cursed' | 'shotgun' | 'shotgun_ammo';

export interface PickupItem {
  id: string;
  label: string;
  kind?: PickupItemKind;
  usesRemaining?: number;
  maxUses?: number;
  consumed?: boolean;
  centerX: number;
  centerY: number;
  centerZ: number;
  halfWidth?: number;
  halfHeight?: number;
  halfDepth?: number;
  radius?: number;
  spawnX?: number;
  spawnY?: number;
  spawnZ?: number;
  spawnYaw?: number;
  mesh: THREE.Object3D;
  hitMesh: THREE.Object3D;
  interactMeshes: THREE.Object3D[];
  glow?: PickupGlowHandle;
  isHeld?: boolean;
}

export interface ControllerState {
  isCrouched: boolean;
  isFalling: boolean;
  isHardLanding: boolean;
  isCrouchBlocked: boolean;
  isPointerLocked: boolean;
  canVault: boolean;
  isVaulting: boolean;
  canClimb: boolean;
  isClimbing: boolean;
  canHide: boolean;
  isHiding: boolean;
  isBedHiding: boolean;
  isChestHiding: boolean;
  isLockerAnimating: boolean;
  isCabinetAnimating: boolean;
  isBedAnimating: boolean;
  isChestAnimating: boolean;
  canPickup: boolean;
  hasHeldItem: boolean;
  heldItemKind?: PickupItemKind | null;
  heldItemUses?: number;
  heldItemMaxUses?: number;
  heldItemLabel?: string | null;
  canDoorOpen: boolean;
  canDoorClose: boolean;
  isDoorAnimating: boolean;
  isSquinting: boolean;
  isUsingGamepad?: boolean;
  isTrapped?: boolean;
  canRemoveTrap?: boolean;
  trapEscapeProgress?: number;
  trapAutoReleaseRemainingSec?: number;
  trapAutoReleaseProgress?: number;
}
