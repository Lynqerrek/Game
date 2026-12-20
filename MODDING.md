# Modding Documentation

Everything runs through **one Mod Runner (`M`)** with three tabs: **Runner**, **API Docs**, and **Console**.

Paste or import either a **JavaScript mod (`.js`)** or a **JSON mod pack (`.json`)** into the same editor — format is auto-detected. Press **`Ctrl+Enter`** or click **Run Mod** to activate it.

No premade cheats are bundled. All low-level engine capabilities are exposed so you can build your own mods, cheats, tools, enemies, visuals, and unlimited custom UIs.

---

## 1. JavaScript Mods (Live Runner & Unlimited UI)

Every JS mod receives two arguments automatically:
- `api` — the scoped `ModScriptApi` (auto-cleans up everything when stopped/reloaded)
- `THREE` — the live Three.js module used by the renderer

The same live API is also exposed in browser DevTools at:
- `window.__GAME_MOD_API__`
- `window.__GAME_MOD_BRIDGE__`

If your script returns a function, it is called automatically on stop/reload.

### `api.player`
| Method | Description |
| --- | --- |
| `getPose()` | Returns `{ posX, feetY, posZ, lookYaw, lookPitch, isCrouched }` |
| `getVelocity()` | Returns `{ vx, vy, vz }` |
| `teleport(x, y, z, yaw?)` | Immediately moves the player |
| `setSpeedMultiplier(n)` | Scales movement speed (`0.1` – `10`) |
| `setNoclip(bool)` | Toggles wall phasing / flying (`Space` / `C` vertical) |
| `setNoFallStun(bool)` | Disables hard-landing stun and limp |
| `setGodMode(bool)` | Prevents caught/kill state |
| `setInvisible(bool)` | Prevents AI line-of-sight detection |
| `setSilent(bool)` | Suppresses emitted player/item noise |
| `setFov(deg)` | Sets camera FOV live (`35` – `120`) |
| `setFlags(patch)` / `getFlags()` | Batch-update or read runtime flags (`godMode`, `invisible`, `silent`, `noFallStun`, `noclip`, `speedHack`, `fullbright`, `freezeAIs`, `aiEsp`, `showCoords`, `showMinimap`) |

### `api.ai`
| Method | Description |
| --- | --- |
| `list()` | Returns active AIs: `{ id, label, state, x, y, z, yaw, dist, controller, snapshot }` |
| `getNearest()` | Returns closest AI info or `null` |
| `setState(state, id?)` | Forces `'patrol' \| 'search' \| 'chase'` on one AI or all AIs |
| `setFrozen(bool)` | Pauses/unpauses AI updates |
| `setEnabled(bool)` | Enables/disables AI globally |
| `setGhostMode(bool)` | Toggles AI ghost mode |
| `applyConfig(patch, id?)` | Live-updates `SimpleEnemyAIOptions` (speeds, sight, hearing, traits, waypoints, etc.) |
| `moveTo(x, y, z, yaw?, id?)` | Repositions one or all AIs immediately |
| `resetAll()` | Resets all AIs back to spawn |
| `teleportPlayerToNearest()` | Teleports player near the closest AI |
| `bringAllToPlayer()` | Moves all AIs in front of the player |
| `emitNoise(x, z, opts?)` | Emits noise `{ y?, radius?, loudness?, kind? }` |
| `pingNoiseAtPlayer(loudness?, radius?)` | Emits a sound ping at the player's position |

### `api.world`
| Method | Description |
| --- | --- |
| `setLighting(patch)` | Live-patches `backgroundColor`, `fogMode` (`'exp2' \| 'linear' \| 'none'`), `fogColor`, `fogDensity`, `fogNear`, `fogFar`, `toneMappingExposure`, `hemiSkyColor`, `hemiGroundColor`, `hemiIntensity`, `keyLight`, `rimLight` |
| `setFullbright(bool)` | Toggles fog-free bright lighting mode |
| `setPostFx(patch)` | Live-patches `brightness`, `contrast`, `saturation`, `sepia`, `grayscale`, `hueRotate`, `vignetteOpacity`, `filmGrain`, `scanlines`, `tintColor`, `tintOpacity` |
| `setFlashlight(patch)` | Live-patches camera spotlight (`enabled`, `on`, `keyCode`, `color`, `intensity`, `distance`, `angle`, `penumbra`, `flicker`, `batteryDrain`) |
| `toggleFlashlight()` | Toggles spotlight on/off and returns new boolean state |
| `setConstants(patch)` | Live-patches any key from `CONTROLLER_CONSTANTS` (speeds, gravity, eye heights, durations, ray ranges, FOV, etc.) |
| `spawnBox(spec)` | Spawns a live Three.js box `{ id?, cx, cy?, cz, sx?, sy?, sz?, color?, opacity?, roughness?, metalness?, wireframe?, solid?, castShadow? }`; returns `{ id, mesh, remove }` |
| `clearSpawnedBoxes()` | Removes all boxes spawned by this script |
| `getDoors()` | Returns live `SceneDoor[]` array |
| `getColliders()` | Returns live mutable `ColliderBox[]` array |

