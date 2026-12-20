import type * as THREE from 'three';
import { SimpleEnemyAI } from '../ai/SimpleEnemyAI';
import {
  AI_PRESETS,
  applyTraitsToAIOptions,
  type EnemyAIPresetId,
  type EnemyTraits,
} from '../ai/traits';
import type { EnemyWaypoint, SimpleEnemyAIOptions } from '../ai/types';
import { buildEnemyMesh, type EnemyMeshHandle } from '../scene/enemyMesh';
import type { ColliderBox, SceneDoor } from '../types';
import type { GameMod } from './registry';

export interface CustomEnemyBlueprint {
  id: string;
  name?: string;
  description?: string;
  /** Optional starting preset whose traits & options are merged underneath yours. */
  preset?: EnemyAIPresetId;
  /** Mix and match any traits (blind, deaf, freezeWhenWatched, bloodhound, enraged, etc.). */
  traits?: EnemyTraits;
  /** Optional raw SimpleEnemyAIOptions overrides. */
  options?: Partial<Omit<SimpleEnemyAIOptions, 'mesh' | 'doors' | 'traits'>>;
  /** Optional custom patrol route (single point works great for ambushers). */
  waypoints?: readonly EnemyWaypoint[];
  /** Optional initial spawn position override. */
  spawn?: { x: number; z: number; yaw?: number };
  /** Show or hide the floor FOV cone (always hidden when traits.blind or traits.hideFov is set). */
  showFovCone?: boolean;
  /** If true, replaces the default enemy AI; otherwise spawns as an additional AI alongside it. */
  replaceDefault?: boolean;
}

/** Identity helper giving mod authors full autocomplete when authoring custom enemy AIs. */
export function defineEnemyAI(spec: CustomEnemyBlueprint): CustomEnemyBlueprint {
  return spec;
}

/**
 * Merges a blueprint's preset, trait flags, and option overrides WITHOUT applying
 * trait multipliers yet (used when passing options to SimpleEnemyAI, which applies
 * traits once internally).
 */
export function mergeEnemyBlueprintOptions(
  spec: CustomEnemyBlueprint,
  base: SimpleEnemyAIOptions = {},
): { options: SimpleEnemyAIOptions; traits: EnemyTraits; showFovCone: boolean } {
  const preset = spec.preset ? AI_PRESETS[spec.preset] : undefined;
  const mergedTraits: EnemyTraits = {
    ...(base.traits ?? {}),
    ...(preset?.traits ?? {}),
    ...(spec.traits ?? {}),
  };
  const options: SimpleEnemyAIOptions = {
    ...base,
    ...(preset?.options ?? {}),
    ...(spec.options ?? {}),
    id: spec.id,
    label: spec.name ?? preset?.name ?? spec.id,
    traits: mergedTraits,
    ...(spec.waypoints && spec.waypoints.length > 0
      ? { waypoints: spec.waypoints }
      : {}),
  };
  const showFovCone =
    !mergedTraits.blind &&
    !mergedTraits.hideFov &&
    (spec.showFovCone ?? true);
  return { options, traits: mergedTraits, showFovCone };
}

/** Resolves a blueprint's preset + traits + overrides into final SimpleEnemyAIOptions. */
export function resolveEnemyBlueprintOptions(
  spec: CustomEnemyBlueprint,
  base: SimpleEnemyAIOptions = {},
): { options: SimpleEnemyAIOptions; traits: EnemyTraits; showFovCone: boolean } {
  const merged = mergeEnemyBlueprintOptions(spec, base);
  const options = applyTraitsToAIOptions(merged.options, merged.traits);
  return { options, traits: merged.traits, showFovCone: merged.showFovCone };
}

/** Builds a matching Three.js enemy mesh configured with the blueprint's trait visuals. */
export function buildEnemyMeshForBlueprint(
  scene: THREE.Scene,
  spec: CustomEnemyBlueprint,
  baseSightRange?: number,
  baseHalfAngle?: number,
): EnemyMeshHandle {
  const { options, traits, showFovCone } = resolveEnemyBlueprintOptions(spec, {
    sightRangeStand: baseSightRange,
    fovHalfAngleRad: baseHalfAngle,
  });
  const mesh = buildEnemyMesh(scene, {
    fovHalfAngleRad: options.fovHalfAngleRad ?? baseHalfAngle ?? 1.08,
    sightRange: Math.max(0.5, options.sightRangeStand ?? baseSightRange ?? 12.2),
    bodyColor: traits.bodyColor,
    searchBodyColor: traits.searchBodyColor,
    chaseBodyColor: traits.chaseBodyColor,
    eyeColor: traits.eyeColor,
    fovColor: traits.fovColor,
    scale: traits.scale,
    opacity: traits.opacity,
  });
  mesh.setFovVisible(showFovCone);
  return mesh;
}

/** Instantiates a live SimpleEnemyAI from a blueprint. */
export function createEnemyAIFromBlueprint(
  colliders: ColliderBox[],
  doors: SceneDoor[],
  mesh: EnemyMeshHandle,
  spec: CustomEnemyBlueprint,
  base: SimpleEnemyAIOptions = {},
): SimpleEnemyAI {
  const { options, showFovCone } = mergeEnemyBlueprintOptions(spec, base);
  const ai = new SimpleEnemyAI(colliders, {
    ...options,
    doors,
    mesh,
  });
  if (spec.spawn) {
    ai.setSpawnPosition(spec.spawn.x, spec.spawn.z, spec.spawn.yaw);
  }
  mesh.setFovVisible(showFovCone);
  return ai;
}

/**
 * Turn any CustomEnemyBlueprint into a drop-in GameMod.
 * Set `replaceDefault: true` to replace the main stalker, or leave false to add an extra AI!
 */
export function createEnemyAIMod(
  spec: CustomEnemyBlueprint,
  priority = 0,
): GameMod {
  if (spec.replaceDefault) {
    return {
      id: `ai:${spec.id}`,
      name: spec.name ?? spec.id,
      description: spec.description,
      priority,
      createEnemyMesh: (scene, config) =>
        buildEnemyMeshForBlueprint(
          scene,
          spec,
          config.ai.sightRangeStand,
          config.ai.fovHalfAngleRad,
        ),
      createEnemyAI: (colliders, defaults, ctx) =>
        createEnemyAIFromBlueprint(colliders, ctx.doors, ctx.mesh, spec, defaults),
    };
  }
  return {
    id: `ai:${spec.id}`,
    name: spec.name ?? spec.id,
    description: spec.description,
    priority,
    extraAIs: [spec],
  };
}
