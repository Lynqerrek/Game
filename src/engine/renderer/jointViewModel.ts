import * as THREE from 'three';
import { createMlgJointModel } from '../scene/mlgJointModel';
import type { WorldSmokeSystem } from '../scene/worldSmoke';

export interface JointViewModelHandle {
  /** Returns current puff intensity bonus (0..1) and whether smoke just triggered */
  update: (
    dt: number,
    activeInMode: boolean,
    holdingRmb: boolean,
    canShow: boolean,
    worldCamera: THREE.PerspectiveCamera,
  ) => { puffLevel: number; exhaled: boolean; smokingAlpha: number; inhaleCharge: number };
  hasVisibleContent: () => boolean;
  reset: () => void;
  dispose: () => void;
}

const MAX_PUFFS_PER_HOLD = 18; // Long continuous breathed-out smoke plume per single RMB hold

/**
 * Always-visible procedural MLG joint viewmodel attached to the fixed-FOV viewModelCamera,
 * emitting big, connected, fluid 3D smoke plumes through the shared WorldSmokeSystem.
 * Holding RMB lowers the joint downward and releases a capped billowing cloud per hold.
 */
export function createJointViewModel(
  smokeSystem: WorldSmokeSystem,
  viewModelCamera: THREE.PerspectiveCamera,
): JointViewModelHandle {
  const anchor = new THREE.Group();
  anchor.rotation.order = 'YXZ';
  anchor.visible = false;
  viewModelCamera.add(anchor);

  // Iconic long tapered MLG meme cone (narrow mouthpiece at +Z, chunky fiery ember at -Z)
  const mlgJoint = createMlgJointModel({ length: 0.24, withLight: true });
  anchor.add(mlgJoint.group);

  const localTipVec = new THREE.Vector3();
  const spawnPosScratch = new THREE.Vector3();
  const spawnVelScratch = new THREE.Vector3();

  let showAlpha = 0; // 0 = hidden (normal mode / concealed), 1 = always visible in high mode
  let lowerAlpha = 0; // 0 = resting corner pose, 1 = lowered down while holding RMB
  let inhaleCharge = 0;
  let puffLevel = 0;
  let tipSmokeTimer = 0;
  let exhaleSmokeTimer = 0;
  let holdPuffsRemaining = MAX_PUFFS_PER_HOLD;
  let clock = 0;
  let prevSmoking = false;

  // Offscreen drop pose (used when switching modes or hiding)
  const hiddenPos = new THREE.Vector3(-0.24, -0.38, -0.18);
  // Iconic MLG always-visible lower-left resting pose
  const restPos = new THREE.Vector3(-0.118, -0.115, -0.255);
  // Gets LOWER while holding RMB (tucking down toward mouth below camera)
  const smokePos = new THREE.Vector3(-0.078, -0.205, -0.215);

  const hiddenRot = new THREE.Euler(-0.42, 0.25, -0.22, 'YXZ');
  const restRot = new THREE.Euler(0.14, 0.52, -0.08, 'YXZ');
  const smokeRot = new THREE.Euler(0.04, 0.38, -0.05, 'YXZ');

  return {
    update: (rawDt, activeInMode, holdingRmb, canShow, worldCamera) => {
      const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0;
      clock += dt;

      const wantVisible = activeInMode && canShow;
      const wantSmoke = wantVisible && holdingRmb;

      const showTarget = wantVisible ? 1 : 0;
      const showSpeed = wantVisible ? 6.4 : 6.0;
      showAlpha += (showTarget - showAlpha) * (1 - Math.exp(-dt * showSpeed));
      if (showAlpha < 0.004 && !wantVisible) showAlpha = 0;

      const lowerTarget = wantSmoke ? 1 : 0;
      const lowerSpeed = wantSmoke ? 6.8 : 5.2;
      lowerAlpha += (lowerTarget - lowerAlpha) * (1 - Math.exp(-dt * lowerSpeed));
      if (lowerAlpha < 0.004 && !wantSmoke) lowerAlpha = 0;

      let exhaled = false;
      if (wantSmoke) {
        inhaleCharge = Math.min(1, inhaleCharge + dt * 0.72);
        puffLevel = Math.min(1, puffLevel + dt * 0.36);

        // Release a long continuous breathed-out 3D smoke plume per single RMB hold
        if (holdPuffsRemaining > 0) {
          exhaleSmokeTimer -= dt;
          if (exhaleSmokeTimer <= 0) {
            exhaleSmokeTimer = prevSmoking ? 0.065 : 0.01;
            holdPuffsRemaining -= 1;
            if (!prevSmoking) exhaled = true;

            spawnPosScratch.set(
              (Math.random() - 0.5) * 0.08,
              -0.14 + (Math.random() - 0.5) * 0.04,
              -0.55,
            );
            spawnPosScratch.applyQuaternion(worldCamera.quaternion).add(worldCamera.position);

            spawnVelScratch.set(
              (Math.random() - 0.5) * 0.24,
              0.08 + Math.random() * 0.12,
              -2.0 - Math.random() * 0.55,
            );
            spawnVelScratch.applyQuaternion(worldCamera.quaternion);

            smokeSystem.spawn(spawnPosScratch, spawnVelScratch, {
              life: 4.8 + Math.random() * 1.4,
              startScale: 0.22,
              maxScale: 1.6 + Math.random() * 0.5,
              opacity: 0.36 + Math.min(0.12, puffLevel * 0.12),
              isExhale: true,
              source: 'player',
            });
          }
        }
      } else {
        // Reset per-hold smoke budget only once RMB is released
        holdPuffsRemaining = MAX_PUFFS_PER_HOLD;
        exhaleSmokeTimer = 0;
        inhaleCharge = Math.max(0, inhaleCharge - dt * 2.4);
        puffLevel = Math.max(0, puffLevel - dt * 0.05);
      }
      prevSmoking = wantSmoke;

      const show = showAlpha > 0.005;
      if (anchor.visible !== show) {
        anchor.visible = show;
      }

      if (show) {
        const s = showAlpha * showAlpha * (3 - 2 * showAlpha);
        const l = lowerAlpha * lowerAlpha * (3 - 2 * lowerAlpha);

        const idleBobY = Math.sin(clock * 1.55) * 0.0038 * s;
        const idleSwayX = Math.sin(clock * 0.92) * 0.0022 * s;
        const px =
          THREE.MathUtils.lerp(THREE.MathUtils.lerp(hiddenPos.x, restPos.x, s), smokePos.x, l) +
          idleSwayX;
        const py =
          THREE.MathUtils.lerp(THREE.MathUtils.lerp(hiddenPos.y, restPos.y, s), smokePos.y, l) +
          idleBobY;
        const pz = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(hiddenPos.z, restPos.z, s),
          smokePos.z,
          l,
        );

        const rx = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(hiddenRot.x, restRot.x, s),
          smokeRot.x,
          l,
        );
        const ry = THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(hiddenRot.y, restRot.y, s),
          smokeRot.y,
          l,
        );
        const rz =
          THREE.MathUtils.lerp(THREE.MathUtils.lerp(hiddenRot.z, restRot.z, s), smokeRot.z, l) +
          Math.sin(clock * 1.15) * 0.012 * s;

        anchor.position.set(px, py, pz);
        anchor.rotation.set(rx, ry, rz);

        // Ember cherry stays warmly lit at rest, flares bright magma-orange while holding RMB
        const emberPulse = 0.85 + 0.15 * Math.sin(clock * (wantSmoke ? 10.5 : 3.8));
        const heat = 0.7 + l * 2.1 * emberPulse;
        mlgJoint.emberMat.emissiveIntensity = 1.15 + heat * 1.85;
        if (mlgJoint.emberLight) {
          mlgJoint.emberLight.intensity = 0.07 + heat * 0.22;
        }
        mlgJoint.cherryGlowMat.opacity = Math.min(0.92, 0.34 + heat * 0.24);
        mlgJoint.cherryGlow.scale.setScalar(0.068 + l * 0.042 * emberPulse);

        // Connected rising 3D smoke curl always flowing off the lit MLG tip
        tipSmokeTimer -= dt;
        if (tipSmokeTimer <= 0) {
          tipSmokeTimer = wantSmoke && holdPuffsRemaining > 0 ? 0.11 : 0.16;
          localTipVec.copy(mlgJoint.tipOffset);
          localTipVec.applyEuler(anchor.rotation).add(anchor.position);
          spawnPosScratch.copy(localTipVec).multiplyScalar(1.9);
          spawnPosScratch.applyQuaternion(worldCamera.quaternion).add(worldCamera.position);

          spawnVelScratch.set(
            (Math.random() - 0.5) * 0.08,
            0.32 + Math.random() * 0.14,
            (Math.random() - 0.5) * 0.08,
          );
          smokeSystem.spawn(spawnPosScratch, spawnVelScratch, {
            life: 2.2 + Math.random() * 0.65,
            startScale: 0.09,
            maxScale: 0.5 + Math.random() * 0.16,
            opacity: wantSmoke ? 0.28 : 0.2,
            isExhale: false,
            source: 'player',
          });
        }
      }

      return {
        puffLevel,
        exhaled,
        smokingAlpha: showAlpha,
        inhaleCharge,
      };
    },
    hasVisibleContent: () => anchor.visible,
    reset: () => {
      showAlpha = 0;
      lowerAlpha = 0;
      inhaleCharge = 0;
      puffLevel = 0;
      tipSmokeTimer = 0;
      exhaleSmokeTimer = 0;
      holdPuffsRemaining = MAX_PUFFS_PER_HOLD;
      prevSmoking = false;
      anchor.visible = false;
      if (mlgJoint.emberLight) {
        mlgJoint.emberLight.intensity = 0;
      }
    },
    dispose: () => {
      anchor.removeFromParent();
      mlgJoint.dispose();
    },
  };
}
