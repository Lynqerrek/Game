export {
  applyControllerConstants,
  CONTROLLER_CONSTANTS,
  DEFAULT_CONTROLLER_CONSTANTS,
  resetControllerConstants,
} from '../controller/constants';
export type { ControllerConstants } from '../controller/constants';
export {
  applyLookModifiersPatch,
  applyMovementModifiersPatch,
  createDefaultLookModifiers,
  createDefaultMovementModifiers,
} from '../controller/modOverrides';
export type {
  CameraMode,
  CameraModPatch,
  CameraModSnapshot,
  LookModifiers,
  MovementModifiers,
} from '../controller/modOverrides';
export {
  buildUniformsRecord,
  createShaderPipeline,
  DEFAULT_OBJECT_VERTEX_SHADER,
  DEFAULT_POST_VERTEX_SHADER,
  normalizeUniformValue,
  SHADER_PRESETS,
} from '../renderer/shaderPipeline';
export type {
  MaterialPatchSpec,
  ShaderMaterialSpec,
  ShaderPassHandle,
  ShaderPassInfo,
  ShaderPassSpec,
  ShaderPipeline,
  ShaderPresetDefinition,
  ShaderUniformInput,
} from '../renderer/shaderPipeline';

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
  BUILTIN_MAPS,
  clearCustomMaps,
  getMap,
  listMaps,
  registerMap,
  unregisterMap,
} from '../scene/maps';
export type { MapBlock, MapDefinition, MapLight } from '../scene/maps';

export {
  cloneDefaultWorldConfig,
  DEFAULT_AI_CONFIG,
  DEFAULT_CHEATS_CONFIG,
  DEFAULT_FLASHLIGHT_CONFIG,
  DEFAULT_HUD_PROMPTS,
  DEFAULT_KEYBINDINGS,
  DEFAULT_LIGHTING_CONFIG,
  DEFAULT_MAIN_MENU_CONFIG,
  DEFAULT_PLAYER_SPAWN,
  DEFAULT_POST_FX_CONFIG,
  DEFAULT_RENDERER_CONFIG,
  DEFAULT_WORLD_CONFIG,
  hasAnyKey,
  mergeModConfig,
} from './config';
export type {
  AiModConfig,
  CheatsConfig,
  CustomOverlayAction,
  CustomOverlayAnchor,
  CustomOverlayBind,
  CustomOverlayElement,
  CustomOverlayType,
  CustomOverlayVisibleWhen,
  DirectionalLightConfig,
  FlashlightConfig,
  FogMode,
  HudPromptConfig,
  KeybindingsConfig,
  LightingConfig,
  MainMenuButton,
  MainMenuConfig,
  ModConfigOverrides,
  PlayerSpawnConfig,
  PostFxConfig,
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
  POST_FX_PRESETS,
  saveCustomMods,
  saveEnabledModIds,
  validateModPack,
  VISUAL_PRESETS,
} from './presets';
export type {
  ModPackDescriptor,
  ModPackValidationResult,
  PostFxPreset,
  VisualPreset,
} from './presets';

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

export {
  BLANK_SCRIPT_TEMPLATE,
  createModScriptHost,
  loadUserScripts,
  MOD_API_REFERENCE,
  MOD_SCRIPT_TEMPLATES,
  saveUserScripts,
  USER_SCRIPTS_STORAGE_KEY,
} from './sdk';
export type {
  ModApiDocGroup,
  ModEngineBridge,
  ModLogEntry,
  ModScriptApi,
  ModScriptHost,
  ModScriptTemplate,
  RuntimeAiInfo,
  RuntimeBoxSpec,
  SpawnAiSpec,
  UserModScript,
} from './sdk';

export type {
  ModUiApi,
  UiBarHandle,
  UiBarOptions,
  UiButtonHandle,
  UiButtonVariant,
  UiContainer,
  UiInputHandle,
  UiInputOptions,
  UiModalButton,
  UiModalHandle,
  UiModalOptions,
  UiPanelAnchor,
  UiPanelHandle,
  UiPanelOptions,
  UiPanelTheme,
  UiSelectHandle,
  UiSelectOption,
  UiSliderHandle,
  UiSliderOptions,
  UiStatHandle,
  UiTextHandle,
  UiThemeOverrides,
  UiToggleHandle,
} from './uiBuilder';

