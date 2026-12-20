# Complete Modding Reference

This document is the exhaustive, source-verified reference for everything you can build, customize, override, or hook in this game—from live JavaScript mods and unlimited custom UIs to JSON mod packs and TypeScript engine extensions.

> **Important:** The game ships **no premade cheat toggles**. Instead, it exposes low-level engine capabilities, events, physics constants, AI traits, and raw Three.js / DOM access so you can build whatever mods, tools, mechanics, HUDs, or experiments you want.

---

## Table of Contents

1. [Unified Mod Runner & Storage](#1-unified-mod-runner--storage)
2. [Live JavaScript Modding SDK (`api` & `THREE`)](#2-live-javascript-modding-sdk-api--three)
   - [`api.player` (Movement, Jump, Gravity, Sprint, Physics)](#apiplayer)
   - [`api.camera` (Perspectives, Optics, Shake, Look Controls)](#apicamera)
   - [`api.shaders` (Post-Processing, 16 Presets, Custom GLSL & Material Patching)](#apishaders)
   - [`api.ai` (including live `spawn` / `remove`)](#apiai)
   - [`api.menu` (Moddable Main Menu)](#apimenu)
   - [`api.maps` (Data-Driven Map System)](#apimaps)
   - [`api.ui` (High-Level UI Builder)](#apiui)
3. [Browser Console / Global Access](#3-browser-console--global-access)
4. [Event Bus (`EngineEventMap`)](#4-event-bus-engineeventmap)
5. [Custom UI & Overlays](#5-custom-ui--overlays)
6. [JSON Mod Pack Schema & Validation Rules](#6-json-mod-pack-schema--validation-rules)
   - [Main Menu Config (`MainMenuConfig`)](#mainmenuconfig)
   - [Map System (`MapDefinition`, `BUILTIN_MAPS`)](#mapdefinition--builtin_maps)
7. [Complete Default Config Tables](#7-complete-default-config-tables)
   - [All 79 `DEFAULT_CONTROLLER_CONSTANTS`](#all-79-default_controller_constants)
   - [All `DEFAULT_AI_CONFIG` & `DEFAULT_WAYPOINTS`](#all-default_ai_config--default_waypoints)
   - [All `DEFAULT_LIGHTING_CONFIG` & `VISUAL_PRESETS`](#all-default_lighting_config--visual_presets)
   - [All `DEFAULT_POST_FX_CONFIG` & `POST_FX_PRESETS`](#all-default_post_fx_config--post_fx_presets)
   - [All `DEFAULT_FLASHLIGHT_CONFIG`](#all-default_flashlight_config)
   - [All `DEFAULT_CHEATS_CONFIG` (Capability Flags)](#all-default_cheats_config-capability-flags)
   - [All `DEFAULT_KEYBINDINGS`](#all-default_keybindings)
   - [All `DEFAULT_HUD_PROMPTS`](#all-default_hud_prompts)
   - [All `DEFAULT_PLAYER_SPAWN`](#all-default_player_spawn)
   - [All `DEFAULT_RENDERER_CONFIG`](#all-default_renderer_config)
8. [Built-in Mod Packs (`BUILTIN_MOD_PACKS`)](#8-built-in-mod-packs-builtin_mod_packs)
9. [AI Traits & Presets (All 68 Flags + 15 Numeric/Color + 24 Presets)](#9-ai-traits--presets)
10. [TypeScript Engine SDK (`src/engine/modding`)](#10-typescript-engine-sdk-srcenginemodding)
11. [Raw `api.ctx` & Engine TypeScript Interfaces](#11-raw-apictx--engine-typescript-interfaces)
12. [Minimal Copy-Paste Boilerplates](#12-minimal-copy-paste-boilerplates)
13. [Trait Behavior Notes & Current Limitations](#13-trait-behavior-notes--current-limitations)

---

## 1. Unified Mod Runner & Storage

Press **`M`** in-game to open the **Mod Runner**. It has **four tabs**:

- **Runner**
  - Single editor (`560px` wide, resizable textarea with line/character counter) that **auto-detects format**: valid JSON starting with `{` or `[` is treated as a **JSON Mod Pack**; everything else runs as a **JavaScript mod** with `(api, THREE)` injected.
  - **Starter Templates strip:** One-click templates for **UI Panel**, **Main Menu**, **Custom Map**, **Spawn AI**, and **HUD Overlay**.
  - **Keyboard shortcuts:** `Tab` inserts two spaces; `Ctrl+Enter` (`Cmd+Enter`) saves and runs/applies immediately.
  - **User Mods list:** Combines all saved JS mods and custom JSON packs with enable/disable, run/stop, edit, and delete controls.
  - **Built-in Packs:** Includes all built-in `BUILTIN_MOD_PACKS`. Click `⧉` to copy any pack's JSON directly into the editor to remix it.
  - **Search/Filter**, **Import** (`.js` / `.json` files), **Export All**, **Disable All**, and **Reload Engine**.
- **Maps & Menu**
  - Live **Map Switcher** displaying all built-in and mod-registered maps (`default-arena`, `asylum-hallway`, plus any registered via `api.maps.register(...)`).
  - Live **Main Menu** preview toggle and quick editors for `title`, `subtitle`, `playLabel`, `showMapSelect`, and `showModsButton`, plus a shortcut to load the Main Menu starter script.
- **API Docs**
  - Searchable in-game reference generated from `MOD_API_REFERENCE` with one-click **Copy** buttons for every signature.
- **Console**
  - Displays `api.log(...)`, `api.warn(...)`, key-handler errors, tick errors, cleanup warnings, and runtime exceptions (ring buffer capped at **150 entries**).
  - Includes **level filters** (`all` / `error` / `warn` / `log`), an error count badge on the tab, and a Clear button.

### Automatic Lifecycle & Cleanup

When a JavaScript mod is stopped, edited, disabled, or reloaded:
- Every function passed to `api.onCleanup(fn)` runs in **reverse (LIFO) order**.
- If your script returns a function (`return () => { ... }`), that cleanup runs first.
- All listeners registered via `api.keys.onKey(...)`, `api.events.on(...)`, `api.events.once(...)`, `api.menu.onPlay(...)`, `api.menu.onButton(...)`, and `api.loop.onTick(...)` are unsubscribed.
- All boxes spawned via `api.world.spawnBox(...)` are removed from the scene, their geometries/materials disposed, and their colliders removed.
- All AIs spawned via `api.ai.spawn(...)` are despawned and their meshes disposed.
- All DOM roots mounted via `api.hud.mount(...)` / `api.ui.panel(...)` / `api.ui.modal(...)` and `<style>` tags added via `api.hud.addStyle(...)` / `api.ui.theme(...)` are removed.
- All overlays added via `api.hud.addOverlay(...)` / `api.hud.setOverlays(...)` owned by that script are removed.

### `localStorage` Keys

| Key | Contents |
|---|---|
| `stealth-game:user-scripts:v1` | Array of `UserModScript` objects (`{ id, name, description, enabled, code, updatedAt }`) |
| `stealth-game:custom-mods:v1` | Array of validated `ModPackDescriptor` JSON packs |
| `stealth-game:enabled-mods:v1` | Array of enabled pack IDs (`string[]`, applies to built-in + custom JSON packs) |

---

## 2. Live JavaScript Modding SDK (`api` & `THREE`)

Every JavaScript mod runs as:

```js
new Function('api', 'THREE', script.code)(api, THREE)
```

So `api` (type `ModScriptApi`) and `THREE` (Three.js module namespace) are always in scope at the top level.

### Top-Level Properties

| Property | Type | Description |
|---|---|---|
| `api.scriptId` | `string` | Unique ID of the running script (`'__console__'` on `window.__GAME_MOD_API__`). |
| `api.ctx` | `ModRuntimeContext` | Raw live engine context (`scene`, `camera`, `viewModelCamera`, `state`, `systems`, `refs`, `config`, `renderer`, `enemyAI`, `enemyMesh`, `extraAIs`, `extraEnemyMeshes`, `allAIs`, `events`, `services`, `emitNoise`, `getAiSnapshot`, `getAllAiSnapshots`). |
| `api.log(...args)` | `(...args: unknown[]) => void` | Logs message to Mod Runner Console (`level: 'log'`). |
| `api.warn(...args)` | `(...args: unknown[]) => void` | Logs warning to Mod Runner Console (`level: 'warn'`). |
| `api.onCleanup(fn)` | `(fn: () => void) => void` | Registers a teardown callback run when the script stops or reloads. |

### `api.player`

| Method | Signature | Description |
|---|---|---|
| `getPose` | `() => { posX: number; feetY: number; posZ: number; lookYaw: number; lookPitch: number; isCrouched: boolean }` | Live player coordinates, look angles (radians), and crouch state. |
| `getVelocity` | `() => { vx: number; vy: number; vz: number }` | Live player velocity (m/s). |
| `isGrounded` | `() => boolean` | Returns whether the player is currently standing on a surface. |
| `teleport` | `(x: number, y: number, z: number, yaw?: number) => void` | Immediately moves player to `(x, y, z)` and optional `yaw` (radians). |
| `setVelocity` | `(vx?: number, vy?: number, vz?: number) => void` | Directly sets velocity axes (m/s). Positive `vy` lifts the player off the ground. |
| `addVelocity` / `impulse` | `(dvx: number, dvy: number, dvz: number) => void` | Adds a velocity impulse (dash, knockback, launch pad). |
| `jump` | `(strength?: number) => boolean` | Triggers a jump (or configured air jump). Returns `true` if jumped. |
| `setJump` | `(enabled: boolean, strength?: number, airJump?: boolean, maxAirJumps?: number) => void` | Enables Space jumping, optional mid-air jumps, and jump power. Auto-resets on stop. |
| `setSprint` | `(enabled: boolean, multiplier?: number, keyCode?: string) => void` | Enables hold-to-sprint (default `ShiftLeft`, `1.65x`). Auto-resets on stop. |
| `setGravityScale` / `setGravity` | `(scale: number)` / `(gravity: number)` | Scales gravity (`0` = zero-g, `0.3` = moon, `< 0` = reverse) or sets raw `CONTROLLER_CONSTANTS.GRAVITY`. |
| `setFrozen` | `(enabled: boolean) => void` | Freezes player translation while keeping camera and world ticking. |
| `setCrouch` | `(crouched: boolean \| null) => void` | Forces crouched (`true`), standing (`false`), or normal toggle (`null`). |
| `setYaw` / `setPitch` | `(rad: number) => void` | Sets player look yaw or clamped pitch (radians). |
| `clearStun` | `() => void` | Immediately clears landing stun and limp. |
| `setMovementConfig` | `(patch: Partial<MovementModifiers>) => void` | Full movement tuning: `speedScale`, `crouchSpeedScale`, `accelScale`, `frictionScale` (`< 1` = icy momentum), `airControlScale`, `airDragScale`, `autoBunnyHop`, `jumpKey`, `sprintKey`, `allowCrouch`, `bobScale`, `fovDynamicScale`, `invertMoveX`, `invertMoveZ`. |
| `getMovementConfig` | `() => Readonly<MovementModifiers>` | Reads current movement modifier state. |
| `resetMovement` | `() => void` | Restores all movement modifiers and defaults. |
| `setSpeedMultiplier` | `(multiplier: number) => void` | Sets `flags.speedHack` (0.1–10). |
| `setNoclip` | `(enabled: boolean) => void` | Sets `flags.noclip`. |
| `setNoFallStun` | `(enabled: boolean) => void` | Sets `flags.noFallStun`. |
| `setGodMode` | `(enabled: boolean) => void` | Sets `flags.godMode`. |
| `setInvisible` | `(enabled: boolean) => void` | Sets `flags.invisible`. |
| `setSilent` | `(enabled: boolean) => void` | Sets `flags.silent`. |
| `setFov` | `(fov: number) => void` | Live-updates camera FOV (degrees). |
| `setFlags` | `(patch: Partial<CheatsConfig>) => void` | Patches any combination of capability flags. |
| `getFlags` | `() => Readonly<CheatsConfig>` | Reads current capability flags. |

### `api.camera`

All camera changes automatically reset to vanilla first-person defaults when the mod script stops (or when `api.camera.reset()` is called).

| Method | Signature | Description |
|---|---|---|
| `getState` | `() => CameraModSnapshot` | Reads active mode, world position, yaw/pitch/roll, FOV, near/far, zoom, aspect, offset, and look flags. |
| `setMode` | `(mode: 'first-person' \| 'third-person' \| 'freecam' \| 'fixed') => void` | Switches perspective. `freecam` freezes player movement and flies with WASD + Space/E (up) + Shift/Q/C (down). |
| `setFov` / `setViewModelFov` | `(deg: number \| null) => void` | Overrides world camera FOV (10–150°) or held-item viewmodel FOV. Pass `null` to restore vanilla. |
| `setNear` / `setFar` | `(dist: number \| null) => void` | Overrides near/far clipping planes. |
| `setZoom` / `setAspect` | `(val: number \| null) => void` | Optical zoom multiplier (0.1–10) or aspect ratio override (cinematic/anamorphic). |
| `setOffset` | `(x: number, y: number, z: number) => void` | Yaw-relative local camera offset (great for over-the-shoulder third-person). |
| `setRoll` | `(rad: number) => void` | Camera roll / Dutch angle tilt (radians). |
| `setRotation` / `addRotation` | `(yaw?, pitch?, roll?) => void` | Sets or increments look yaw/pitch and roll. |
| `setPosition` | `(x: number, y: number, z: number) => void` | Places the camera at world coordinates (switches `'first-person'` to `'fixed'`). |
| `lookAt` | `(x: number, y: number, z: number) => void` | Aims the active camera at world point `(x, y, z)`. |
| `setThirdPersonDistance` | `(distance: number, collision?: boolean) => void` | Sets third-person pullback distance (0.3–25 m) and optional wall collision pullback (default `true`). |
| `setFreecamSpeed` | `(speed: number) => void` | Sets freecam flight speed (m/s). |
| `setShake` | `(intensity: number, durationSec?: number, freq?: number) => void` | Triggers decaying trauma camera shake (position + rotation). |
| `setHideViewModel` | `(hide: boolean \| null) => void` | Forces held item hidden/visible (`null` = auto-hide outside first-person). |
| `setBobScale` | `(scale: number) => void` | Scales head-bob, idle breathing, strafe roll, and landing dip (`0` = steadycam). |
| `setFovDynamicScale` | `(scale: number) => void` | Scales walk/crouch/fall FOV shifts (`0` = locked FOV). |
| `setSensitivity` | `(scale: number) => void` | Multiplies mouse look sensitivity (0–10). |
| `setInvertX` / `setInvertY` | `(invert: boolean) => void` | Inverts horizontal or vertical mouse look. |
| `lockLook` | `(locked: boolean) => void` | Locks mouse look input. |
| `setMaxPitch` | `(rad: number \| null) => void` | Overrides vertical pitch clamp (radians). |
| `configure` | `(patch: CameraModPatch) => void` | Patches multiple camera settings in one call. |
| `reset` | `() => void` | Restores vanilla camera mode, optics, offsets, roll, shake, bob, and look settings. |

```js
// Example: Over-the-shoulder third-person + jump + sprint + shake on key
api.camera.setMode('third-person');
api.camera.setThirdPersonDistance(3.6, true);
api.camera.setOffset(0.45, 0.35, 0);
api.player.setJump(true, 7.2, true, 1); // Space jump + 1 air jump
api.player.setSprint(true, 1.8);        // ShiftLeft sprint
api.keys.onKey('KeyG', () => api.camera.setShake(0.9, 0.4, 28));
```

#### `MovementModifiers` Default & Clamp Reference

| Field | Default | Clamp / Values | Effect |
|---|---|---|---|
| `frozen` | `false` | `boolean` | Freezes player horizontal/vertical motion and zeros velocity. |
| `gravityScale` | `1` | `-5` – `10` | Multiplies `CONTROLLER_CONSTANTS.GRAVITY` (`0` = zero-g, `< 0` = reverse). |
| `jumpEnabled` | `false` | `boolean` | Enables jumping on `jumpKey` (default `'Space'`). |
| `jumpStrength` | `6.8` | `0` – `40` | Upward velocity (m/s) applied on jump. |
| `airJumpEnabled` | `false` | `boolean` | Allows jumping while airborne. |
| `maxAirJumps` | `1` | `0` – `20` (int) | Max consecutive air jumps before landing. |
| `autoBunnyHop` | `false` | `boolean` | Holding `jumpKey` automatically jumps on landing. |
| `jumpKey` | `'Space'` | `KeyboardEvent.code` | Key bound to jump (`'Space'` yields to active prop/door/vault/hide interacts first). |
| `sprintEnabled` | `false` | `boolean` | Enables hold-to-sprint when not crouched. |
| `sprintMultiplier` | `1.65` | `0.25` – `8` | Speed multiplier while holding `sprintKey`. |
| `sprintKey` | `'ShiftLeft'` | `KeyboardEvent.code` | Key bound to sprint. |
| `speedScale` | `1` | `0.05` – `15` | Extra multiplier stacked with `flags.speedHack`. |
| `crouchSpeedScale` | `1` | `0.05` – `10` | Speed multiplier while crouched. |
| `accelScale` | `1` | `0.02` – `20` | Ground acceleration multiplier (low = slippery start). |
| `frictionScale` | `1` | `0` – `10` | Values `< 1` decelerate smoothly instead of instant stop (icy momentum). |
| `airControlScale` | `1` | `0` – `20` | Mid-air steering acceleration multiplier. |
| `airDragScale` | `1` | `0` – `20` | Mid-air velocity damping multiplier. |
| `forceCrouch` | `null` | `boolean \| null` | Force crouch (`true`), force stand (`false`), or normal (`null`). |
| `allowCrouch` | `true` | `boolean` | Enables/disables manual crouch toggling. |
| `bobScale` | `1` | `0` – `5` | Scales head-bob, idle breath, strafe/air roll, and limp sway. |
| `fovDynamicScale` | `1` | `0` – `5` | Scales walk/crouch/fall/limp FOV shifts (`0` = locked FOV). |
| `invertMoveX` | `false` | `boolean` | Inverts left/right strafing input. |
| `invertMoveZ` | `false` | `boolean` | Inverts forward/backward input. |

#### `LookModifiers` & `CameraModPatch` Default & Clamp Reference

| Field | Default | Clamp / Values | Effect |
|---|---|---|---|
| `mode` | `'first-person'` | `'first-person' \| 'third-person' \| 'freecam' \| 'fixed'` | Active camera perspective mode. |
| `fov` | `null` (vanilla `65`) | `10` – `150` \| `null` | World camera vertical FOV (degrees). |
| `viewModelFov` | `null` (vanilla `60`) | `10` – `150` \| `null` | Held-item viewmodel camera FOV (degrees). |
| `near` | `null` (config default) | `0.01` – `20` \| `null` | Camera near clipping plane. |
| `far` | `null` (config default) | `1` – `2000` \| `null` | Camera far clipping plane. |
| `zoom` | `null` (`1`) | `0.1` – `10` \| `null` | Optical zoom factor. |
| `aspect` | `null` (viewport) | `0.2` – `5` \| `null` | Aspect ratio override. |
| `offsetX` / `offsetY` / `offsetZ` | `0` | `-20` – `20` | Yaw-relative local camera offset (meters). |
| `roll` | `0` | `-π` – `π` | Dutch-angle roll tilt (radians). |
| `thirdPersonDistance` | `3.6` | `0.3` – `25` | Pullback distance in `'third-person'` mode. |
| `thirdPersonCollision` | `true` | `boolean` | Pulls camera forward to avoid clipping behind walls. |
| `freecamSpeed` | `6.5` | `0.2` – `50` | Flight speed (m/s) in `'freecam'` mode. |
| `hideViewModel` | `null` (auto) | `boolean \| null` | `null` hides held item outside `'first-person'`. |
| `sensitivityScale` | `1` | `0` – `10` | Mouse look sensitivity multiplier. |
| `invertX` / `invertY` | `false` | `boolean` | Inverts horizontal or vertical mouse look. |
| `lockLook` | `false` | `boolean` | Blocks mouse look deltas. |
| `maxPitchRad` | `null` (vanilla `76°`) | `0.05` – `0.495π` \| `null` | Vertical pitch clamp in radians. |
| `turnRollScale` | `1` | `0` – `8` | Multiplier for subtle turn roll banking. |

### `api.shaders`

Full-screen multi-pass ping-pong GLSL post-processing, 16 built-in presets, custom `THREE.ShaderMaterial` creation (with auto-updated `uTime`, `uDelta`, and `uResolution`), mesh material overrides, and non-destructive `onBeforeCompile` patching. When no post-process passes are active, **zero** render targets are allocated and vanilla rendering runs untouched. All passes, created materials, swaps, and patches are **automatically removed and restored** when the mod script stops.

Post-process passes automatically receive these built-in GLSL uniforms:
- `uniform sampler2D tDiffuse;` — previous frame/pass color texture (includes scene, lighting, pickup glow, and held viewmodel)
- `uniform vec2 uResolution;` — drawing buffer width & height in pixels
- `uniform float uTime;` — elapsed seconds since engine start
- `uniform float uDelta;` — current frame delta seconds
- `uniform float uStrength;` — convenience blend/effect strength (default `1.0`)

Default post-process vertex shader passes `varying vec2 vUv;`. Default object vertex shader (`DEFAULT_OBJECT_VERTEX_SHADER`) passes `vUv`, `vNormalWorld`, and `vPosWorld`.

Supported uniform value types (`ShaderUniformInput`): `number`, `boolean` (`0`/`1`), `[x, y]`, `[x, y, z]`, `[x, y, z, w]`, `THREE.Color`, `THREE.Vector2/3/4`, `THREE.Matrix3/4`, `THREE.Texture`. Non-finite numbers safely fall back to `0`.

| Method | Signature | Description |
|---|---|---|
| `listPresets` | `() => Readonly<Record<string, ShaderPresetDefinition>>` | Returns all 16 built-in post-process shader presets. |
| `addPreset` | `(presetId: string, opts?: { id?, strength?, order?, enabled?, uniforms? }) => ShaderPassHandle` | Activates a built-in preset with optional strength/order/uniform overrides. |
| `addPass` | `(spec: ShaderPassSpec) => ShaderPassHandle` | Compiles and chains a custom full-screen GLSL pass sorted by `order` (lower runs first). Returns `{ id, setEnabled, setUniform, setUniforms, setStrength, setOrder, remove }`. |
| `removePass` | `(id: string) => boolean` | Removes and disposes a post-process pass by ID. |
| `clearPasses` | `() => void` | Removes all post-process passes owned by this script. |
| `setPassEnabled` | `(id: string, enabled: boolean) => boolean` | Toggles an active pass on/off without recompiling. |
| `setPassUniform` | `(id: string, name: string, value: ShaderUniformInput) => boolean` | Updates a single uniform value live. |
| `setPassUniforms` | `(id: string, uniforms: Record<string, ShaderUniformInput>) => boolean` | Updates multiple uniform values live. |
| `getPasses` | `() => ShaderPassInfo[]` | Lists all active passes (`id`, `name`, `enabled`, `order`, `strength`, `uniformNames`). |
| `createMaterial` | `(spec: ShaderMaterialSpec) => THREE.ShaderMaterial` | Creates a `THREE.ShaderMaterial` with auto-updated `uTime`, `uDelta`, and `uResolution`, auto-disposed on stop. |
| `applyToMesh` | `(mesh: THREE.Mesh, matOrSpec: THREE.Material \| ShaderMaterialSpec) => () => void` | Replaces a mesh's material and returns an undo function (also auto-restored on stop). |
| `applyToAllMeshes` | `(matOrSpec, filter?: (mesh: THREE.Mesh) => boolean) => () => void` | Overrides visible scene meshes (optionally filtered) and returns an undo function. |
| `patchMaterial` | `(material: THREE.Material, patch: MaterialPatchSpec) => () => void` | Injects GLSL via `onBeforeCompile` (`key`, `vertexDefines`, `vertexPars`, `vertexMain`, `fragmentDefines`, `fragmentPars`, `fragmentMain`, `uniforms`). Automatically sets `customProgramCacheKey` and `needsUpdate = true`, and returns an undo function. |
| `restoreMaterials` | `() => void` | Immediately restores all swapped/patched materials owned by this script. |
| `clearAll` | `() => void` | Removes all script shader passes and restores all script materials. |

#### Built-in Shader Presets (`SHADER_PRESETS`)

| Preset ID | Name | Custom Uniforms (Defaults) |
|---|---|---|
| `vhs` | VHS Tape | `uNoise: 0.06`, `uScanline: 0.22`, `uAberration: 0.0035` |
| `crt` | CRT Monitor | `uCurvature: 0.14`, `uScanline: 0.25` |
| `nightvision` | Night Vision | `uGain: 2.2`, `uNoise: 0.09`, `uTint: [0.35, 1.0, 0.42]` |
| `psx` | PS1 Retro | `uPixelSize: 3.0`, `uLevels: 12.0` (4x4 Bayer dither) |
| `thermal` | Thermal Vision | `uContrast: 1.5` |
| `noir` | Film Noir | `uContrast: 1.35`, `uGrain: 0.045` |
| `chromatic` | Chromatic Aberration | `uAmount: 0.008` |
| `glitch` | Digital Glitch | `uSpeed: 4.0`, `uAmount: 0.035` |
| `pixelate` | Pixelate | `uPixelSize: 6.0` |
| `bloom-tint` | Soft Bloom | `uThreshold: 0.45`, `uRadius: 3.0`, `uIntensity: 0.85` |
| `drunk` | Drunk / Dizzy | `uSpeed: 2.2`, `uWarp: 0.012` |
| `invert` | Invert Colors | *(uses `uStrength`)* |
| `posterize` | Posterize | `uLevels: 5.0` |
| `underwater` | Underwater | `uTint: [0.35, 0.78, 0.95]`, `uWave: 0.008` |
| `sharpen` | Sharpen | `uAmount: 0.9` |
| `edge` | Sobel Edge Outline | `uEdgeColor: [0.95, 0.25, 0.25]`, `uThreshold: 0.14`, `uBgMix: 0.18` |

```js
// Example: Chain PS1 dithering + custom pulsing vignette + wireframe mesh shader
api.shaders.addPreset('psx', { order: 1, strength: 0.9, uniforms: { uPixelSize: 3.0, uLevels: 10.0 } });
api.shaders.addPass({
  id: 'pulse-vig',
  order: 2,
  uniforms: { uColor: [0.25, 0.0, 0.0] },
  fragmentShader: \`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec3 uColor;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      float d = length(vUv - 0.5);
      float vig = smoothstep(0.85, 0.25, d);
      float tint = (1.0 - vig) * (0.35 + 0.2 * sin(uTime * 3.0));
      gl_FragColor = vec4(mix(base.rgb * vig, uColor, tint), base.a);
    }
  \`,
});
```

### `api.ai`

| Method | Signature | Description |
|---|---|---|
| `spawn` | `(spec: SpawnAiSpec) => { id: string; controller: EnemyAIController; remove: () => void }` | Spawns a new AI live in the scene (preset, traits, spawn coords, waypoints). Auto-removed when the script stops. |
| `remove` | `(id: string) => boolean` | Despawns a specific extra AI by `id` and disposes its mesh. |
| `clearSpawned` | `() => void` | Removes all AIs spawned by this script. |
| `list` | `() => RuntimeAiInfo[]` | Returns info for every active AI: `{ id, label, state, x, y, z, yaw, dist, controller, snapshot }`. |
| `getNearest` | `() => RuntimeAiInfo \| null` | Returns closest active AI to player (by XZ distance) or `null`. |
| `setState` | `(state: EnemyAIState, id?: string) => void` | Forces `'disabled' \| 'patrol' \| 'search' \| 'chase'` on one AI or all AIs. |
| `setFrozen` | `(enabled: boolean) => void` | Sets `flags.freezeAIs`. |
| `setEnabled` | `(enabled: boolean) => void` | Enables or disables AI updates. |
| `setGhostMode` | `(enabled: boolean) => void` | Toggles ghost mode across AIs. |
| `applyConfig` | `(patch: Partial<SimpleEnemyAIOptions>, id?: string) => void` | Live-patches AI options/traits on one AI or all AIs. |
| `moveTo` | `(x: number, y: number, z: number, yaw?: number, id?: string) => void` | Teleports one AI or all AIs via `syncPose`. `yaw` defaults to `0`. |
| `resetAll` | `() => void` | Resets all AIs to spawn positions. |
| `teleportPlayerToNearest` | `() => boolean` | Moves player to nearest AI; returns `false` if none exist. |
| `bringAllToPlayer` | `() => void` | Moves all active AIs near the player. |
| `emitNoise` | `(x: number, z: number, options?: EnemyNoiseOptions) => boolean` | Emits a sound event at `(x, z)`. Returns `true` if any AI heard it. |
| `pingNoiseAtPlayer` | `(loudness?: number, radius?: number) => boolean` | Emits a noise event at the player's current position. |

`SpawnAiSpec` accepts all `CustomEnemyBlueprint` fields plus shorthand `x`, `z`, `yaw`:

```ts
type SpawnAiSpec = Partial<CustomEnemyBlueprint> & {
  preset?: EnemyAIPresetId;
  traits?: EnemyTraits;
  x?: number;
  z?: number;
  yaw?: number;
  waypoints?: readonly EnemyWaypoint[];
};
```

### `api.menu`

| Method | Signature | Description |
|---|---|---|
| `show` | `() => void` | Opens the Main Menu overlay and releases pointer lock. |
| `hide` | `() => void` | Closes the Main Menu overlay. |
| `isOpen` | `() => boolean` | Returns whether the Main Menu is currently visible. |
| `getConfig` | `() => Readonly<MainMenuConfig>` | Reads the active Main Menu configuration. |
| `setConfig` | `(patch: Partial<MainMenuConfig>) => void` | Live-updates title, subtitle, colors, background image, buttons, etc. |
| `setButtons` | `(buttons: readonly MainMenuButton[]) => void` | Replaces `extraButtons` on the Main Menu. |
| `onPlay` | `(handler: () => void) => () => void` | Subscribes to Play button clicks (auto-cleaned on stop). |
| `onButton` | `(buttonId: string, handler: () => void) => () => void` | Subscribes to a custom button click by `id` (auto-cleaned on stop). |

### `api.maps`

| Method | Signature | Description |
|---|---|---|
| `list` | `() => MapDefinition[]` | Lists all built-in and custom registered maps. |
| `getCurrentId` | `() => string` | Returns the ID of the currently loaded map (e.g. `'default-arena'`). |
| `load` | `(mapOrId: string \| MapDefinition) => void` | Switches to a registered map ID or registers and loads a `MapDefinition` directly (reloads the engine cleanly). |
| `register` | `(map: MapDefinition) => () => void` | Registers a custom map into the map registry; returns an unregister function. |
| `unregister` | `(id: string) => void` | Removes a custom map from the registry (built-in maps cannot be removed). |

### `api.ui`

High-level, auto-cleaned, pointer-lock-aware UI builder matching the game's gothic theme (with `'gothic'`, `'minimal'`, and `'neon'` themes). No raw HTML or manual event wiring required.

| Method | Signature | Description |
|---|---|---|
| `panel` | `(opts?: UiPanelOptions) => UiPanelHandle` | Creates a draggable, collapsible, optionally closable floating panel. |
| `modal` | `(opts: UiModalOptions) => UiModalHandle` | Opens a centered backdrop dialog with custom buttons (auto-releases pointer lock). |
| `confirm` | `(message: string, opts?) => Promise<boolean>` | Non-blocking in-game confirmation dialog. |
| `prompt` | `(message: string, opts?) => Promise<string \| null>` | Non-blocking in-game text input dialog (`Enter` submits, `Esc` cancels). |
| `toast` | `(message: string, durationMs?: number) => void` | Alias for `api.hud.notify(...)`. |
| `theme` | `(overrides: UiThemeOverrides) => void` | Overrides `--gmui-surface`, `--gmui-border`, `--gmui-accent`, `--gmui-text`, `--gmui-muted`, and `--gmui-radius` for this script's panels/modals. |

`UiPanelOptions`:

```ts
interface UiPanelOptions {
  id?: string;
  title?: string;
  subtitle?: string;
  anchor?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center';
  x?: number;                    // Pixel offset from anchor (default 16)
  y?: number;                    // Pixel offset from anchor (default 16)
  width?: number;                // Default 250
  draggable?: boolean;           // Default true
  collapsible?: boolean;         // Default true
  closable?: boolean;            // Default false
  open?: boolean;                // Default true
  releasePointerOnOpen?: boolean;
  theme?: 'gothic' | 'minimal' | 'neon';
  zIndex?: number;               // Default 38
  onClose?: () => void;
}
```

`UiPanelHandle` methods:
- Lifecycle: `.el`, `.body`, `.show()`, `.hide()`, `.toggleOpen()`, `.isOpen()`, `.setTitle(t)`, `.clear()`, `.remove()`
- Readouts: `.text(content, { muted?, color?, mono? }) -> { el, setText }`, `.stat(label, value?, { color? }) -> { el, set }`, `.bar(label, { value?, max?, color? }) -> { el, set(v, max?) }`, `.divider()`
- Controls: `.button(label, onClick, { variant?: 'primary'|'secondary'|'danger', accent?, fullWidth? }) -> { el, setLabel, setDisabled }`, `.toggle(label, initial, onChange?) -> { el, get, set }`, `.slider(label, { min, max, step?, value?, suffix?, onChange? }) -> { el, get, set }`, `.select(label, options, initial?, onChange?) -> { el, get, set }`, `.input(label, { value?, placeholder?, onChange?, onEnter? }) -> { el, get, set }`
- Layout: `.row((r) => { ... })` places controls side-by-side inside a horizontal flex row.



### `api.world`

| Method | Signature | Description |
|---|---|---|
| `setLighting` | `(patch: ModConfigOverrides['lighting']) => void` | Live-patches background, fog, exposure, hemisphere light, key light, rim light, shadows. |
| `setFullbright` | `(enabled: boolean) => void` | Sets `flags.fullbright`. |
| `setPostFx` | `(patch: Partial<PostFxConfig>) => void` | Live-patches brightness, contrast, saturation, sepia, grayscale, hueRotate, vignette, grain, scanlines, tint. |
| `setFlashlight` | `(patch: Partial<FlashlightConfig>) => void` | Live-patches camera-mounted spotlight. |
| `toggleFlashlight` | `() => boolean` | Toggles flashlight on/off and returns new state. |
| `setConstants` | `(patch: Partial<ControllerConstants>) => void` | Live-patches any of the 79 physics/controller constants. |
| `spawnBox` | `(spec: RuntimeBoxSpec) => { id: string; mesh: THREE.Mesh; remove: () => void }` | Spawns a `THREE.BoxGeometry` mesh (and optional AABB collider if `solid: true`), auto-cleaned on stop. |
| `clearSpawnedBoxes` | `() => void` | Removes and disposes all boxes spawned by this script. |
| `getDoors` | `() => readonly SceneDoor[]` | Returns live scene door objects. |
| `getColliders` | `() => ColliderBox[]` | Returns mutable live collider array. |

`RuntimeBoxSpec`:

```ts
interface RuntimeBoxSpec {
  id?: string;          // Auto-generated if omitted; reusing an ID replaces the prior box
  cx: number;           // Center X
  cy?: number;          // Center Y (default: sy * 0.5)
  cz: number;           // Center Z
  sx?: number;          // Size X (default: 1)
  sy?: number;          // Size Y (default: 1)
  sz?: number;          // Size Z (default: 1)
  color?: number;       // Hex integer (default: 0xd9b378)
  opacity?: number;     // 0..1 (default: 1; transparent=true when < 1)
  roughness?: number;   // Default: 0.65
  metalness?: number;   // Default: 0.1
  wireframe?: boolean;  // Default: false
  solid?: boolean;      // Default: false (adds ColliderBox when true)
  castShadow?: boolean; // Default: false
}
```

### `api.hud`

| Method | Signature | Description |
|---|---|---|
| `setOverlays` | `(elements: CustomOverlayElement[]) => void` | Replaces active overlay list with `elements` and marks them owned by this script. |
| `addOverlay` | `(element: CustomOverlayElement) => void` | Adds or replaces one declarative overlay by `id`. |
| `removeOverlay` | `(id: string) => void` | Removes a single overlay by `id`. |
| `clearOverlays` | `() => void` | Removes all overlays owned by this script. |
| `setEsp` | `(enabled: boolean) => void` | Sets `flags.aiEsp`. |
| `setMinimap` | `(enabled: boolean) => void` | Sets `flags.showMinimap`. |
| `setCoords` | `(enabled: boolean) => void` | Sets `flags.showCoords`. |
| `notify` | `(message: string, durationMs?: number) => void` | Shows an in-game toast notification. |
| `mount` | `(content?: string \| Node) => HTMLDivElement` | Appends a fullscreen fixed `<div data-mod-id="...">` (`inset: 0; pointer-events: none; z-index: 35`) to `document.body`. Auto-removed on stop. Put `pointer-events: auto` on interactive children. |
| `addStyle` | `(css: string) => HTMLStyleElement` | Appends `<style data-mod-id="...">` to `document.head`. Auto-removed on stop. |
| `releasePointer` | `() => void` | Calls `document.exitPointerLock()` so users can click your custom UI. |

### `api.keys`, `api.events`, `api.loop`, `api.store`

| Group | Method | Signature | Notes |
|---|---|---|---|
| `api.keys` | `onKey` | `(code: string, handler: (e: KeyboardEvent) => void) => () => void` | Uses `KeyboardEvent.code` (e.g. `'KeyX'`, `'F4'`). Ignores `e.repeat` and ignores events while focused in `INPUT`, `TEXTAREA`, or `SELECT`. |
| `api.keys` | `isDown` | `(code: string) => boolean` | Live held-key check (cleared on window blur). |
| `api.events` | `on` | `<K>(event: K, handler: (payload: EngineEventMap[K]) => void) => () => void` | Subscribes until unsubscribed or script stops. |
| `api.events` | `once` | `<K>(event: K, handler: (payload: EngineEventMap[K]) => void) => () => void` | One-shot subscription. |
| `api.events` | `emit` | `<K>(event: K, payload: EngineEventMap[K]) => void` | Emits built-in or custom string events on the shared bus. |
| `api.loop` | `onTick` | `(handler: (dt: number) => void) => () => void` | Runs each `requestAnimationFrame` with `dt` clamped to `[0, 0.05]` seconds. If it throws, the tick handler logs an error and auto-unregisters. |
| `api.store` | `get` | `<T>(key: string, fallback?: T) => T \| undefined` | In-memory per-script key-value store persisting across stop/re-run within the same session (not persisted to `localStorage`). |
| `api.store` | `set` | `(key: string, value: unknown) => void` | Stores any JS value for this `scriptId`. |
| `api.store` | `delete` | `(key: string) => void` | Removes a key from this script's store. |

---

## 3. Browser Console / Global Access

While the engine is mounted, the app exposes two globals on `window`:

- `window.__GAME_MOD_API__` — A live `ModScriptApi` instance (`scriptId: '__console__'`) ready for quick DevTools inspection or scripting.
- `window.__GAME_MOD_BRIDGE__` — The underlying `ModEngineBridge` connected to React state and the live engine.

Both are set to `null` when the engine disposes.

---

## 4. Event Bus (`EngineEventMap`)

Available via `api.events.*` and `ctx.events.*` (supports arbitrary custom event strings too).

```ts
export interface ModNoiseEvent {
  x: number;
  z: number;
  options?: EnemyNoiseOptions;
  heard: boolean;
}

export interface ModAiStateEvent {
  prev: EnemyAIState;
  next: EnemyAIState;
  snapshot: EnemyAISnapshot;
}

export interface EngineEventMap {
  'mod:ready': undefined;
  'player:stateChange': ControllerState;
  'player:hardLanding': { x: number; y: number; z: number };
  'item:impact': DropImpactEvent;
  'ai:stateChange': ModAiStateEvent;
  'ai:noise': ModNoiseEvent;
  'ai:attackRange': { inRange: boolean; distance: number };
  [customEvent: string]: unknown;
}
```

`ModEventBus` methods (on `ctx.events`):
- `on(event, handler) => unsubscribe`
- `once(event, handler) => unsubscribe`
- `off(event, handler) => void`
- `emit(event, payload) => void`
- `hasListeners(event) => boolean`
- `clear(event?) => void`

---

## 5. Custom UI & Overlays

You have **three** ways to build UI:

1. **High-Level UI Builder (`api.ui` — Recommended for JS mods)**
   - Build themed, draggable, collapsible panels, buttons, sliders, toggles, selects, inputs, stat readouts, progress bars, and pointer-safe `modal` / `confirm` / `prompt` dialogs in a few lines of JS.
   - Everything auto-cleans up when the mod stops. See [`api.ui`](#apiui) above.
2. **Unlimited Freeform UI (`api.hud.mount` + `api.hud.addStyle` + `api.hud.releasePointer`)**
   - Full HTML, CSS, SVG, `<canvas>`, Web Audio, custom menus, radial wheels, mini-games—no layout or styling restrictions.
   - `mount()` creates a fixed full-viewport container with `pointer-events: none` and `z-index: 35`. Give interactive elements `pointer-events: auto`.
   - Call `api.hud.releasePointer()` when opening interactive menus or panels.
3. **Declarative Overlays (`config.overlays` in JSON or `api.hud.addOverlay` in JS)**
   - Maximum **64** elements in JSON packs.
   - Merging rule: overlays are keyed by `id` (later mods overwrite an existing element with the same `id`).
   - Supported template tokens in `text`: `{state}`, `{dist}`, `{x}`, `{y}`, `{z}`, `{speed}`, `{fps}`, `{battery}`, `{aiCount}`, `{mods}`, `{posture}`, `{flashlight}`, `{map}`.

### `CustomOverlayElement` Schema

| Field | Type | Allowed Values / Notes |
|---|---|---|
| `id` | `string` *(required)* | Non-empty unique identifier. |
| `type` | `CustomOverlayType` *(required)* | `'text' \| 'badge' \| 'bar' \| 'box' \| 'crosshair' \| 'radar' \| 'image' \| 'button'` |
| `text` | `string` | Static label/text (supports `{tokens}` listed above). |
| `bind` | `CustomOverlayBind` | `'aiState' \| 'aiDistance' \| 'aiCount' \| 'playerPos' \| 'playerSpeed' \| 'fps' \| 'battery' \| 'posture' \| 'modsCount' \| 'flashlight'` |
| `anchor` | `CustomOverlayAnchor` | `'top-left' \| 'top-center' \| 'top-right' \| 'center' \| 'bottom-left' \| 'bottom-center' \| 'bottom-right' \| 'custom'` |
| `x`, `y` | `number` | Position percentage (`0..100`) for `anchor: 'custom'`. |
| `offsetX`, `offsetY` | `number` | Pixel offsets from anchor. |
| `color`, `background`, `borderColor` | `string` | CSS color strings. |
| `opacity` | `number` | Element opacity. |
| `fontSize` | `number` | Font size in px. |
| `fontFamily` | `string` | `'fell' \| 'mono' \| 'sans'` |
| `letterSpacing` | `number` | Letter spacing in px. |
| `textAlign` | `string` | `'left' \| 'center' \| 'right'` |
| `width`, `height` | `number` | Dimensions in px. |
| `padding`, `borderRadius` | `number` | Box spacing/rounding in px. |
| `zIndex` | `number` | Clamped layer order (`0..100`). |
| `backdropBlur` | `boolean` | Enables `backdrop-filter: blur(8px)`. |
| `shadow` | `boolean` | Adds soft drop shadow. |
| `pulse` | `boolean` | Applies pulsing alert animation. |
| `barValue`, `barMax` | `number` | Values for `type: 'bar'`. |
| `imageUrl` | `string` | Must be `https://`, `http://`, or a local `/` path (not `//`). |
| `crosshairShape` | `string` | `'dot' \| 'plus' \| 'circle' \| 'diamond' \| 'brackets'` |
| `action` | `CustomOverlayAction` | `'pingNoise' \| 'toggleFlashlight' \| 'toggleNoclip' \| 'toggleGodMode' \| 'toggleInvisible' \| 'toggleFullbright' \| 'toggleFreezeAIs' \| 'toggleAiEsp' \| 'toggleMinimap' \| 'teleportSpawn' \| 'tpToNearestAi' \| 'bringAiHere' \| 'forceChase' \| 'forceSearch' \| 'forcePatrol' \| 'resetAIs' \| 'toggleGhost' \| 'toggleAi' \| 'toggleMods' \| 'openMenu' \| 'closeMenu'` |
| `visibleWhen` | `string` | `'always' \| 'chase' \| 'search' \| 'patrol' \| 'hidden' \| 'crouched' \| 'standing' \| 'holdingItem' \| 'inRange' \| 'aiDisabled' \| 'ghost'` |

---

## 6. JSON Mod Pack Schema & Validation Rules

`validateModPack(input)` strictly validates JSON packs loaded through the Mod Runner or `localStorage`.

```ts
interface ModPackDescriptor {
  id: string;                                // Required, non-empty string
  name: string;                              // Required, non-empty string
  description: string;                       // Optional (defaults to "")
  category: 'Replace AI' | 'Extra AI' | 'Visuals' | 'Gameplay' | 'Custom'; // Optional (defaults to 'Custom')
  enabledByDefault?: boolean;
  mapId?: string;                            // Optional default map ID to load
  map?: MapDefinition;                       // Optional custom map embedded in the pack
  config?: ModConfigOverrides;               // Supports mainMenu & mapId
  replaceAI?: CustomEnemyBlueprint;          // Replaces the primary enemy AI
  extraAIs?: readonly CustomEnemyBlueprint[]; // Adds additional AIs
}
```

### `MainMenuConfig`

Used inside `config.mainMenu` (JSON/TS) or `api.menu.setConfig(patch)` (JS):

```ts
interface MainMenuButton {
  id: string;
  label: string;
  action?: CustomOverlayAction; // Optional built-in action triggered on click
  accent?: string;              // Optional CSS border/text color
}

interface MainMenuConfig {
  enabled: boolean;             // Default false (vanilla boots straight into gameplay)
  title: string;                // Default 'Game'
  subtitle: string;             // Default ''
  footerText: string;           // Default ''
  backgroundColor: number;      // Default 0x090b10
  backgroundOpacity: number;    // 0..1 (default 0.82)
  backgroundImageUrl: string;   // Optional http(s):// or / path
  accentColor: number;          // Default 0xd9b378
  textColor: number;            // Default 0xf1f5f9
  playLabel: string;            // Default 'Play'
  showPlayButton: boolean;      // Default true
  showMapSelect: boolean;       // Default true
  showModsButton: boolean;      // Default true
  extraButtons: MainMenuButton[];
}
```

### `MapDefinition` & `BUILTIN_MAPS`

Built-in maps exported from `src/engine/scene/maps.ts` (and `src/engine/modding`):
- `'default-arena'` — **Test Arena** (classic 30×30 arena with stairs, balcony, vault wall, and all default hiding props).
- `'asylum-hallway'` — **Asylum Hallway** (enclosed corridor ward with side cells, beds, lockers, waypoints, and pools of light).

Registry functions: `BUILTIN_MAPS`, `registerMap(map)`, `unregisterMap(id)`, `getMap(id)`, `listMaps()`, `clearCustomMaps()`.

```ts
interface MapBlock {
  cx: number; cy?: number; cz: number;
  sx: number; sy: number; sz: number;
  color?: number; roughness?: number; metalness?: number;
  material?: 'wall' | 'floor' | 'step' | 'wood';
  castShadow?: boolean; receiveShadow?: boolean;
  collisionMask?: ColliderBox['collisionMask'];
  invisible?: boolean;
}

interface MapLight {
  type?: 'point' | 'spot';
  x: number; y: number; z: number;
  color?: number; intensity?: number; distance?: number; decay?: number;
}

interface MapDefinition {
  id: string; name: string; description?: string; author?: string;
  includeArena?: boolean;        // Include default 30×30 arena geometry
  includeDefaultProps?: boolean; // Include default hiding spots/doors/ladder/table
  floorSize?: number; floorColor?: number;
  ceilingHeight?: number; ceilingColor?: number;
  arenaMin?: number; arenaMax?: number;
  playerSpawn?: Partial<PlayerSpawnConfig>;
  aiSpawns?: readonly CustomEnemyBlueprint[];
  waypoints?: readonly EnemyWaypoint[];
  lighting?: Partial<LightingConfig>;
  blocks?: readonly MapBlock[];
  props?: readonly ScenePropDescriptor[];
  lights?: readonly MapLight[];
}
```

### `CustomEnemyBlueprint`

```ts
interface CustomEnemyBlueprint {
  id: string;                             // Required, non-empty string
  name?: string;
  description?: string;
  preset?: EnemyAIPresetId;               // One of the 24 preset IDs below
  traits?: EnemyTraits;                   // Merged on top of preset traits
  options?: Partial<Omit<SimpleEnemyAIOptions, 'mesh' | 'doors' | 'traits'>>;
  waypoints?: readonly { x: number; z: number; y?: number; pause?: number }[];
  spawn?: { x: number; z: number; yaw?: number };
  showFovCone?: boolean;                  // Always false if traits.blind or traits.hideFov is true
  replaceDefault?: boolean;
}
```

### Validation Constraints
- Prototype-pollution keys (`__proto__`, `constructor`, `prototype`) are rejected everywhere.
- Unknown config sections, unknown primitive keys, unknown trait names, and unknown option keys are rejected.
- `config.lighting.fogMode` must be `'exp2'`, `'linear'`, or `'none'`.
- `keyLight.position` and `rimLight.position` must be 3-number tuples `[x, y, z]`.
- Color fields in `traits` (`bodyColor`, `searchBodyColor`, `chaseBodyColor`, `eyeColor`, `fovColor`) must be integers in `[0, 0xffffff]` (in JSON, use decimal integers—JSON does not support `0x` hex literals).
- `traits.scale` and `traits.opacity` must be `> 0`.
- `speedMultiplier`, `sightMultiplier`, `hearingMultiplier`, `senseRadius`, `enrageMaxBonus`, `territorialRadius`, `watchConeRad`, `watchMaxDist` must be `>= 0`.
- `options` inside JSON blueprints may not include `mesh`, `doors`, or `traits`.
- `config.overlays` supports up to **64** elements; `imageUrl` allows only `http://`, `https://`, or root-relative `/...` (not `//`).
- `config.keybindings.<action>` must be an array of `KeyboardEvent.code` strings.

---

## 7. Complete Default Config Tables

### All 79 `DEFAULT_CONTROLLER_CONSTANTS`

Source: `src/engine/controller/constants.ts`. Angle values stored in radians are noted with their degree equivalents.

| Key | Default | Notes |
|---|---|---|
| `RADIUS` | `0.32` | Player capsule radius (m) |
| `STAND_HEIGHT` | `1.58` | Standing capsule height (m) |
| `CROUCH_HEIGHT` | `0.68` | Crouching capsule height (m) |
| `STAND_EYE_HEIGHT` | `1.40` | Standing camera Y offset from feet (m) |
| `CROUCH_EYE_HEIGHT` | `0.54` | Crouching camera Y offset from feet (m) |
| `STEP_OFFSET` | `0.32` | Max auto-step height (m) |
| `WALK_SPEED` | `2.13` | Base walk speed (m/s) |
| `CROUCH_SPEED` | `1.09` | Base crouch speed (m/s) |
| `BACKWARD_SPEED_SCALE` | `0.74` | Multiplier moving backward |
| `STRAFE_SPEED_SCALE` | `0.88` | Multiplier strafing |
| `SQUINT_SPEED_SCALE` | `0.72` | Speed multiplier while squinting |
| `SQUINT_LOOK_SENS_SCALE` | `0.48` | Look sensitivity multiplier while squinting |
| `SQUINT_ZOOM` | `1.70` | Squint zoom factor |
| `ACCEL_RATE` | `28.0` | Ground acceleration rate |
| `CROUCH_LINEAR_RATE` | `5.0` | Crouch height transition speed |
| `GRAVITY` | `18.8` | Gravity acceleration (m/s²) |
| `LEDGE_INITIAL_PULL` | `-0.35` | Initial downward velocity off ledges (m/s) |
| `TERMINAL_FALL_SPEED` | `-22.0` | Max downward fall speed (m/s) |
| `AIR_ACCEL_RATE` | `4.2` | Air control acceleration |
| `AIR_DRAG` | `1.6` | Air horizontal drag |
| `STUN_MIN_HEIGHT` | `1.45` | Minimum drop height to trigger hard-landing stun (m) |
| `STUN_MIN_HOLD` | `0.35` | Minimum stun hold duration (s) |
| `STUN_MAX_HOLD` | `1.50` | Maximum stun hold duration (s) |
| `LIMP_MIN_DURATION` | `5.0` | Minimum post-stun limp duration (s) |
| `LIMP_MAX_DURATION` | `10.0` | Maximum post-stun limp duration (s) |
| `FALL_POSTURE_MIN_DROP` | `0.82` | Min drop distance for falling posture HUD (m) |
| `FALL_POSTURE_MIN_SPEED` | `5.4` | Min fall speed for falling posture HUD (m/s) |
| `FOV` | `65` | World camera base FOV (deg) |
| `VIEWMODEL_FOV` | `60` | Held-item viewmodel camera FOV (deg) |
| `FOV_WALK_BOOST` | `2.2` | FOV delta when walking (deg) |
| `FOV_CROUCH_SHIFT` | `-1.8` | FOV delta when crouching (deg) |
| `MOUSE_SENS` | `0.0028` | Base mouse look sensitivity |
| `MAX_PITCH` | `degToRad(76)` (~`1.3265`) | Max vertical look pitch (rad) |
| `VAULT_RAY_RANGE` | `1.45` | Vault detection range (m) |
| `VAULT_DURATION` | `1.38` | Vault animation duration (s) |
| `HIDE_RAY_RANGE` | `2.15` | Hiding spot detection range (m) |
| `LOCKER_ENTER_DURATION` | `1.24` | Locker enter animation (s) |
| `LOCKER_EXIT_DURATION` | `1.04` | Locker exit animation (s) |
| `LOCKER_PEEK_MAX_YAW` | `degToRad(34)` (~`0.5934`) | Locker peek yaw limit (rad) |
| `LOCKER_PEEK_MAX_PITCH` | `degToRad(52)` (~`0.9076`) | Locker peek pitch limit (rad) |
| `LOCKER_FOV_SHIFT` | `-4.0` | Locker FOV offset (deg) |
| `CABINET_ENTER_DURATION` | `1.28` | Cabinet enter animation (s) |
| `CABINET_EXIT_DURATION` | `1.08` | Cabinet exit animation (s) |
| `CABINET_EYE_HEIGHT` | `0.54` | Cabinet inside eye height (m) |
| `CABINET_PEEK_MAX_YAW` | `degToRad(38)` (~`0.6632`) | Cabinet peek yaw limit (rad) |
| `CABINET_PEEK_MAX_PITCH` | `degToRad(34)` (~`0.5934`) | Cabinet peek pitch limit (rad) |
| `CABINET_FOV_SHIFT` | `-4.6` | Cabinet FOV offset (deg) |
| `BED_ENTER_DURATION` | `1.32` | Bed enter animation (s) |
| `BED_EXIT_DURATION` | `1.12` | Bed exit animation (s) |
| `BED_EYE_HEIGHT` | `0.26` | Under-bed eye height (m) |
| `BED_SLIDE_SPEED` | `0.85` | Under-bed slide speed (m/s) |
| `BED_SLIDE_ACCEL` | `14.0` | Under-bed slide acceleration |
| `BED_SLIDE_EDGE_MARGIN` | `0.38` | Under-bed slide boundary margin (m) |
| `BED_PEEK_MAX_YAW` | `degToRad(52)` (~`0.9076`) | Bed peek yaw limit (rad) |
| `BED_PEEK_MIN_PITCH` | `degToRad(-16)` (~`-0.2793`) | Bed peek min pitch (rad) |
| `BED_PEEK_MAX_PITCH` | `degToRad(28)` (~`0.4887`) | Bed peek max pitch (rad) |
| `BED_FOV_SHIFT` | `-5.5` | Bed FOV offset (deg) |
| `CHEST_ENTER_DURATION` | `1.38` | Chest enter animation (s) |
| `CHEST_EXIT_DURATION` | `1.18` | Chest exit animation (s) |
| `CHEST_INSIDE_EYE_HEIGHT` | `0.45` | Chest inside eye height (m) |
| `CHEST_PEEK_MAX_YAW` | `degToRad(40)` (~`0.6981`) | Chest peek yaw limit (rad) |
| `CHEST_PEEK_MIN_PITCH` | `degToRad(-20)` (~`-0.3491`) | Chest peek min pitch (rad) |
| `CHEST_PEEK_MAX_PITCH` | `degToRad(24)` (~`0.4189`) | Chest peek max pitch (rad) |
| `CHEST_FOV_SHIFT` | `-5.0` | Chest FOV offset (deg) |
| `LADDER_RAY_RANGE` | `1.55` | Ladder bottom detection range (m) |
| `LADDER_TOP_RAY_RANGE` | `2.05` | Ladder top detection range (m) |
| `LADDER_DURATION` | `2.05` | Ladder climb duration (s) |
| `DOOR_RAY_RANGE` | `2.2` | Door detection range (m) |
| `PICKUP_RAY_RANGE` | `2.2` | Pickup detection range (m) |
| `DOOR_DURATION` | `0.55` | Door open/close animation (s) |
| `DOOR_PUSH_SPEED` | `3.4` | Door swing push speed |
| `ACTION_LOOK_SENS_SCALE` | `0.22` | Look sensitivity during scripted actions |
| `ACTION_LOOK_RETURN_SPEED` | `6.0` | Return-to-center speed during scripted actions |
| `VAULT_LOOK_MAX_YAW` | `degToRad(8)` (~`0.1396`) | Vault free-look yaw limit (rad) |
| `VAULT_LOOK_MAX_PITCH` | `degToRad(7)` (~`0.1222`) | Vault free-look pitch limit (rad) |
| `LADDER_LOOK_MAX_YAW` | `degToRad(10)` (~`0.1745`) | Ladder free-look yaw limit (rad) |
| `LADDER_LOOK_MAX_PITCH` | `degToRad(9)` (~`0.1571`) | Ladder free-look pitch limit (rad) |
| `HIDE_ANIM_LOOK_MAX_YAW` | `degToRad(6)` (~`0.1047`) | Hide transition free-look yaw limit (rad) |
| `HIDE_ANIM_LOOK_MAX_PITCH` | `degToRad(5)` (~`0.0873`) | Hide transition free-look pitch limit (rad) |

### All `DEFAULT_AI_CONFIG` & `DEFAULT_WAYPOINTS`

Source: `src/engine/modding/config.ts` (note two fallback differences in `resolveEnemyAIConfig()` inside `src/engine/ai/config.ts` marked below).

| Key | Default | Notes |
|---|---|---|
| `enabled` | `true` | Master AI enable flag |
| `ghostMode` | `false` | AI ignores player detection |
| `showFovCone` | `true` | Renders floor vision cone |
| `waypoints` | `DEFAULT_WAYPOINTS` | 12-point house patrol route (below) |
| `patrolSpeed` | `1.05` | m/s |
| `searchSpeed` | `1.72` | m/s |
| `chaseSpeed` | `2.02` | m/s |
| `turnRatePatrol` | `2.9` | rad/s |
| `turnRateSearch` | `5.0` | rad/s |
| `turnRateChase` | `7.0` | rad/s |
| `sightRangeStand` | `12.2` | m |
| `sightRangeCrouch` | `6.8` | m |
| `senseRangeStand` | `0` | 360° sense range standing (m) |
| `senseRangeCrouch` | `0` | 360° sense range crouching (m) |
| `hearingMultiplier` | `1.0` | Sound range/sensitivity multiplier |
| `fovHalfAngleRad` | `1.08` | ~124° total vision cone |
| `maxEyeYawRad` | `0.78` | Max eye swivel offset (rad) |
| `eyeHeight` | `1.48` | AI eye ray origin Y (m) |
| `chaseStopDistance` | `0.85` | Note: direct `SimpleEnemyAI` fallback is `0.62` |
| `canAttackDistance` | `1.0` | Note: direct `SimpleEnemyAI` fallback is `0.7` |
| `searchDuration` | `3.2` | s |
| `searchSweepRadius` | `2.6` | m |
| `searchSubSpots` | `0` | Extra search points |
| `loseSightGrace` | `0.9` | s |
| `unreachableGiveUpTime` | `1.35` | s |
| `unreachableIgnoreCooldown` | `6.0` | s |
| `radius` | `0.30` | m |
| `height` | `1.66` | m |
| `stepClearance` | `0.34` | m |
| `arenaMin` | `-14.1` | Nav/arena min XZ |
| `arenaMax` | `14.1` | Nav/arena max XZ |
| `navCellSize` | `0.25` | A* grid cell size (m) |
| `navAgentMargin` | `0.02` | Nav obstacle margin (m) |
| `navRepathChase` | `0.22` | s |
| `navRepathSearch` | `0.38` | s |
| `navRepathPatrol` | `0.9` | s |
| `doorOpenRange` | `1.65` | m |
| `autoOpenDoors` | `true` | Auto-opens closed doors on path |

`DEFAULT_WAYPOINTS`:
```js
[
  { x: 4.8, z: -1.4, pause: 1.5 },
  { x: 0.0, z: -1.6, pause: 1.6 },
  { x: 0.0, z: -6.8, pause: 2.2 },
  { x: 8.2, z: -7.0, pause: 2.0 },
  { x: 8.2, z: -1.6, pause: 1.4 },
  { x: -2.4, z: -0.9, pause: 1.5 },
  { x: -2.4, z: 0.8, pause: 1.4 },
  { x: 1.6, z: 0.8, pause: 1.4 },
  { x: 0.2, z: 4.1, pause: 1.6 },
  { x: 0.2, z: 7.4, pause: 2.1 },
  { x: -5.4, z: 7.4, pause: 1.9 },
  { x: -5.2, z: 4.0, pause: 1.5 },
]
```

### All `DEFAULT_LIGHTING_CONFIG` & `VISUAL_PRESETS`

| Key | Default |
|---|---|
| `backgroundColor` | `0x181d26` (`1580326`) |
| `fogMode` | `'exp2'` (`'exp2' \| 'linear' \| 'none'`) |
| `fogColor` | `0x181d26` |
| `fogDensity` | `0.025` |
| `fogNear` | `4` |
| `fogFar` | `28` |
| `toneMappingExposure` | `1.05` |
| `hemiSkyColor` | `0xa3b8d9` |
| `hemiGroundColor` | `0x262930` |
| `hemiIntensity` | `0.9` |
| `keyLight` | `{ color: 0xffe8cc, intensity: 1.35, position: [12, 22, 10] }` |
| `rimLight` | `{ color: 0x7aa2d9, intensity: 0.5, position: [-14, 10, -14] }` |
| `shadowMapSize` | `2048` |
| `shadowNear` | `2` |
| `shadowFar` | `55` |
| `shadowExtent` | `20` |
| `shadowBias` | `-0.0005` |
| `shadowNormalBias` | `0.02` |

`VISUAL_PRESETS` (8 presets exported from `src/engine/modding/presets.ts`):
`vanilla`, `thick-mist`, `blood-moon`, `midnight`, `golden-dusk`, `toxic-haze`, `daylight`, `clear`.

### All `DEFAULT_POST_FX_CONFIG` & `POST_FX_PRESETS`

| Key | Default |
|---|---|
| `brightness` | `1.0` |
| `contrast` | `1.0` |
| `saturation` | `1.0` |
| `sepia` | `0` |
| `grayscale` | `0` |
| `hueRotate` | `0` |
| `vignetteOpacity` | `0` |
| `filmGrain` | `0` |
| `scanlines` | `false` |
| `tintColor` | `0x000000` |
| `tintOpacity` | `0` |

`POST_FX_PRESETS` (7 presets exported from `src/engine/modding/presets.ts`):
`vanilla`, `vhs-horror`, `noir-bw`, `night-vision`, `thermal-red`, `sepia-tape`, `dreamy`.

### All `DEFAULT_FLASHLIGHT_CONFIG`

| Key | Default |
|---|---|
| `enabled` | `false` |
| `on` | `true` |
| `keyCode` | `'KeyL'` |
| `color` | `0xfff3d1` |
| `intensity` | `4.5` |
| `distance` | `22` |
| `angle` | `0.52` |
| `penumbra` | `0.45` |
| `flicker` | `false` |
| `batteryDrain` | `0` |

### All `DEFAULT_CHEATS_CONFIG` (Capability Flags)

Low-level engine flags controlled via `api.player.setFlags(...)`, `api.world.setFullbright(...)`, `api.ai.setFrozen(...)`, `api.hud.setEsp/setMinimap/setCoords(...)`, or JSON `config.cheats`.

| Key | Default |
|---|---|
| `godMode` | `false` |
| `invisible` | `false` |
| `silent` | `false` |
| `noFallStun` | `false` |
| `noclip` | `false` |
| `speedHack` | `1.0` |
| `fullbright` | `false` |
| `freezeAIs` | `false` |
| `aiEsp` | `false` |
| `showCoords` | `false` |
| `showMinimap` | `false` |

### All `DEFAULT_KEYBINDINGS`

| Key | Default Codes |
|---|---|
| `moveForward` | `['KeyW', 'ArrowUp']` |
| `moveBackward` | `['KeyS', 'ArrowDown']` |
| `moveLeft` | `['KeyA', 'ArrowLeft']` |
| `moveRight` | `['KeyD', 'ArrowRight']` |
| `crouch` | `['KeyC', 'ControlLeft', 'ControlRight']` |
| `drop` | `['KeyQ']` |
| `interactPrimary` | `['Space']` |
| `interactE` | `['KeyE']` |
| `interactF` | `['KeyF']` |
| `hide` | `['KeyR']` |
| `exitHideExtra` | `['KeyW']` |

### All `DEFAULT_HUD_PROMPTS`

| Key | Default |
|---|---|
| `pickup` | `'E / F / Space · Pickup'` |
| `vault` | `'E / F / Space · Vault'` |
| `doorOpen` | `'E / F / Space · Open'` |
| `doorClose` | `'E / F / Space · Close'` |
| `climb` | `'E / F / Space · Climb'` |
| `hide` | `'E / F / R / Space · Hide'` |
| `exitHide` | `'E / F / R / W / Space · Exit'` |
| `drop` | `'Q to drop'` |

### All `DEFAULT_PLAYER_SPAWN`

| Key | Default |
|---|---|
| `posX` | `0` |
| `feetY` | `0` |
| `posZ` | `8` |
| `yaw` | `0` |
| `pitch` | `0` |

### All `DEFAULT_RENDERER_CONFIG`

| Key | Default |
|---|---|
| `maxPixelRatio` | `1.5` |
| `shadowsEnabled` | `true` |
| `pickupGlowEnabled` | `true` |
| `cameraNear` | `0.08` |
| `cameraFar` | `120` |
| `antialias` | `true` |

---

## 8. Built-in Mod Packs (`BUILTIN_MOD_PACKS`)

All 17 built-in packs available in the Mod Runner (click `⧉` to copy their JSON into the editor):

| ID | Name | Category |
|---|---|---|
| `builtin-blind-listener` | Blind Listener | Replace AI |
| `builtin-weeping-watcher` | Weeping Watcher | Replace AI |
| `builtin-deaf-sentinel` | Deaf Sentinel | Replace AI |
| `builtin-sprinter` | Enraged Sprinter | Replace AI |
| `builtin-ambusher` | Ambusher Guard | Replace AI |
| `builtin-giant-berserker` | Giant Berserker | Replace AI |
| `builtin-titan-colossus` | Titan Colossus | Replace AI |
| `builtin-extra-bloodhound` | Spawn Bloodhound | Extra AI |
| `builtin-extra-blind-phantom` | Spawn Blind Phantom | Extra AI |
| `builtin-shadow-crawler` | Shadow Crawler | Extra AI |
| `builtin-tiny-menace` | Tiny Menace | Extra AI |
| `builtin-flicker-specter` | Corrupted Specter | Extra AI |
| `builtin-thick-mist` | Thick Mist | Visuals |
| `builtin-blood-moon` | Blood Moon | Visuals |
| `builtin-vhs-horror` | VHS Horror | Visuals |
| `builtin-hide-fov` | Hardcore: No FOV Cone | Gameplay |
| `builtin-swift-player` | Swift Runner | Gameplay |

---

## 9. AI Traits & Presets

Source: `src/engine/ai/traits.ts`.

### All 68 Boolean Trait Flags (`AI_TRAIT_META`)

#### Senses (17)

| Key | Label | Description |
|---|---|---|
| `blind` | Blind | Eyes stay shut, zero vision, hunts by sound. |
| `deaf` | Deaf | Ignores every noise and distraction. |
| `keenHearing` | Keen Hearing | Hears drops & footsteps from far away. |
| `eagleEye` | Eagle Eye | Longer sight range and wider FOV cone. |
| `tunnelVision` | Tunnel Vision | Narrow focused sight cone. |
| `shortSighted` | Short-Sighted | Must be close to see the player. |
| `bloodhound` | Bloodhound | Senses nearby players in 360° radius. |
| `noPeripheral` | No Peripheral | Needs clear full exposure to spot. |
| `omniVision` | 360° Vision | Sees all around itself with LOS. |
| `xrayVision` | X-Ray Sight | Sees the player straight through walls. |
| `alertOnSight` | Instant Alert | Locks chase instantly with zero buildup. |
| `motionBlind` | Crouch-Blind | Cannot see crouching players at all. |
| `farSightOnly` | Far-Sight Only | Blind closer than 2m point-blank. |
| `tunnelHearing` | Loud Only | Only hears loud noises (`>= 0.72`). |
| `echoHunter` | Echo Hunter | Searches twice as long after noises. |
| `nightVision` | Night Vision | Enhanced crouch & long-range vision. |
| `sixthSense` | Sixth Sense | Eyes drift subtly toward player behind cover. |

#### Eyes (14)

| Key | Label | Description |
|---|---|---|
| `noBlink` | No Blink | Eyes stay permanently wide open. |
| `rapidBlink` | Rapid Blink | Blinks often, opening brief blind windows. |
| `sleepy` | Sleepy | Heavy droopy lids and slower pace. |
| `lockedEyes` | Locked Gaze | Eyes stare strictly forward. |
| `wideEyes` | Wide Eyes | Permanently wide manic stare. |
| `deadEyes` | Dead Eyes | Blank emotionless doll gaze. |
| `crossEyed` | Cross-Eyed | Inward converged unsettling stare. |
| `hideFov` | Hide FOV | Hides the floor vision cone. |
| `glowingRedEyes` | Red Eyes | Glowing crimson pupils in all moods. |
| `twitchyEyes` | Twitchy Eyes | Rapid nervous eye darts and shock pulses. |
| `sideEye` | Side-Eye | Permanently looks sideways obliquely. |
| `upwardGaze` | Upward Gaze | Scans upward toward high balconies. |
| `downwardGaze` | Downward Gaze | Scans downward toward crouch paths. |
| `slowBlink` | Slow Blink | Longer eerie blinks with wider blind gaps. |

#### Behavior (25)

| Key | Label | Description |
|---|---|---|
| `freezeWhenWatched` | Freeze Watched | Stops dead when you look at it. |
| `shy` | Shy | Backs away slowly when watched. |
| `ambusher` | Ambusher | Waits motionless until triggered. |
| `territorial` | Territorial | Returns home if lured too far away. |
| `coward` | Coward | Flees away from loud noises. |
| `pacifist` | Pacifist | Chases & stares without attacking. |
| `berserker` | Berserker | Blazing chase speed, never backs off. |
| `stalkerPace` | Stalker Pace | Slow creep patrolling, fast sprint chasing. |
| `erratic` | Erratic | Surges speed unpredictably. |
| `tireless` | Tireless | Never pauses at patrol waypoints. |
| `memoryLoss` | Short Memory | Forgets you quickly when sight breaks. |
| `enraged` | Enraged | Accelerates the longer it chases. |
| `relentless` | Relentless | Never drops chase easily. |
| `patient` | Patient | Searches longer over a wider area. |
| `impatient` | Impatient | Gives up searching quickly. |
| `paranoid` | Paranoid | Reacts twice as fast to sightings. |
| `stalkerFreeze` | T-Rex Vision | Freezes when you stand completely still. |
| `sniperChase` | Long Stare | Holds a 1.8s dread stare before sprinting. |
| `hitAndRun` | Hit & Run | Loops away briefly after closing near. |
| `zigzag` | Zigzag | Weaves side-to-side while chasing. |
| `lazy` | Lazy | Takes long idle pauses at waypoints. |
| `hyper` | Hyper | Fast relentless prowl with snappy turns. |
| `mirrorGaze` | Mirror Gaze | Matches your look angle when nearby. |
| `stalkFromBehind` | Backstabber | Slow when watched, sprints when unseen. |
| `leaper` | Leaper | Surges forward in sudden lunge bursts. |

#### Doors & Body (12)

| Key | Label | Description |
|---|---|---|
| `noDoors` | No Doors | Cannot open closed doors. |
| `doorBuster` | Door Buster | Opens doors from far away (`2.6m`). |
| `intangible` | Intangible | Passes without pushing the player. |
| `crawler` | Crawler | Low crouching body and eye height (`0.72x`). |
| `giant` | Giant | Towering silhouette and raised eyes (`1.28x`). |
| `shadowForm` | Shadow Form | Pitch-dark silhouette appearance. |
| `doorHunter` | Door Hunter | Opens doors from `3.8m` away. |
| `tinyTerror` | Tiny | Tiny `0.48x` hard-to-spot ankle stalker. |
| `titan` | Titan | Massive `1.48x` towering colossus. |
| `spectral` | Spectral | Ultra-translucent ghostly body (`28%`). |
| `flicker` | Flicker | Blinks in & out like a haunted tape. |
| `ghostWalk` | Ghost Walk | Intangible body that ignores doors. |

### 10 Numeric & 5 Color Trait Fields

| Field | Type | Constraint |
|---|---|---|
| `speedMultiplier` | `number` | `>= 0` |
| `sightMultiplier` | `number` | `>= 0` |
| `hearingMultiplier` | `number` | `>= 0` |
| `senseRadius` | `number` | `>= 0` |
| `enrageMaxBonus` | `number` | `>= 0` |
| `territorialRadius` | `number` | `>= 0` |
| `watchConeRad` | `number` | `>= 0` |
| `watchMaxDist` | `number` | `>= 0` |
| `scale` | `number` | `> 0` |
| `opacity` | `number` | `> 0` |
| `bodyColor` | `number` | `0..0xffffff` |
| `searchBodyColor` | `number` | `0..0xffffff` |
| `chaseBodyColor` | `number` | `0..0xffffff` |
| `eyeColor` | `number` | `0..0xffffff` |
| `fovColor` | `number` | `0..0xffffff` |

### All 24 AI Presets (`AI_PRESETS`)

| Preset ID | Name | Description |
|---|---|---|
| `stalker` | Stalker (Default) | Standard house-horror patrol and chase behavior. |
| `blindListener` | Blind Listener | Eyes permanently shut. Zero sight, extreme hearing. |
| `deafSentinel` | Deaf Sentinel | Completely deaf, sharp long-range vision, never blinks. |
| `weepingWatcher` | Weeping Watcher | Freezes whenever you look directly at it. Fast when unseen. |
| `bloodhound` | Bloodhound | Short-sighted but tracks nearby players with 360° sense and strong hearing. |
| `ambusher` | Ambusher | Stands silently at its post until provoked, then sprints. |
| `sprinter` | Enraged Sprinter | Builds terrifying speed the longer it keeps chasing you. |
| `ghostWraith` | Blind Phantom | Translucent intangible wraith with shut eyes that drifts toward noise. |
| `paranoidHunter` | Paranoid Hunter | Spotlights every movement fast and searches relentlessly. |
| `sleepyGuard` | Sleepy Guard | Heavy drooping lids, slow patrol, easy to slip past quietly. |
| `omniWatcher` | Omni-Watcher | Sees 360° all around itself with wide manic unblinking eyes. |
| `xrayReaper` | X-Ray Reaper | Sees you through walls and doors with dead, emotionless eyes. |
| `berserkerBrute` | Giant Berserker | Towering brute that locks chase instantly and busts doors wide. |
| `shadowCrawler` | Shadow Crawler | Low, fast dark stalker that creeps quietly then sprints. |
| `cowardGhost` | Skittish Phantom | Translucent spirit that flees away from loud sounds and drops. |
| `pacifistStalker` | Harmless Observer | Stalks, searches, and stares at you endlessly but never attacks. |
| `tinyMenace` | Tiny Menace | Half-size hyper ankle-biter that zigzags fast and leaps. |
| `titanColossus` | Titan Colossus | Massive 1.48x giant with long reach, heavy stride, and door-hunter. |
| `flickerSpecter` | Corrupted Specter | Flickering spectral ghost that phases quietly through crowds. |
| `backstabber` | Backstabber | Creeps slowly when you watch it, sprints fast when your back turns. |
| `trexHunter` | T-Rex Hunter | Freezes when you stand dead still; hunts ruthlessly if you move. |
| `hyperZigzag` | Manic Jitter | Hyperactive, twitchy, erratic zigzagging nightmare. |
| `sniperPhantom` | Dread Stare | Spots from afar, locks a terrifying 1.8s stare, then lunges. |
| `redEyeMirror` | Puppet Mirror | Eerie red-eyed mimic that mirrors your look direction nearby. |

---

## 10. TypeScript Engine SDK (`src/engine/modding`)

For deeper mods compiled inside the repo, import from `./engine/modding`.

### Exports Overview

- **Constants:** `CONTROLLER_CONSTANTS`, `DEFAULT_CONTROLLER_CONSTANTS`, `applyControllerConstants`, `resetControllerConstants`
- **Camera, Look & Movement Modifiers:** `createDefaultMovementModifiers`, `createDefaultLookModifiers`, `applyMovementModifiersPatch`, `applyLookModifiersPatch` (types: `CameraMode`, `CameraModPatch`, `CameraModSnapshot`, `LookModifiers`, `MovementModifiers`)
- **Shaders & Post-FX:** `SHADER_PRESETS`, `DEFAULT_POST_VERTEX_SHADER`, `DEFAULT_OBJECT_VERTEX_SHADER`, `createShaderPipeline`, `buildUniformsRecord`, `normalizeUniformValue` (types: `ShaderPipeline`, `ShaderPassSpec`, `ShaderPassHandle`, `ShaderPassInfo`, `ShaderMaterialSpec`, `MaterialPatchSpec`, `ShaderPresetDefinition`, `ShaderUniformInput`)
- **Maps:** `BUILTIN_MAPS`, `getMap`, `listMaps`, `registerMap`, `unregisterMap`, `clearCustomMaps` (types: `MapDefinition`, `MapBlock`, `MapLight`)
- **Scene Props:** `DEFAULT_SCENE_LAYOUT`, `getRegisteredScenePropTypes`, `registerSceneProp`, `spawnSceneProp`, `unregisterSceneProp`
- **Config:** `cloneDefaultWorldConfig`, `mergeModConfig`, `hasAnyKey`, `DEFAULT_WORLD_CONFIG`, `DEFAULT_AI_CONFIG`, `DEFAULT_CHEATS_CONFIG`, `DEFAULT_FLASHLIGHT_CONFIG`, `DEFAULT_HUD_PROMPTS`, `DEFAULT_KEYBINDINGS`, `DEFAULT_LIGHTING_CONFIG`, `DEFAULT_MAIN_MENU_CONFIG`, `DEFAULT_PLAYER_SPAWN`, `DEFAULT_POST_FX_CONFIG`, `DEFAULT_RENDERER_CONFIG`
- **Events:** `createModEventBus`
- **Helpers:** `defineMod`, `defineProp`, `registerSimpleBoxProp`, `createConstantsMod`, `createAiTunerMod`
- **AI Traits & Factory:** `AI_PRESETS`, `AI_TRAIT_META`, `applyTraitsToAIOptions`, `getActiveTraitFlags`, `hasAnyTrait`, `defineEnemyAI`, `createEnemyAIMod`, `createEnemyAIFromBlueprint`, `buildEnemyMeshForBlueprint`, `mergeEnemyBlueprintOptions`, `resolveEnemyBlueprintOptions`
- **Packs & Presets:** `BUILTIN_MOD_PACKS`, `VISUAL_PRESETS`, `POST_FX_PRESETS`, `buildModFromPack`, `validateModPack`, `CUSTOM_MODS_STORAGE_KEY`, `ENABLED_MODS_STORAGE_KEY`, `loadSavedCustomMods`, `saveCustomMods`, `loadEnabledModIds`, `saveEnabledModIds`
- **Registry:** `registerMod`, `unregisterMod`, `getRegisteredMods`, `clearRegisteredMods`, `composeMods`
- **Runtime Scripting:** `createModScriptHost`, `MOD_API_REFERENCE`, `MOD_SCRIPT_TEMPLATES`, `BLANK_SCRIPT_TEMPLATE`, `USER_SCRIPTS_STORAGE_KEY`, `loadUserScripts`, `saveUserScripts`

### Built-in Scene Prop Types

`locker`, `cabinet` (`variant: 'single' | 'double'`), `bed`, `chest`, `ladder`, `door`, `metricWall`, `tableWithItem`.

### `GameMod` Interface (All Lifecycle Hooks)

```ts
export interface GameMod {
  id: string;
  name?: string;
  version?: string;
  description?: string;
  author?: string;
  priority?: number; // Lower loads/runs first (default: 0)
  enabled?: boolean; // Default: true
  config?: ModConfigOverrides;
  includeArena?: boolean;
  sceneLayout?: readonly ScenePropDescriptor[];
  extendScene?: (ctx: ModSceneContext) => void;
  createSystems?: (defaults: ControllerSystems) => Partial<ControllerSystems>;
  createEnemyMesh?: (scene: THREE.Scene, config: ResolvedWorldConfig) => EnemyMeshHandle;
  createEnemyAI?: (
    colliders: ColliderBox[],
    defaults: SimpleEnemyAIOptions,
    ctx: { doors: SceneDoor[]; mesh: EnemyMeshHandle; config: ResolvedWorldConfig },
  ) => EnemyAIController;
  extraAIs?: readonly CustomEnemyBlueprint[];
  onInit?: (ctx: ModRuntimeContext) => void | (() => void);
  onBeforeUpdate?: (dt: number, ctx: ModRuntimeContext) => void;
  onAfterUpdate?: (dt: number, state: ControllerState, ctx: ModRuntimeContext) => void;
  /** Return true to intercept and skip default interaction routing for this trigger. */
  onInteract?: (trigger: InteractTrigger, ctx: ModRuntimeContext) => boolean | void;
  onStateChange?: (state: ControllerState, ctx: ModRuntimeContext) => void;
  onAiUpdate?: (snapshot: EnemyAISnapshot, dt: number, ctx: ModRuntimeContext) => void;
  onNoise?: (
    x: number,
    z: number,
    options: EnemyNoiseOptions | undefined,
    heard: boolean,
    ctx: ModRuntimeContext,
  ) => void;
  onItemImpact?: (event: DropImpactEvent, ctx: ModRuntimeContext) => void;
  onBeforeRender?: (dt: number, ctx: ModRuntimeContext) => void;
  onAfterRender?: (dt: number, ctx: ModRuntimeContext) => void;
  onDispose?: (ctx: ModRuntimeContext) => void;
}
```

### `ModSceneContext` & `ScenePropBuildEnv`

```ts
export interface ScenePropBuildEnv {
  scene: THREE.Scene;
  maxAnisotropy: number;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  colliders: ColliderBox[];
  vaultWalls: VaultWall[];
  lockers: HidingLocker[];
  cabinets: HidingCabinet[];
  beds: HidingBed[];
  chests: HidingChest[];
  ladders: ClimbLadder[];
  doors: SceneDoor[];
  pickups: PickupItem[];
}

export interface ModSceneContext extends ControllerSceneRefs {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  maxAnisotropy: number;
  track: ResourceTracker;
  materials: SharedSceneMaterials;
  spawnProp: (descriptor: ScenePropDescriptor) => void;
  config?: ResolvedWorldConfig;
  events?: ModEventBus;
  services?: Map<string, unknown>;
}
```

### `registerSimpleBoxProp` Descriptor

```ts
export interface SimpleBoxPropDescriptor {
  type: string;
  cx: number;
  cy?: number; // Defaults to sy * 0.5
  cz: number;
  sx: number;
  sy: number;
  sz: number;
  color?: number;
  roughness?: number;
  metalness?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  collisionMask?: ColliderBox['collisionMask'];
  [key: string]: unknown;
}
```

---

## 11. Raw `api.ctx` & Engine TypeScript Interfaces

### `ControllerState`

```ts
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
  canDoorOpen: boolean;
  canDoorClose: boolean;
  isDoorAnimating: boolean;
  isSquinting: boolean;
}
```

### `PlayerMotionState` (`api.ctx.state`)

```ts
export interface PlayerMotionState {
  posX: number; feetY: number; posZ: number;
  velX: number; velY: number; velZ: number;
  isGrounded: boolean;
  yaw: number; pitch: number;
  wantCrouch: boolean; isCrouchBlocked: boolean;
  wantSquint: boolean; squintAlpha: number;
  currentHeight: number; currentEyeHeight: number;
  stepSmoothOffset: number; currentFov: number;
  bobPhase: number; idleBreathPhase: number;
  bobOffset: number; bobOffsetX: number; bobRoll: number; bobPitch: number;
  limpYaw: number; limpSide: number; limpStepVar: number;
  limpTimer: number; limpDuration: number; limpPrevCycle: number;
  landingDip: number; landingDipTarget: number;
  landingPitch: number; landingPitchTarget: number;
  landingRoll: number; landingRollTarget: number;
  airPitch: number; strafeRoll: number;
  turnRoll: number; turnRollTarget: number;
  landingRecoveryTimer: number;
  fallPeakY: number; fallVarScale: number; fallRollBias: number; fallAirSwayPhase: number;
  isChased: boolean;
}
```

### `ControllerSystems` (`api.ctx.systems`)

```ts
export interface ControllerSystems {
  vault: VaultHandler;
  stun: StunHandler;
  locker: LockerHandler;
  cabinet: CabinetHandler;
  bed: BedHandler;
  chest: ChestHandler;
  ladder: LadderHandler;
  door: DoorHandler;
  pickup: PickupHandler;
}
```

### `DropImpactEvent` (`item:impact`)

```ts
export interface DropImpactEvent {
  x: number;
  y: number;
  z: number;
  speed: number;
  kind: 'surface' | 'wall';
}
```

### AI Types

```ts
export type EnemyAIState = 'disabled' | 'patrol' | 'search' | 'chase';
export type SoundEventKind = 'item_drop' | 'item_wall' | 'door' | 'footstep' | 'custom';

export interface EnemyNoiseOptions {
  y?: number;
  radius?: number;
  loudness?: number;
  kind?: SoundEventKind;
}

export interface EnemyWaypoint {
  readonly x: number;
  readonly z: number;
  readonly pause?: number;
}

export interface EnemyAIPlayerTarget {
  posX: number;
  feetY: number;
  posZ: number;
  isCrouched: boolean;
  isHidden: boolean;
  lookYaw?: number;
}

export interface EnemyAISnapshot {
  enabled: boolean;
  state: EnemyAIState;
  x: number; y: number; z: number;
  yaw: number; gazeYaw: number;
  eyeYawOffset: number; eyePitch: number;
  eyeBlink: number; eyeFocus: number;
  eyeAwareness?: number;
  isSpotStaring?: boolean;
  sawPlayerHide?: boolean;
  canAttack: boolean;
  ghostMode: boolean;
  distanceToPlayer: number;
  id?: string;
  frozen?: boolean;
  enrageFactor?: number;
  traits?: readonly string[];
}

export interface EnemyAIConfig {
  patrolSpeed: number; searchSpeed: number; chaseSpeed: number;
  turnRatePatrol: number; turnRateSearch: number; turnRateChase: number;
  sightRangeStand: number; sightRangeCrouch: number;
  senseRangeStand: number; senseRangeCrouch: number;
  hearingMultiplier: number;
  fovHalfAngleRad: number; cosHalfFov: number; maxEyeYawRad: number;
  eyeHeight: number;
  chaseStopDistance: number; canAttackDistance: number;
  searchDuration: number; searchSweepRadius: number; searchSubSpots: number;
  loseSightGrace: number; unreachableGiveUpTime: number; unreachableIgnoreCooldown: number;
  radius: number; radiusSq: number; height: number; stepClearance: number;
  arenaMin: number; arenaMax: number;
  navCellSize: number; navAgentMargin: number;
  navRepathChase: number; navRepathSearch: number; navRepathPatrol: number;
  doorOpenRange: number; autoOpenDoors: boolean;
}

export interface EnemyAIController {
  getId(): string;
  getLabel(): string | undefined;
  getState(): EnemyAIState;
  getPosition(): { x: number; y: number; z: number; yaw: number };
  getRadius(): number;
  getHeight(): number;
  getConfig(): Readonly<EnemyAIConfig>;
  getTraits(): Readonly<EnemyTraits>;
  getWaypoints?(): readonly EnemyWaypoint[];
  isEnabled(): boolean;
  isGhostMode(): boolean;
  isIntangible(): boolean;
  setEnabled(enabled: boolean): void;
  toggle(): boolean;
  setGhostMode(ghost: boolean): void;
  toggleGhostMode(): boolean;
  setFovCulled(culled: boolean): void;
  alertToNoise(x: number, z: number, options?: EnemyNoiseOptions): boolean;
  update(dt: number, player: EnemyAIPlayerTarget): EnemyAISnapshot;
  applyConfig?(overrides: Omit<Partial<SimpleEnemyAIOptions>, 'mesh' | 'doors'>): void;
  forceState?(next: EnemyAIState): void;
  setTraits?(traits: EnemyTraits): void;
  setSpawnPosition?(x: number, z: number, yaw?: number): void;
  resetToSpawn?(keepEnabledState?: boolean): void;
  syncPose?(x: number, y: number, z: number, yaw: number): void;
  finishHidingCheck?(x: number, y: number, z: number, yaw: number): void;
}
```

### `EnemyMeshHandle` (`api.ctx.enemyMesh`)

```ts
export type EnemyVisualMood = 'idle' | 'patrol' | 'search' | 'chase';

export interface EnemyMeshHandle {
  root: THREE.Group;
  setPose: (
    x: number, y: number, z: number, yaw: number,
    mood: EnemyVisualMood,
    eyeYawOffset?: number, eyePitch?: number, eyeBlink?: number,
    eyeFocus?: number, eyeAwareness?: number, eyeSpotShock?: number,
    eyeConvergence?: number, eyeTired?: number, eyeCanAttack?: boolean,
  ) => void;
  setAttackSwing?: (
    elapsedSec: number,
    side?: number,
    variant?: 'sideswing' | 'overhead' | 'uppercut' | 'rush',
  ) => void;
  setPullReach?: (progress: number) => void;
  setPronePeek?: (progress: number) => void;
  setFovRays: (dists: ArrayLike<number>) => void;
  setVisible: (visible: boolean) => void;
  setFovVisible: (visible: boolean) => void;
  dispose: () => void;
}
```

### Scene Object Types (`api.ctx.refs`)

```ts
export interface ColliderBox {
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
  disabled?: boolean;
  collisionMask?: 'all' | 'player' | 'item';
}

export interface VaultWall {
  minX: number; maxX: number; minZ: number; maxZ: number;
  topY: number; centerX: number; meshes: THREE.Object3D[];
}

export interface HidingLocker {
  centerX: number; centerZ: number; outX: number; outZ: number;
  intoYaw: number; outYaw: number; floorY: number;
  frontAnchorDist: number; insideDist: number;
  doorPivot: THREE.Object3D; interactMeshes: THREE.Object3D[];
  doorCollider: ColliderBox;
}

export interface HidingCabinet {
  variant: 'single' | 'double';
  centerX: number; centerZ: number; outX: number; outZ: number;
  intoYaw: number; outYaw: number; floorY: number;
  frontAnchorDist: number; insideDist: number;
  leftDoorPivot: THREE.Object3D; rightDoorPivot: THREE.Object3D | null;
  interactMeshes: THREE.Object3D[]; doorCollider: ColliderBox;
}

export interface HidingBed {
  centerX: number; centerZ: number; sideX: number; sideZ: number;
  fwdX: number; fwdZ: number; rotY: number;
  halfW: number; halfL: number; floorY: number; frontOffset: number;
  interactMeshes: THREE.Object3D[];
}

export interface HidingChest {
  centerX: number; centerZ: number; sideX: number; sideZ: number;
  outX: number; outZ: number; intoYaw: number; outYaw: number;
  halfW: number; halfD: number; floorY: number;
  insideFloorY: number; boxTopY: number; frontAnchorDist: number;
  lidPivot: THREE.Object3D; interactMeshes: THREE.Object3D[];
  lidCollider: ColliderBox;
}

export interface ClimbLadder {
  bottomX: number; bottomZ: number; bottomY: number;
  climbX: number; climbZ: number;
  topX: number; topZ: number; topY: number;
  outX: number; outZ: number; intoYaw: number;
  interactMeshes: THREE.Object3D[];
}

export interface SceneDoor {
  centerX: number; centerZ: number; fwdX: number; fwdZ: number;
  doorPivot: THREE.Object3D; handlePivot: THREE.Object3D;
  openAngle: number; isOpen: boolean; isAnimating: boolean;
  isOpeningAnim: boolean; animTime: number;
  fromAngle: number; toAngle: number;
  closedCollider: ColliderBox; openPosCollider: ColliderBox; openNegCollider: ColliderBox;
  pendingCollider: ColliderBox | null;
  interactMeshes: THREE.Object3D[];
}

export interface PickupItem {
  id: string; label: string;
  centerX: number; centerY: number; centerZ: number;
  halfWidth?: number; halfHeight?: number; halfDepth?: number; radius?: number;
  spawnX?: number; spawnY?: number; spawnZ?: number; spawnYaw?: number;
  mesh: THREE.Object3D; hitMesh: THREE.Object3D; interactMeshes: THREE.Object3D[];
  glow?: { update: (dt: number, elapsed: number, isHeld: boolean, isTargeted: boolean) => void };
  isHeld?: boolean;
}
```

---

## 12. Minimal Copy-Paste Boilerplates

### A. Custom Interactive UI (JS Mod)

```js
api.hud.addStyle(`
  .my-mod-panel {
    position: fixed;
    top: 16px;
    left: 16px;
    pointer-events: auto;
    padding: 10px 14px;
    border-radius: 8px;
    background: rgba(15, 23, 42, 0.85);
    color: #e2e8f0;
    font: 12px/1.4 monospace;
    border: 1px solid rgba(148, 163, 184, 0.35);
  }
`);

const root = api.hud.mount(`
  <div class="my-mod-panel">
    <div id="my-mod-readout">Ready</div>
    <button id="my-mod-btn" type="button">Ping</button>
  </div>
`);

const readout = root.querySelector('#my-mod-readout');
root.querySelector('#my-mod-btn').addEventListener('click', () => {
  api.hud.notify('Button clicked');
});

api.keys.onKey('KeyU', () => {
  api.hud.releasePointer();
});

api.loop.onTick(() => {
  const p = api.player.getPose();
  readout.textContent = `X:${p.posX.toFixed(1)} Y:${p.feetY.toFixed(1)} Z:${p.posZ.toFixed(1)}`;
});
```

### B. Hotkey + Event Hook (JS Mod)

```js
api.events.on('ai:stateChange', ({ prev, next }) => {
  api.log(`AI: ${prev} -> ${next}`);
});

api.keys.onKey('KeyK', () => {
  const count = api.store.get('presses', 0) + 1;
  api.store.set('presses', count);
  api.hud.notify(`Pressed K (${count})`);
});

api.onCleanup(() => {
  api.log('Mod stopped cleanly.');
});
```

### C. Minimal JSON Mod Pack

```json
{
  "id": "my-custom-pack",
  "name": "My Custom Pack",
  "description": "Custom atmosphere and AI setup.",
  "category": "Custom",
  "config": {
    "lighting": {
      "fogMode": "exp2",
      "fogDensity": 0.045
    }
  },
  "extraAIs": [
    {
      "id": "my-extra-ai",
      "name": "Watcher",
      "preset": "blindListener",
      "spawn": { "x": 6, "z": -6 }
    }
  ]
}
```

### D. TypeScript `GameMod` with Custom Prop & Interaction Hook

```ts
import { defineMod, registerSimpleBoxProp } from './engine/modding';

registerSimpleBoxProp('customBlock');

export const myMod = defineMod({
  id: 'my-ts-mod',
  name: 'My TS Mod',
  priority: 10,
  extendScene(ctx) {
    ctx.spawnProp({ type: 'customBlock', cx: 2, cz: 2, sx: 1, sy: 1, sz: 1, color: 0x64748b });
  },
  onInteract(trigger, ctx) {
    // Return true to override default interaction routing
    return false;
  },
  onInit(ctx) {
    const off = ctx.events?.on('item:impact', (ev) => {
      console.log('Impact', ev.kind, ev.speed);
    });
    return () => off?.();
  },
});
```

### E. High-Level UI Panel + Live AI Spawn (JS Mod)

```js
const panel = api.ui.panel({
  title: 'Arena Tools',
  anchor: 'bottom-left',
  closable: true,
  releasePointerOnOpen: true,
});

const dist = panel.stat('Nearest AI', '--');
panel.slider('FOV', { min: 45, max: 110, value: 75, suffix: '°', onChange: (v) => api.player.setFov(v) });
panel.toggle('AI ESP', false, (on) => api.hud.setEsp(on));
panel.row((r) => {
  r.button('Spawn AI', () => api.ai.spawn({ preset: 'blindListener', name: 'Watcher', x: 5, z: -5 }), { variant: 'primary' });
  r.button('Main Menu', () => api.menu.show());
});

api.keys.onKey('KeyU', () => {
  if (panel.toggleOpen()) api.hud.releasePointer();
});

api.loop.onTick(() => {
  const ai = api.ai.getNearest();
  dist.set(ai ? `${ai.dist.toFixed(1)}m` : '--');
});
```

### F. Custom Map Registration & Load (JS Mod)

```js
api.maps.register({
  id: 'my-room',
  name: 'My Room',
  includeArena: false,
  includeDefaultProps: false,
  floorSize: 20,
  ceilingHeight: 3.6,
  playerSpawn: { posX: 0, feetY: 0, posZ: 6, yaw: 0 },
  blocks: [
    { cx: 0, cy: 1.8, cz: -8, sx: 16, sy: 3.6, sz: 0.6, material: 'wall' },
    { cx: 0, cy: 1.8, cz: 8, sx: 16, sy: 3.6, sz: 0.6, material: 'wall' },
    { cx: -8, cy: 1.8, cz: 0, sx: 0.6, sy: 3.6, sz: 16, material: 'wall' },
    { cx: 8, cy: 1.8, cz: 0, sx: 0.6, sy: 3.6, sz: 16, material: 'wall' },
  ],
  lights: [{ x: 0, y: 3.0, z: 0, color: 0xffd29d, intensity: 12, distance: 18 }],
});
api.maps.load('my-room'); // Reloads into the new map
```

---

## 13. Trait Behavior Notes & Current Limitations

### Audited AI Trait Behavior
- **`blind` & `bloodhound`/`senseRadius`:** Blind AIs still run proximity sense detection (`senseRangeStand` / `senseRangeCrouch`) and can attack while in `search` (or in `patrol` if colliding directly with the player), instead of requiring `chase` state or visual lock.
- **`stalkerFreeze`:** Tracks live player movement delta rather than only visual-lock updates, and only freezes while actively hunting or visible so it never locks permanently before seeing the player.
- **`farSightOnly`:** No longer blocks close-range `senseRadius` detection.
- **`ghostWalk`:** Treated as intangible (`isIntangible() === true`) and phases through closed doors during collision resolution.
- **`mirrorGaze`:** Only runs outside active `chase` so it doesn't overwrite chase facing yaw.
- **`stalkFromBehind`:** Applies `backstabMult` during `search` as well as `chase`.
- **`Ghost Mode` & `Disabled`:** Always prevent attacks (`canAttack === false`).

### Current Limitations
- **No sandbox on JS mods:** Scripts execute with `new Function('api', 'THREE', code)` in the page context and have full browser/DOM/Three.js access. Only run scripts you trust.
- **No built-in asset loader helper:** There is no dedicated `api.assets.loadGLTF` / audio helper yet; use Three.js loaders or standard Web APIs (`fetch`, `AudioContext`, `HTMLAudioElement`, `<canvas>`) directly inside JS mods.
- **Map switching reloads the engine:** Calling `api.maps.load(...)` cleanly rebuilds the Three.js scene, colliders, lighting, and AIs for the new map (avoid calling `api.maps.load` unconditionally at script startup without checking `api.maps.getCurrentId() !== targetId`).
- **`api.store` lifetime:** Per-script store values live in memory across script stop/re-run until the page reloads. Use `localStorage` directly if you want custom cross-reload persistence.
- **Default AI distance discrepancy:** `DEFAULT_AI_CONFIG` in `src/engine/modding/config.ts` sets `chaseStopDistance: 0.85` and `canAttackDistance: 1.0`, whereas calling `resolveEnemyAIConfig()` directly without those fields falls back to `0.62` and `0.7`.