### `api.hud` (Including Unlimited Custom UI)
| Method | Description |
| --- | --- |
| `mount(htmlOrNode?)` | Creates and appends a full-screen fixed overlay `<div>` (auto-removed on mod stop). Put **any** HTML, `<canvas>`, `<svg>`, menus, sliders, buttons, or draggable panels inside. Set `pointer-events: auto` on interactive child elements. |
| `addStyle(css)` | Injects a `<style>` tag into `<head>` (auto-removed on mod stop) |
| `releasePointer()` | Exits pointer lock so users can click your custom UI |
| `addOverlay(el)` / `removeOverlay(id)` / `setOverlays(list)` / `clearOverlays()` | Manage declarative HUD overlay elements |
| `setEsp(bool)` / `setMinimap(bool)` / `setCoords(bool)` | Toggle telemetry overlay layers |
| `notify(message, durationMs?)` | Show a temporary toast notification |

### Hooks, Events, State & Raw Access
| Method | Description |
| --- | --- |
| `api.keys.onKey(code, handler)` | Bind a `KeyboardEvent.code` hotkey (auto-unbound on stop; ignores repeat & typing inside inputs) |
| `api.keys.isDown(code)` | Returns whether a key is currently held |
| `api.loop.onTick((dt) => ...)` | Runs every animation frame with clamped `dt` (auto-stopped on unload) |
| `api.events.on(event, fn)` / `once(event, fn)` / `emit(event, payload)` | Subscribe/emit on the engine event bus (auto-unsubscribed on stop) |
| `api.store.get(key, fallback?)` / `set(key, val)` / `delete(key)` | Per-script memory store persisting across hot reloads |
| `api.log(...args)` / `api.warn(...args)` | Writes to the Mod Runner **Console** tab |
| `api.onCleanup(fn)` | Registers custom teardown code when the mod stops/reloads |
| `api.ctx` | Raw `ModRuntimeContext`: `{ scene, camera, viewModelCamera, renderer, state, systems, refs, config, enemyAI, enemyMesh, extraAIs, extraEnemyMeshes, allAIs, events, services, emitNoise, getAiSnapshot, getAllAiSnapshots }` |

### Built-in Event Bus Names (`EngineEventMap`)
- `'mod:ready'` — `undefined`
- `'player:stateChange'` — `ControllerState`
- `'player:hardLanding'` — `{ x, y, z }`
- `'item:impact'` — `DropImpactEvent`
- `'ai:stateChange'` — `{ prev, next, snapshot }`
- `'ai:noise'` — `{ x, z, options?, heard }`
- `'ai:attackRange'` — `{ inRange, distance }`
- Plus any custom string event name!

---

## 2. JSON Mod Packs (`ModPackDescriptor`)

JSON packs are validated strictly by `validateModPack()` (blocks `__proto__`, `constructor`, `prototype`, unknown keys, NaN/Infinity, unsafe image URLs).

```json
{
  "id": "my-pack",
  "name": "My Mod Pack",
  "description": "Optional summary",
  "category": "Custom",
  "config": {
    "constants": {},
    "keybindings": {},
    "lighting": {},
    "spawn": {},
    "hudPrompts": {},
    "ai": {},
    "renderer": {},
    "postFx": {},
    "flashlight": {},
    "cheats": {},
    "overlays": []
  },
  "replaceAI": {
    "id": "custom-main",
    "preset": "stalker",
    "traits": { "blind": true },
    "options": {},
    "waypoints": [{ "x": 0, "z": 0, "pause": 1.0 }],
    "spawn": { "x": 4, "z": -2, "yaw": 0 },
    "showFovCone": false
  },
  "extraAIs": []
}
```

### Valid Categories
`'Replace AI' | 'Extra AI' | 'Visuals' | 'Gameplay' | 'Custom'`

### Valid `config.overlays` Options (Max 64)
- `type`: `'text' | 'badge' | 'bar' | 'box' | 'crosshair' | 'radar' | 'image' | 'button'`
- `anchor`: `'top-left' | 'top-center' | 'top-right' | 'center' | 'bottom-left' | 'bottom-center' | 'bottom-right' | 'custom'`
- `bind`: `'aiState' | 'aiDistance' | 'aiCount' | 'playerPos' | 'playerSpeed' | 'fps' | 'battery' | 'posture' | 'modsCount' | 'flashlight'`
- `template tokens` in `text`: `{state} {dist} {x} {y} {z} {speed} {fps} {battery} {aiCount} {mods} {posture} {flashlight}`
- `action` (buttons): `'pingNoise' | 'toggleFlashlight' | 'toggleNoclip' | 'toggleGodMode' | 'toggleInvisible' | 'toggleFullbright' | 'toggleFreezeAIs' | 'toggleAiEsp' | 'toggleMinimap' | 'teleportSpawn' | 'tpToNearestAi' | 'bringAiHere' | 'forceChase' | 'forceSearch' | 'forcePatrol' | 'resetAIs' | 'toggleGhost' | 'toggleAi' | 'toggleMods'`
- `crosshairShape`: `'dot' | 'plus' | 'circle' | 'diamond' | 'brackets'`
- `visibleWhen`: `'always' | 'chase' | 'search' | 'patrol' | 'hidden' | 'crouched'`
- `imageUrl`: `https://`, `http://`, or local `/path` only
- Numeric fields: `x`, `y`, `offsetX`, `offsetY`, `opacity`, `fontSize`, `width`, `height`, `padding`, `borderRadius`, `barValue`, `barMax`
- String fields: `text`, `color`, `background`, `borderColor`

