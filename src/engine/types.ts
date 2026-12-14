import type * as THREE from 'three';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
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

export interface ControllerState {
  isCrouched: boolean;
  isCrouchBlocked: boolean;
  isPointerLocked: boolean;
  canVault: boolean;
  isVaulting: boolean;
}
