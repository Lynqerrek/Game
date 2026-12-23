import { DEFAULT_KEYBINDINGS, KeybindingsConfig } from '../config';
import { GamepadInputHandler } from './gamepad';

export type InteractTrigger = 'space' | 'e' | 'f' | 'w' | 'r';

export interface InputCallbacks {
  canToggleCrouch: () => boolean;
  onToggleCrouch: () => void;
  canInteract: () => boolean;
  // Note: KeyE / KeyF / Space handle actions; KeyR handles hiding; KeyW exits hiding spots.
  onInteract: (trigger: InteractTrigger) => void;
  canLook: () => boolean;
  onLookDelta: (dx: number, dy: number) => void;
  canDrop?: () => boolean;
  onDrop?: () => void;
  canUseItem?: () => boolean;
  onUseItem?: () => void;
}

export class ControllerInputHandler {
  public readonly keys = new Set<string>();
  public isPointerLocked = false;
  public isLeftMouseDown = false;
  public isRightMouseDown = false;
  public isUsingGamepad = false;
  public get moveX(): number {
    return this.gamepad.moveX;
  }
  public get moveZ(): number {
    return this.gamepad.moveZ;
  }
  public get isGamepadSquinting(): boolean {
    return this.gamepad.isSquinting;
  }
  public get isGamepadUsingItem(): boolean {
    return this.gamepad.isUsingItem;
  }

  private readonly domElement: HTMLElement;
  private readonly callbacks: InputCallbacks;
  private readonly gamepad: GamepadInputHandler;
  private bindings: KeybindingsConfig;
  private isDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private dragMoved = false;
  private activePointerId: number | null = null;

  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundBlur: () => void;
  private readonly boundVisibilityChange: () => void;
  private readonly boundMouseMove: (e: MouseEvent) => void;
  private readonly boundMouseDown: (e: MouseEvent) => void;
  private readonly boundMouseUp: (e: MouseEvent) => void;
  private readonly boundPointerDown: (e: PointerEvent) => void;
  private readonly boundPointerMove: (e: PointerEvent) => void;
  private readonly boundPointerUp: (e: PointerEvent) => void;
  private readonly boundPointerCancel: (e: PointerEvent) => void;
  private readonly boundContextMenu: (e: Event) => void;
  private readonly boundPointerLockChange: () => void;