### `config.keybindings` Keys (arrays of `KeyboardEvent.code`)
`moveForward`, `moveBackward`, `moveLeft`, `moveRight`, `crouch`, `drop`, `interactPrimary`, `interactE`, `interactF`, `hide`, `exitHideExtra`

### `config.hudPrompts` Keys
`pickup`, `vault`, `doorOpen`, `doorClose`, `climb`, `hide`, `exitHide`, `drop`

### `config.spawn` Keys
`posX`, `feetY`, `posZ`, `yaw`, `pitch`

### `config.renderer` Keys
`maxPixelRatio`, `shadowsEnabled`, `pickupGlowEnabled`, `cameraNear`, `cameraFar`, `antialias`

---

## 3. All 24 AI Presets (`AI_PRESETS`)
`stalker`, `blindListener`, `deafSentinel`, `weepingWatcher`, `bloodhound`, `ambusher`, `sprinter`, `ghostWraith`, `paranoidHunter`, `sleepyGuard`, `omniWatcher`, `xrayReaper`, `berserkerBrute`, `shadowCrawler`, `cowardGhost`, `pacifistStalker`, `tinyMenace`, `titanColossus`, `flickerSpecter`, `backstabber`, `trexHunter`, `hyperZigzag`, `sniperPhantom`, `redEyeMirror`

## 4. All 68 AI Trait Flags (`EnemyTraits`)
`blind`, `deaf`, `keenHearing`, `eagleEye`, `tunnelVision`, `shortSighted`, `bloodhound`, `noPeripheral`, `omniVision`, `xrayVision`, `alertOnSight`, `noBlink`, `rapidBlink`, `sleepy`, `lockedEyes`, `wideEyes`, `deadEyes`, `crossEyed`, `hideFov`, `freezeWhenWatched`, `shy`, `ambusher`, `territorial`, `coward`, `pacifist`, `berserker`, `stalkerPace`, `erratic`, `tireless`, `memoryLoss`, `enraged`, `relentless`, `patient`, `impatient`, `paranoid`, `noDoors`, `doorBuster`, `intangible`, `crawler`, `giant`, `shadowForm`, `motionBlind`, `farSightOnly`, `tunnelHearing`, `echoHunter`, `nightVision`, `sixthSense`, `glowingRedEyes`, `twitchyEyes`, `sideEye`, `upwardGaze`, `downwardGaze`, `slowBlink`, `stalkerFreeze`, `sniperChase`, `hitAndRun`, `zigzag`, `lazy`, `hyper`, `mirrorGaze`, `stalkFromBehind`, `leaper`, `doorHunter`, `tinyTerror`, `titan`, `spectral`, `flicker`, `ghostWalk`

### Numeric & Color Trait Fields
- Numeric (`>= 0`): `speedMultiplier`, `sightMultiplier`, `hearingMultiplier`, `senseRadius`, `enrageMaxBonus`, `territorialRadius`, `watchConeRad`, `watchMaxDist`
- Numeric (`> 0`): `scale`, `opacity`
- Colors (`0x000000` – `0xffffff`): `bodyColor`, `searchBodyColor`, `chaseBodyColor`, `eyeColor`, `fovColor`

---

## 5. TypeScript Engine SDK (`src/engine/modding`)

For repo-level TypeScript mods (compiled with the app), import from `src/engine/modding`:
- `registerMod(mod)` / `defineMod(mod)` / `composeMods(...)`
- `registerSceneProp(type, builder)` / `defineProp(type, builder)` / `registerSimpleBoxProp(type)`
- `defineEnemyAI(blueprint)` / `createEnemyAIMod(blueprint)` / `createEnemyAIFromBlueprint(...)`
- `createConstantsMod(id, constants)` / `createAiTunerMod(id, ai)`
- Lifecycle hooks on `GameMod`: `extendScene`, `createSystems`, `createEnemyMesh`, `createEnemyAI`, `onInit`, `onBeforeUpdate`, `onAfterUpdate`, `onInteract` (return `true` to intercept), `onStateChange`, `onAiUpdate`, `onNoise`, `onItemImpact`, `onBeforeRender`, `onAfterRender`, `onDispose`.
