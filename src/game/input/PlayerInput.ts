import { Vector2, type Vector3 } from 'three';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { cameraRelative } from '../camera/IsoCamera';
import { type Button, InputComponent } from './Input';

const STICK_DEADZONE = 0.2;

const KEY_BUTTONS: Record<string, Button> = {
  // No jump for now (Kreso playtest): Space dashes, Shift too.
  Space: 'dash',
  ShiftLeft: 'dash',
  ShiftRight: 'dash',
  KeyE: 'special',
};
const MOUSE_BUTTONS: Record<number, Button> = { 0: 'primary', 2: 'secondary' };
// Standard gamepad mapping: A, B, Y, LT, RT.
const PAD_BUTTONS: Record<number, Button> = { 0: 'dash', 1: 'dash', 3: 'special', 6: 'secondary', 7: 'primary' };

export interface PlayerInputSources {
  /** Element for mouse events (the canvas); keys are read from window. */
  element: HTMLElement;
  /** Current camera yaw in radians, for camera-relative movement. */
  cameraYaw: () => number;
  /** Cursor projected onto the ground at the character's height, or null. */
  cursorGround: () => Vector3 | null;
}

/** KB+M (aim at cursor) and gamepad (right stick aims; else aim follows move). */
export class PlayerInput extends InputComponent {
  private keys = new Set<string>();
  private mouse = new Set<number>();
  private taps = new Set<Button>();
  private usingPad = false;
  /** The click that focuses the page (load, or back from another window) is not an attack. */
  private swallowClick = true;
  private disposers: (() => void)[] = [];

  constructor(private src: PlayerInputSources) {
    super();
  }

  /** The start overlay ate the click or key that dismissed it: drop that press, and let the next click attack. */
  clearStartPress(): void {
    this.taps.clear();
    this.mouse.clear();
    this.swallowClick = false;
  }

  override onAdded(): void {
    const on = <K extends keyof WindowEventMap>(t: EventTarget, type: K, fn: (e: WindowEventMap[K]) => void) => {
      t.addEventListener(type, fn as EventListener);
      this.disposers.push(() => t.removeEventListener(type, fn as EventListener));
    };
    on(window, 'keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      const b = KEY_BUTTONS[e.code];
      if (b) {
        this.taps.add(b);
        e.preventDefault();
      }
      this.usingPad = false;
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => {
      this.swallowClick = true;
      this.keys.clear();
      this.mouse.clear();
    });
    on(this.src.element, 'mousedown', (e) => {
      if (this.swallowClick) {
        this.swallowClick = false;
        return;
      }
      this.mouse.add(e.button);
      const b = MOUSE_BUTTONS[e.button];
      if (b) this.taps.add(b);
      this.usingPad = false;
    });
    on(window, 'mouseup', (e) => this.mouse.delete(e.button));
    on(this.src.element, 'mousemove', () => (this.usingPad = false));
    on(this.src.element, 'contextmenu', (e) => e.preventDefault());
  }

  override onRemoved(): void {
    for (const d of this.disposers) d();
    this.disposers = [];
  }

  override update(): void {
    const dz = STICK_DEADZONE;
    const yaw = this.src.cameraYaw();
    const held = new Set<Button>();
    for (const code of this.keys) {
      const b = KEY_BUTTONS[code];
      if (b) held.add(b);
    }
    for (const m of this.mouse) {
      const b = MOUSE_BUTTONS[m];
      if (b) held.add(b);
    }

    // Keyboard move, screen-space (y = up on screen).
    const k = this.keys;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let my = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let aimStick: Vector2 | null = null;

    const pad = firstPad();
    if (pad) {
      pad.buttons.forEach((btn, i) => {
        const b = PAD_BUTTONS[i];
        if (b && btn.pressed) {
          held.add(b);
          this.usingPad = true;
        }
      });
      const lx = pad.axes[0] ?? 0;
      const ly = -(pad.axes[1] ?? 0);
      if (Math.hypot(lx, ly) > dz) {
        mx = lx;
        my = ly;
        this.usingPad = true;
      }
      const rx = pad.axes[2] ?? 0;
      const ry = -(pad.axes[3] ?? 0);
      if (Math.hypot(rx, ry) > dz) {
        aimStick = new Vector2(rx, ry);
        this.usingPad = true;
      }
    }

    const move = this.axes.move;
    cameraRelative(mx, my, yaw, move);
    if (move.lengthSq() > 1) move.normalize();

    const aim = this.axes.aim;
    if (aimStick) {
      cameraRelative(aimStick.x, aimStick.y, yaw, aim);
      aim.normalize();
    } else if (this.usingPad) {
      if (move.lengthSq() > 1e-4) aim.copy(move).normalize();
    } else {
      const cursor = this.src.cursorGround();
      const p = this.ch.get(RigidbodyComponent).position;
      if (cursor) {
        const dx = cursor.x - p.x;
        const dzz = cursor.z - p.z;
        if (dx * dx + dzz * dzz > 0.01) aim.set(dx, dzz).normalize();
      }
    }

    this.latch(held, this.taps);
    this.taps.clear();
  }
}

function firstPad(): Gamepad | null {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
  for (const p of navigator.getGamepads()) if (p && p.connected) return p;
  return null;
}
