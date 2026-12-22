import type { InteractTrigger } from './input';

export interface GamepadCallbacks {
  canToggleCrouch: () => boolean;
  onToggleCrouch: () => void;
  canInteract: () => boolean;
  onInteract: (trigger: InteractTrigger) => void;
  canLook: () => boolean;
  onLookDelta: (dx: number, dy: number) => void;
  canDrop?: () => boolean;
  onDrop?: () => void;
  canUseItem?: () => boolean;
  onUseItem?: () => void;
}

const STICK_DEADZONE = 0.15;
const TRIGGER_SQUINT_THRESHOLD = 0.35;
const TRIGGER_ACTION_THRESHOLD = 0.5;
const LOOK_SPEED_PX_PER_SEC = 1150; // ~185 deg/s horizontal with MOUSE_SENS (0.0028)
const LOOK_VERTICAL_SCALE = 0.78;
const LOOK_RESPONSE_EXP = 1.45;

// Standard W3C Gamepad button indices
const BTN_A = 0; // Cross: primary action (space)
const BTN_B = 1; // Circle: toggle crouch
const BTN_X = 2; // Square: interact / pickup / door (f)
const BTN_Y = 3; // Triangle: hide / exit hiding (r)
const BTN_LB = 4; // L1: drop held item
const BTN_RB = 5; // R1: drop held item
const BTN_LT = 6; // L2: hold to squint / zoom
const BTN_RT = 7; // R2: hold to use held item (pepper spray)
const BTN_L3 = 10; // Left stick click: toggle crouch
const BTN_DPAD_UP = 12;
const BTN_DPAD_DOWN = 13;
const BTN_DPAD_LEFT = 14;
const BTN_DPAD_RIGHT = 15;

// Deliberately NO bindings for AI Toggle (KeyK) or Ghost Toggle (KeyG).

const TRACKED_BUTTONS = [
  BTN_A,
  BTN_B,
  BTN_X,
  BTN_Y,
  BTN_LB,
  BTN_RB,
  BTN_LT,
  BTN_RT,
  BTN_L3,
  BTN_DPAD_UP,
  BTN_DPAD_DOWN,
  BTN_DPAD_LEFT,
  BTN_DPAD_RIGHT,
] as const;

function sanitizeAxis(v: number | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

function readButtonValue(pad: Gamepad, index: number): number {
  const btn = pad.buttons[index];
  if (!btn) return 0;
  const val = btn.value;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  return btn.pressed ? 1 : 0;
}

function isButtonDown(pad: Gamepad, index: number, threshold = 0.5): boolean {
  const btn = pad.buttons[index];
  if (!btn) return false;
  if (index === BTN_LT || index === BTN_RT) {
    return readButtonValue(pad, index) >= threshold;
  }
  return btn.pressed || readButtonValue(pad, index) >= threshold;
}

function getActiveGamepad(): Gamepad | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null;
  }
  const pads = navigator.getGamepads();
  if (!pads) return null;
  let fallback: Gamepad | null = null;
  for (let i = 0; i < pads.length; i++) {
    const pad = pads[i];
    if (!pad || !pad.connected) continue;
    if (pad.mapping === 'standard') return pad;
    if (!fallback) fallback = pad;
  }
  return fallback;
}

function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone: number,
  out: { x: number; y: number },
): number {
  const mag = Math.hypot(rawX, rawY);
  if (mag <= deadzone || !Number.isFinite(mag)) {
    out.x = 0;
    out.y = 0;
    return 0;
  }
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  const inv = scaled / mag;
  out.x = rawX * inv;
  out.y = rawY * inv;
  return scaled;
}

export class GamepadInputHandler {
  public moveX = 0;
  public moveZ = 0;
  public isSquinting = false;
  public isUsingItem = false;
  public hadActivity = false;

  private readonly callbacks: GamepadCallbacks;
  private readonly prevButtons = new Uint8Array(16);
  private readonly stickTmp = { x: 0, y: 0 };
  private activePadIndex = -1;
  private initializedForPad = false;

  constructor(callbacks: GamepadCallbacks) {
    this.callbacks = callbacks;
  }

  public reset(): void {
    this.moveX = 0;
    this.moveZ = 0;
    this.isSquinting = false;
    this.isUsingItem = false;
    this.hadActivity = false;
    this.prevButtons.fill(0);
    this.initializedForPad = false;
    this.activePadIndex = -1;
  }

