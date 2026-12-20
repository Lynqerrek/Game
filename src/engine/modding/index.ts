export {
  applyControllerConstants,
  CONTROLLER_CONSTANTS,
  DEFAULT_CONTROLLER_CONSTANTS,
  resetControllerConstants,
} from '../controller/constants';
export type { ControllerConstants } from '../controller/constants';

export {
  DEFAULT_SCENE_LAYOUT,
  getRegisteredScenePropTypes,
  registerSceneProp,
  spawnSceneProp,
  unregisterSceneProp,
} from '../scene/propRegistry';
export type {
  ScenePropBuildEnv,
  ScenePropBuilder,
  ScenePropDescriptor,
} from '../scene/propRegistry';

export {
  cloneDefaultWorldConfig,
  DEFAULT_AI_CONFIG,
  DEFAULT_HUD_PROMPTS,
  DEFAULT_KEYBINDINGS,
  DEFAULT_LIGHTING_CONFIG,
  DEFAULT_PLAYER_SPAWN,
  DEFAULT_RENDERER_CONFIG,
  DEFAULT_WORLD_CONFIG,
  hasAnyKey,
  mergeModConfig,
} from './config';
export type {
  AiModConfig,
  DirectionalLightConfig,
  HudPromptConfig,
  KeybindingsConfig,
  LightingConfig,
  ModConfigOverrides,
  PlayerSpawnConfig,
  RendererModConfig,
  ResolvedWorldConfig,
} from './config';

export { createModEventBus } from './events';
export type {
  EngineEventMap,
  ModAiStateEvent,
  ModEventBus,
  ModEventHandler,
  ModNoiseEvent,
} from './events';

export {
  createAiTunerMod,
  createConstantsMod,
  defineMod,
  defineProp,
  registerSimpleBoxProp,
} from './helpers';
export type { SimpleBoxPropDescriptor } from './helpers';

export {
  AI_PRESETS,
  AI_TRAIT_META,
  applyTraitsToAIOptions,
  getActiveTraitFlags,
  hasAnyTrait,
} from '../ai/traits';
export type {
  EnemyAIPreset,
  EnemyAIPresetId,
  EnemyTraitFlagKey,
  EnemyTraitMeta,
  EnemyTraits,
} from '../ai/traits';
export type { EnemyAIController } from '../ai/types';

export {
  buildEnemyMeshForBlueprint,
  createEnemyAIFromBlueprint,
  createEnemyAIMod,
  defineEnemyAI,
  mergeEnemyBlueprintOptions,
  resolveEnemyBlueprintOptions,
} from './aiFactory';
export type { CustomEnemyBlueprint } from './aiFactory';

export {
  buildModFromPack,
  BUILTIN_MOD_PACKS,
  CUSTOM_MODS_STORAGE_KEY,
  ENABLED_MODS_STORAGE_KEY,
  loadEnabledModIds,
  loadSavedCustomMods,
  saveCustomMods,
  saveEnabledModIds,
  validateModPack,
} from './presets';
export type { ModPackDescriptor, ModPackValidationResult } from './presets';

export {
  clearRegisteredMods,
  composeMods,
  getRegisteredMods,
  registerMod,
  unregisterMod,
} from './registry';
export type {
  ComposedMods,
  ControllerModHooks,
  EngineModHooks,
  GameMod,
  ModRuntimeContext,
  ModSceneContext,
} from './registry';