  constructor(
    domElement: HTMLElement,
    callbacks: InputCallbacks,
    bindings: Partial<KeybindingsConfig> = {},
  ) {
    this.domElement = domElement;
    this.callbacks = callbacks;
    this.gamepad = new GamepadInputHandler(callbacks);
    this.bindings = { ...DEFAULT_KEYBINDINGS, ...bindings };

    this.boundKeyDown = this.onKeyDown.bind(this);
    this.boundKeyUp = this.onKeyUp.bind(this);
    this.boundBlur = this.onBlur.bind(this);
    this.boundVisibilityChange = () => {
      if (document.visibilityState === 'hidden') this.onBlur();
    };
    this.boundMouseMove = this.onMouseMove.bind(this);
    this.boundMouseDown = this.onMouseDown.bind(this);
    this.boundMouseUp = this.onMouseUp.bind(this);
    this.boundPointerDown = this.onPointerDown.bind(this);
    this.boundPointerMove = this.onPointerMove.bind(this);
    this.boundPointerUp = this.onPointerUp.bind(this);
    this.boundPointerCancel = this.onPointerCancel.bind(this);
    this.boundContextMenu = (e: Event) => e.preventDefault();
    this.boundPointerLockChange = this.onPointerLockChange.bind(this);

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('blur', this.boundBlur);
    document.addEventListener('visibilitychange', this.boundVisibilityChange);
    document.addEventListener('mousemove', this.boundMouseMove);
    document.addEventListener('mousedown', this.boundMouseDown);
    window.addEventListener('mouseup', this.boundMouseUp);
    document.addEventListener('pointerlockchange', this.boundPointerLockChange);
    this.domElement.addEventListener('pointerdown', this.boundPointerDown);
    this.domElement.addEventListener('contextmenu', this.boundContextMenu);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerCancel);
  }

  public setKeybindings(bindings: Partial<KeybindingsConfig>): void {
    this.bindings = { ...this.bindings, ...bindings };
  }

  public getKeybindings(): Readonly<KeybindingsConfig> {
    return this.bindings;
  }

  public requestPointerLock(): void {
    try {
      const p = this.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Drag fallback stays active
    }
  }

  public dispose(): void {
    this.onBlur();
    if (document.pointerLockElement === this.domElement) {
      document.exitPointerLock();
    }
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('blur', this.boundBlur);
    document.removeEventListener('visibilitychange', this.boundVisibilityChange);
    document.removeEventListener('mousemove', this.boundMouseMove);
    document.removeEventListener('mousedown', this.boundMouseDown);
    window.removeEventListener('mouseup', this.boundMouseUp);
    document.removeEventListener('pointerlockchange', this.boundPointerLockChange);
    this.domElement.removeEventListener('pointerdown', this.boundPointerDown);
    this.domElement.removeEventListener('contextmenu', this.boundContextMenu);
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerCancel);
  }

  public poll(dt: number): void {
    this.gamepad.poll(dt);
    if (this.gamepad.hadActivity) {
      this.isUsingGamepad = true;
    }
  }

  private onBlur(): void {
    this.keys.clear();
    this.isLeftMouseDown = false;
    this.isRightMouseDown = false;
    this.isDragging = false;
    this.activePointerId = null;
    this.gamepad.reset();
  }

  private onPointerLockChange(): void {
    this.isPointerLocked = document.pointerLockElement === this.domElement;
    if (this.isPointerLocked) {
      this.isDragging = false;
      this.activePointerId = null;
    } else {
      this.isLeftMouseDown = false;
    }
  }

  private resolveInteractTrigger(code: string): InteractTrigger | null {
    const b = this.bindings;
    if (b.interactE.includes(code)) return 'e';
    if (b.interactF.includes(code)) return 'f';
    if (b.exitHideExtra.includes(code)) return 'w';
    if (b.hide.includes(code)) return 'r';
    if (b.interactPrimary.includes(code)) return 'space';
    return null;
  }

  private onKeyDown(e: KeyboardEvent): void {
    this.isUsingGamepad = false;
    this.keys.add(e.code);
    if (
      this.bindings.crouch.includes(e.code) &&
      !e.repeat &&
      this.callbacks.canToggleCrouch()
    ) {
      this.callbacks.onToggleCrouch();
    }
    const trigger = !e.repeat ? this.resolveInteractTrigger(e.code) : null;
    if (trigger && this.callbacks.canInteract()) {
      if (trigger === 'space' && e.code === 'Space') e.preventDefault();
      this.callbacks.onInteract(trigger);
    }
    if (this.bindings.drop.includes(e.code) && !e.repeat && this.callbacks.canDrop?.()) {
      this.callbacks.onDrop?.();
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private onMouseMove(e: MouseEvent): void {
    if (!this.isPointerLocked || !this.callbacks.canLook()) return;
    if (e.movementX !== 0 || e.movementY !== 0) {
      this.isUsingGamepad = false;
    }
    this.callbacks.onLookDelta(e.movementX, e.movementY);
  }

  private onMouseDown(e: MouseEvent): void {
    const insideCanvas =
      typeof Node !== 'undefined' && e.target instanceof Node
        ? this.domElement.contains(e.target)
        : e.target === this.domElement;
    if (!this.isPointerLocked && !insideCanvas) return;
    if (
      !this.isPointerLocked &&
      typeof Element !== 'undefined' &&
      e.target instanceof Element &&
      e.target.closest('button')
    ) {
      return;
    }

    this.isUsingGamepad = false;
    if (e.button === 2) {
      this.isRightMouseDown = true;
      return;
    }
    if (e.button !== 0) return;
    // Use mousedown (not pointerdown) so left-click fires even while right-click zoom is already held.
    if (this.isPointerLocked || this.isRightMouseDown) {
      this.isLeftMouseDown = true;
      if (this.callbacks.canUseItem?.()) {
        this.callbacks.onUseItem?.();
      }
    }
  }

  private onMouseUp(e: MouseEvent): void {
    if (e.button === 0) {
      this.isLeftMouseDown = false;
    } else if (e.button === 2) {
      this.isRightMouseDown = false;
    }
  }

  private onPointerDown(e: PointerEvent): void {
    this.isUsingGamepad = false;
    if (e.button !== 0 || this.isPointerLocked || this.isRightMouseDown) return;
    this.isDragging = true;
    this.activePointerId = e.pointerId;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    this.dragMoved = false;
  }

  private onPointerMove(e: PointerEvent): void {
    if (
      this.isPointerLocked ||
      !this.isDragging ||
      e.pointerId !== this.activePointerId ||
      !this.callbacks.canLook()
    ) {
      return;
    }
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) this.dragMoved = true;

    this.callbacks.onLookDelta(dx, dy);

    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
  }

  private onPointerUp(e: PointerEvent): void {
    if (e.pointerId !== this.activePointerId) return;
    const wasClick = !this.dragMoved;
    this.isDragging = false;
    this.activePointerId = null;
    if (wasClick && !this.isPointerLocked) {
      if (this.callbacks.canUseItem?.()) {
        this.callbacks.onUseItem?.();
      }
      this.requestPointerLock();
    }
  }

  private onPointerCancel(e: PointerEvent): void {
    this.isLeftMouseDown = false;
    this.isRightMouseDown = false;
    if (e.pointerId === this.activePointerId || this.activePointerId === null) {
      this.isDragging = false;
      this.activePointerId = null;
      this.dragMoved = false;
    }
  }
}
