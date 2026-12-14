import type * as THREE from 'three';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  disabled?: boolean;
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

export interface ControllerState {
  isCrouched: boolean;
  isCrouchBlocked: boolean;
  isPointerLocked: boolean;
  canVault: boolean;
  isVaulting: boolean;
  canHide: boolean;
  isHiding: boolean;
  isLockerAnimating: boolean;
  isBedAnimating: boolean;
}
