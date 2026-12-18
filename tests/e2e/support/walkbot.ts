// A bot that plays the real input: it plans a path over the scene's actual solids (the same shapes the collider view draws),
// then walks it with WASD key events. Runs inside the page (installed with page.evaluate(installBot)).
export interface Shapes {
  boxes: { x: number; z: number; hx: number; hz: number }[];
  circles?: { x: number; z: number; r: number }[];
  floors?: { x: number; z: number; hx: number; hz: number }[];
}
export interface WalkResult {
  ok: boolean;
  why?: string;
  at: { x: number; z: number };
  target: { x: number; z: number };
  /** the solid nearest to where the bot got stuck */
  blocker?: string;
}

export function installBot(): void {
  const CELL = 0.25;
  const R = 0.5; // PLAYER_RADIUS
  const MARGIN = 0.08;
  const w = window as unknown as Record<string, unknown>;
  const game = () => (window as any).__game;
  const pos = () => ({ x: game().player.x as number, z: game().player.z as number });

  const distBox = (px: number, pz: number, b: { x: number; z: number; hx: number; hz: number }) => {
    const dx = Math.max(Math.abs(px - b.x) - b.hx, 0);
    const dz = Math.max(Math.abs(pz - b.z) - b.hz, 0);
    return Math.hypot(dx, dz);
  };

  function bounds(s: Shapes) {
    const f = s.floors?.length ? s.floors : s.boxes;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const b of f) {
      x0 = Math.min(x0, b.x - b.hx); x1 = Math.max(x1, b.x + b.hx);
      z0 = Math.min(z0, b.z - b.hz); z1 = Math.max(z1, b.z + b.hz);
    }
    return { x0, x1, z0, z1 };
  }

  /** BFS over a grid; null when the target cannot be reached from the start. */
  function plan(s: Shapes, from: { x: number; z: number }, to: { x: number; z: number }, tol: number) {
    const bd = bounds(s);
    const nx = Math.ceil((bd.x1 - bd.x0) / CELL) + 1;
    const nz = Math.ceil((bd.z1 - bd.z0) / CELL) + 1;
    const blocked = new Uint8Array(nx * nz);
    const inFloor = (x: number, z: number) => !s.floors?.length || s.floors.some((f) => Math.abs(x - f.x) <= f.hx && Math.abs(z - f.z) <= f.hz);
    const wx = (i: number) => bd.x0 + i * CELL;
    const wz = (j: number) => bd.z0 + j * CELL;
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const x = wx(i), z = wz(j);
        let bl = !inFloor(x, z);
        if (!bl) for (const b of s.boxes) if (distBox(x, z, b) < R + MARGIN) { bl = true; break; }
        if (!bl) for (const c of s.circles ?? []) if (Math.hypot(x - c.x, z - c.z) < c.r + R + MARGIN) { bl = true; break; }
        blocked[j * nx + i] = bl ? 1 : 0;
      }
    const cell = (p: { x: number; z: number }) => ({ i: Math.round((p.x - bd.x0) / CELL), j: Math.round((p.z - bd.z0) / CELL) });
    const free = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < nz && !blocked[j * nx + i];
    const s0 = cell(from);
    // the start may sit a hair inside the margin: let the BFS leave it
    const prev = new Int32Array(nx * nz).fill(-2);
    const q: number[] = [];
    prev[s0.j * nx + s0.i] = -1;
    q.push(s0.j * nx + s0.i);
    let goal = -1;
    let best = Infinity;
    for (let h = 0; h < q.length; h++) {
      const k = q[h]!;
      const i = k % nx, j = (k - i) / nx;
      const d = Math.hypot(wx(i) - to.x, wz(j) - to.z);
      if (d < best) { best = d; goal = k; }
      if (d <= tol) { goal = k; best = d; break; }
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const a = i + di, b = j + dj;
        if (!free(a, b) || prev[b * nx + a] !== -2) continue;
        if (di && dj && (!free(i + di, j) || !free(i, j + dj))) continue;
        prev[b * nx + a] = k;
        q.push(b * nx + a);
      }
    }
    if (best > tol) return { path: null as null, nearest: { x: wx(goal % nx), z: wz((goal - (goal % nx)) / nx) }, gap: best };
    const path: { x: number; z: number }[] = [];
    for (let k = goal; k >= 0; k = prev[k]!) {
      const i = k % nx;
      path.push({ x: wx(i), z: wz((k - i) / nx) });
    }
    path.reverse();
    return { path, nearest: path.at(-1)!, gap: best };
  }

  const keyFor = { l: 'KeyA', r: 'KeyD', u: 'KeyW', d: 'KeyS' } as const;
  const held = new Set<string>();
  const setKey = (code: string, on: boolean) => {
    if (on === held.has(code)) return;
    on ? held.add(code) : held.delete(code);
    window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true }));
  };
  const release = () => (['KeyA', 'KeyD', 'KeyW', 'KeyS'] as const).forEach((k) => setKey(k, false));
  const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

  /** Walk the player to within `tol` of `to`. Fails when no path exists or the player stops making progress. */
  async function walk(to: { x: number; z: number }, tol: number): Promise<WalkResult> {
    const shapes = game().colliders.shapes() as Shapes;
    const from = pos();
    const p = plan(shapes, from, to, tol);
    const result = (ok: boolean, why?: string, extra: Partial<WalkResult> = {}): WalkResult => ({ ok, ...(why ? { why } : {}), at: pos(), target: to, ...extra });
    const nearestSolid = (at: { x: number; z: number }) => {
      let best = '';
      let bd = Infinity;
      for (const b of shapes.boxes) {
        const d = distBox(at.x, at.z, b);
        if (d < bd) { bd = d; best = `box x=${b.x.toFixed(2)} z=${b.z.toFixed(2)} half=${b.hx.toFixed(2)}x${b.hz.toFixed(2)}`; }
      }
      for (const c of shapes.circles ?? []) {
        const d = Math.hypot(at.x - c.x, at.z - c.z) - c.r;
        if (d < bd) { bd = d; best = `circle x=${c.x.toFixed(2)} z=${c.z.toFixed(2)} r=${c.r}`; }
      }
      return best;
    };
    if (!p.path) return result(false, `no path in the collision data (closest reachable point ${p.nearest.x.toFixed(1)},${p.nearest.z.toFixed(1)}, ${p.gap.toFixed(1)} m short)`, { blocker: nearestSolid(p.nearest) });
    const path = p.path;
    let idx = 0;
    let lastCheck = performance.now();
    let lastPos = pos();
    let stuckFor = 0;
    const t0 = performance.now();
    const budget = 4000 + (path.length * CELL * 1000) / 3.5;
    for (;;) {
      await frame();
      const me = pos();
      // the furthest node within reach counts as passed; aim at the first node at least 0.6 m ahead
      for (let k = idx; k < Math.min(path.length, idx + 6); k++) if (Math.hypot(path[k]!.x - me.x, path[k]!.z - me.z) < 0.45) idx = k;
      let aim = path[path.length - 1]!;
      for (let k = idx; k < path.length; k++) if (Math.hypot(path[k]!.x - me.x, path[k]!.z - me.z) >= 0.6) { aim = path[k]!; break; }
      const dx = aim.x - me.x, dz = aim.z - me.z;
      const end = path[path.length - 1]!;
      if (Math.hypot(end.x - me.x, end.z - me.z) < 0.3 || Math.hypot(to.x - me.x, to.z - me.z) <= tol) break;
      setKey(keyFor.r, dx > 0.18);
      setKey(keyFor.l, dx < -0.18);
      setKey(keyFor.d, dz > 0.18);
      setKey(keyFor.u, dz < -0.18);
      const now = performance.now();
      if (now - lastCheck > 700) {
        stuckFor = Math.hypot(me.x - lastPos.x, me.z - lastPos.z) < 0.35 ? stuckFor + 1 : 0;
        lastPos = me;
        lastCheck = now;
        if (stuckFor >= 3) {
          release();
          return result(false, `stuck at ${me.x.toFixed(2)},${me.z.toFixed(2)} on the way to path node ${idx}/${path.length} (${aim.x.toFixed(1)},${aim.z.toFixed(1)})`, { blocker: nearestSolid(me) });
        }
      }
      if (now - t0 > budget) {
        release();
        return result(false, `timed out after ${Math.round(budget)} ms at ${me.x.toFixed(1)},${me.z.toFixed(1)}`, { blocker: nearestSolid(me) });
      }
    }
    release();
    await frame();
    const end = pos();
    return Math.hypot(end.x - to.x, end.z - to.z) <= tol + 0.6 ? result(true) : result(false, `ended ${Math.hypot(end.x - to.x, end.z - to.z).toFixed(1)} m from the target`, { blocker: nearestSolid(end) });
  }

  w.__bot = { walk, plan, pos };
}
