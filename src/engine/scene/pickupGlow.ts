import * as THREE from 'three';
import { PickupGlowHandle } from '../types';
import { ResourceTracker } from './meshHelpers';

const GLOW_COLOR = 0xfff3cf;
const WORLD_LIFT = 0.025;

let cachedGlimmerTex: THREE.DataTexture | null = null;

function createGlimmerTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) * 0.5;

  for (let y = 0; y < size; y++) {
    const ny = (y - half) / half;
    for (let x = 0; x < size; x++) {
      const nx = (x - half) / half;
      const r = Math.hypot(nx, ny);
      let alpha = 0;
      if (r < 1) {
        const outer = Math.pow(1 - r, 2.5) * 0.45;
        const core = Math.exp(-r * r * 10.5) * 0.35;
        alpha = Math.min(1, outer + core);
      }
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export interface PickupGlowOptions {
  track: ResourceTracker;
  parent: THREE.Object3D;
  itemMeshes: THREE.Mesh[];
  size?: number;
  phaseOffset?: number;
  color?: number;
}

export function attachItemGlow({
  track,
  parent,
  itemMeshes,
  size = 0.22,
  phaseOffset = 0,
  color = GLOW_COLOR,
}: PickupGlowOptions): PickupGlowHandle {
  // Stamp item pixels into stencil buffer (ref=1) without changing item colors or lighting
  for (let i = 0; i < itemMeshes.length; i++) {
    const mesh = itemMeshes[i];
    mesh.renderOrder = 1;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (let m = 0; m < mats.length; m++) {
      const mat = mats[m];
      mat.stencilWrite = true;
      mat.stencilRef = 1;
      mat.stencilFunc = THREE.AlwaysStencilFunc;
      mat.stencilFail = THREE.KeepStencilOp;
      mat.stencilZFail = THREE.KeepStencilOp;
      mat.stencilZPass = THREE.ReplaceStencilOp;
    }
  }

  if (!cachedGlimmerTex) {
    cachedGlimmerTex = createGlimmerTexture();
  }

  // Proxy sprite drives pulsed opacity/scale state and acts as stencil-masked fallback;
  // WorldRenderer renders the crisp depth-occluded silhouette glow pass using its opacity.
  const spriteMat = track(
    new THREE.SpriteMaterial({
      map: cachedGlimmerTex,
      color,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      stencilWrite: true,
      stencilWriteMask: 0x00,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilFuncMask: 0xff,
      stencilFail: THREE.KeepStencilOp,
      stencilZFail: THREE.KeepStencilOp,
      stencilZPass: THREE.KeepStencilOp,
    }),
  );

  const sprite = new THREE.Sprite(spriteMat);
  sprite.name = 'item-glimmer';
  sprite.renderOrder = 2;
  sprite.userData.noShadow = true;
  sprite.userData.isGlimmer = true;
  const baseScale = Math.max(0.22, size) * 2.15;
  sprite.scale.set(baseScale, baseScale, 1);
  sprite.position.set(0, WORLD_LIFT, 0);
  parent.add(sprite);

  let currentOpacity = 0.48;
  let currentScale = baseScale;
  let lastAppliedScale = baseScale;
  let lastUpX = 0;
  let lastUpY = 1;
  let lastUpZ = 0;

  return {
    update: (dt: number, elapsed: number, isHeld: boolean, isTargeted: boolean) => {
      if (isHeld) {
        if (sprite.visible) {
          currentOpacity = 0;
          spriteMat.opacity = 0;
          sprite.visible = false;
        }
        return;
      }

      const pulse = 0.5 - 0.5 * Math.cos(elapsed * 2.15 + phaseOffset);
      const targetOpacity = isTargeted ? 0.62 + pulse * 0.14 : 0.22 + pulse * 0.18;
      const targetScale = baseScale * (isTargeted ? 1.03 + pulse * 0.05 : 0.90 + pulse * 0.09);

      if (dt > 0) {
        currentOpacity = THREE.MathUtils.damp(currentOpacity, targetOpacity, 10, dt);
        currentScale = THREE.MathUtils.damp(currentScale, targetScale, 10, dt);
      } else {
        currentOpacity = targetOpacity;
        currentScale = targetScale;
      }

      const vis = currentOpacity > 0.01;
      if (sprite.visible !== vis) sprite.visible = vis;
      if (Math.abs(spriteMat.opacity - currentOpacity) > 1e-4) {
        spriteMat.opacity = currentOpacity;
      }
      if (Math.abs(lastAppliedScale - currentScale) > 1e-4) {
        lastAppliedScale = currentScale;
        sprite.scale.set(currentScale, currentScale, 1);
      }

      const el = parent.matrixWorld.elements;
      const ux = el[1];
      const uy = el[5];
      const uz = el[9];
      if (ux !== lastUpX || uy !== lastUpY || uz !== lastUpZ) {
        lastUpX = ux;
        lastUpY = uy;
        lastUpZ = uz;
        sprite.position.set(ux * WORLD_LIFT, uy * WORLD_LIFT, uz * WORLD_LIFT);
      }
    },
  };
}
