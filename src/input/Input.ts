/** Raw keyboard + mouse state. Gameplay reads it once per fixed step. */
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  /** Mouse in NDC (-1..1), y up. */
  mouse = { x: 0, y: 0 };
  mouseDown = [false, false, false];
  /** Set while a panel or dialog is up: movement and key presses read as neutral so the world ignores them. */
  blocked = false;

  constructor(target: HTMLElement, win: Window = window) {
    win.addEventListener('keydown', (e) => {
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    win.addEventListener('keyup', (e) => this.down.delete(e.code));
    win.addEventListener('blur', () => {
      this.down.clear();
      this.mouseDown.fill(false);
    });
    target.addEventListener('mousemove', (e) => {
      const r = target.getBoundingClientRect();
      this.mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      this.mouse.y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    });
    target.addEventListener('mousedown', (e) => (this.mouseDown[e.button] = true));
    win.addEventListener('mouseup', (e) => (this.mouseDown[e.button] = false));
    target.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  held(code: string): boolean {
    return !this.blocked && this.down.has(code);
  }

  /** True once per key press; cleared by endFrame(). */
  justPressed(code: string): boolean {
    return !this.blocked && this.pressed.has(code);
  }

  /** Move axis from WASD / arrows, each -1..1, normalised. x = right, y = up the screen. */
  moveAxis(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.held('KeyD') || this.held('ArrowRight')) x += 1;
    if (this.held('KeyA') || this.held('ArrowLeft')) x -= 1;
    if (this.held('KeyW') || this.held('ArrowUp')) y += 1;
    if (this.held('KeyS') || this.held('ArrowDown')) y -= 1;
    const len = Math.hypot(x, y);
    return len > 1 ? { x: x / len, y: y / len } : { x, y };
  }

  endFrame(): void {
    this.pressed.clear();
  }
}