  public poll(dt: number): void {
    this.hadActivity = false;
    const pad = getActiveGamepad();
    if (!pad) {
      if (this.activePadIndex !== -1 || this.moveX !== 0 || this.moveZ !== 0 || this.isSquinting) {
        this.reset();
      }
      return;
    }

    if (pad.index !== this.activePadIndex) {
      this.activePadIndex = pad.index;
      this.initializedForPad = false;
      this.prevButtons.fill(0);
    }

    // Snapshot currently held buttons on first connect frame so we never misfire on plug-in.
    if (!this.initializedForPad) {
      for (let i = 0; i < TRACKED_BUTTONS.length; i++) {
        const idx = TRACKED_BUTTONS[i];
        const threshold =
          idx === BTN_LT
            ? TRIGGER_SQUINT_THRESHOLD
            : idx === BTN_RT
              ? TRIGGER_ACTION_THRESHOLD
              : 0.5;
        this.prevButtons[idx] = isButtonDown(pad, idx, threshold) ? 1 : 0;
      }
      this.initializedForPad = true;
      return;
    }

    // Movement: left stick + D-pad
    const lx = sanitizeAxis(pad.axes[0]);
    const ly = sanitizeAxis(pad.axes[1]);
    applyRadialDeadzone(lx, ly, STICK_DEADZONE, this.stickTmp);

    const dpadX =
      (isButtonDown(pad, BTN_DPAD_RIGHT) ? 1 : 0) - (isButtonDown(pad, BTN_DPAD_LEFT) ? 1 : 0);
    const dpadZ =
      (isButtonDown(pad, BTN_DPAD_UP) ? 1 : 0) - (isButtonDown(pad, BTN_DPAD_DOWN) ? 1 : 0);

    let mx = this.stickTmp.x + dpadX;
    let mz = -this.stickTmp.y + dpadZ;
    const mLenSq = mx * mx + mz * mz;
    if (mLenSq > 1) {
      const inv = 1 / Math.sqrt(mLenSq);
      mx *= inv;
      mz *= inv;
    }
    this.moveX = mx;
    this.moveZ = mz;

    // Look: right stick (routes through onLookDelta so hiding peeks & action look work automatically)
    const rx = sanitizeAxis(pad.axes[2]);
    const ry = sanitizeAxis(pad.axes[3]);
    const rMag = applyRadialDeadzone(rx, ry, STICK_DEADZONE, this.stickTmp);
    if (rMag > 0 && dt > 0 && this.callbacks.canLook()) {
      const curve = Math.pow(rMag, LOOK_RESPONSE_EXP) / rMag;
      const scale = LOOK_SPEED_PX_PER_SEC * dt * curve;
      this.callbacks.onLookDelta(
        this.stickTmp.x * scale,
        this.stickTmp.y * scale * LOOK_VERTICAL_SCALE,
      );
    }

    // Squint / zoom (hold L2 / LT)
    this.isSquinting = isButtonDown(pad, BTN_LT, TRIGGER_SQUINT_THRESHOLD);

    // Edge-triggered actions
    const aNow = isButtonDown(pad, BTN_A);
    const bNow = isButtonDown(pad, BTN_B);
    const xNow = isButtonDown(pad, BTN_X);
    const yNow = isButtonDown(pad, BTN_Y);
    const lbNow = isButtonDown(pad, BTN_LB);
    const rbNow = isButtonDown(pad, BTN_RB);
    const rtNow = isButtonDown(pad, BTN_RT, TRIGGER_ACTION_THRESHOLD);
    const l3Now = isButtonDown(pad, BTN_L3);

    const aPressed = aNow && this.prevButtons[BTN_A] === 0;
    const bPressed = bNow && this.prevButtons[BTN_B] === 0;
    const xPressed = xNow && this.prevButtons[BTN_X] === 0;
    const yPressed = yNow && this.prevButtons[BTN_Y] === 0;
    const lbPressed = lbNow && this.prevButtons[BTN_LB] === 0;
    const rbPressed = rbNow && this.prevButtons[BTN_RB] === 0;
    const rtPressed = rtNow && this.prevButtons[BTN_RT] === 0;
    const l3Pressed = l3Now && this.prevButtons[BTN_L3] === 0;

    if (
      mLenSq > 0 ||
      rMag > 0 ||
      this.isSquinting ||
      aNow ||
      bNow ||
      xNow ||
      yNow ||
      lbNow ||
      rbNow ||
      rtNow ||
      l3Now
    ) {
      this.hadActivity = true;
    }

    this.prevButtons[BTN_A] = aNow ? 1 : 0;
    this.prevButtons[BTN_B] = bNow ? 1 : 0;
    this.prevButtons[BTN_X] = xNow ? 1 : 0;
    this.prevButtons[BTN_Y] = yNow ? 1 : 0;
    this.prevButtons[BTN_LB] = lbNow ? 1 : 0;
    this.prevButtons[BTN_RB] = rbNow ? 1 : 0;
    this.prevButtons[BTN_LT] = this.isSquinting ? 1 : 0;
    this.prevButtons[BTN_RT] = rtNow ? 1 : 0;
    this.prevButtons[BTN_L3] = l3Now ? 1 : 0;
    this.prevButtons[BTN_DPAD_UP] = isButtonDown(pad, BTN_DPAD_UP) ? 1 : 0;
    this.prevButtons[BTN_DPAD_DOWN] = isButtonDown(pad, BTN_DPAD_DOWN) ? 1 : 0;
    this.prevButtons[BTN_DPAD_LEFT] = isButtonDown(pad, BTN_DPAD_LEFT) ? 1 : 0;
    this.prevButtons[BTN_DPAD_RIGHT] = isButtonDown(pad, BTN_DPAD_RIGHT) ? 1 : 0;

    if ((bPressed || l3Pressed) && this.callbacks.canToggleCrouch()) {
      this.callbacks.onToggleCrouch();
    }

    this.isUsingItem = rtNow;

    if (this.callbacks.canInteract()) {
      if (xPressed) {
        this.callbacks.onInteract('f');
      } else if (yPressed) {
        this.callbacks.onInteract('r');
      } else if (aPressed) {
        this.callbacks.onInteract('space');
      }
    }

    if (rtPressed && this.callbacks.canUseItem?.()) {
      this.callbacks.onUseItem?.();
    }

    if ((lbPressed || rbPressed) && this.callbacks.canDrop?.()) {
      this.callbacks.onDrop?.();
    }
  }
}
