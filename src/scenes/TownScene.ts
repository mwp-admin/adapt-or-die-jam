import { Emitter } from '../core/events';
import { BuildingVisual } from '../world/buildingVisual';
import { type LevelSource, StaticLevels } from '../world/levels';
import { type TownModel, buildTownModel } from '../world/townModel';
import type { ColliderShapes } from '../debug/ColliderOverlay';
import { QuestArrow } from '../ui/QuestArrow';
import { TreeVisual, buildGround, buildNpc, buildRubble } from '../world/townBuilder';
import { BlockoutScene } from './BlockoutScene';
import { type Interactable, nearestInteractable } from './interactables';
import layout from './town.layout.json';

/** Block-out hub built from town.layout.json; building looks follow the level source (L0 rubble -> L3). */
export class TownScene extends BlockoutScene {
  readonly id = 'town' as const;
  label = 'Town';
  /** Fires on E at an interactable: 'tree', 'npc' or a building id. The Tree opens the map by default. */
  readonly interact = new Emitter<{ interact: string }>();

  /** Debug: frame the whole town from above (collider shots, tests). */
  overview = false;

  private model: TownModel = buildTownModel();
  private interactables: Interactable[] = [];
  private visuals = new Map<string, BuildingVisual>();
  private tree: TreeVisual | null = null;
  private unsubscribe: (() => void) | null = null;
  private arrow = new QuestArrow();
  private questTarget: string | null = null;

  constructor(private levels: LevelSource = new StaticLevels({ tree: 1 })) {
    super();
  }

  protected override overviewRig = () => (this.overview ? { x: 0, y: 62, z: 8, lookAt: { x: 0, y: 0, z: 0 }, fov: 40 } : null);
  protected background = () => layout.ground.void;
  /** Camera focus bounds: pulled in at north/south so the tilted view does not show the void past the ground. */
  protected bounds = () => ({
    x0: -layout.bounds.halfX,
    x1: layout.bounds.halfX,
    z0: -layout.bounds.halfZ + layout.cameraInset.north,
    z1: layout.bounds.halfZ - layout.cameraInset.south,
  });

  override colliderShapes(): ColliderShapes {
    const { halfX, halfZ } = layout.bounds;
    return { boxes: this.model.boxes, circles: this.model.circles, floors: [{ x: 0, z: 0, hx: halfX, hz: halfZ }] };
  }

  /** Point the quest arrow at an interactable id ('tree', 'armory', ...), or null to hide it (nova's UI). */
  setQuestTarget(id: string | null): void {
    this.questTarget = id;
    this.arrow.setTarget(this.model.spots.find((s) => s.id === id) ?? null);
  }

  /** Swap in the real Town (or a test source). Takes effect immediately if the scene is live. */
  setLevels(source: LevelSource): void {
    this.levels = source;
    this.refreshLevels();
    if (this.unsubscribe) this.bind();
  }

  private bind(): void {
    this.unsubscribe?.();
    this.unsubscribe = this.levels.onChange(() => this.refreshLevels());
  }

  private refreshLevels(): void {
    for (const [id, v] of this.visuals) v.setLevel(this.levels.levelOf(id));
    this.tree?.setLevel(this.levels.levelOf('tree'));
  }

  protected build(): void {
    const t = this.three;
    t.add(buildGround(), buildRubble(), buildNpc());
    this.tree = new TreeVisual();
    t.add(this.tree.group);
    this.visuals.clear();
    for (const b of layout.buildings) {
      const v = new BuildingVisual(b);
      this.visuals.set(b.id, v);
      t.add(v.group);
    }
    this.interactables = this.model.spots.map((s) => ({
      ...s,
      onInteract: () => {
        this.interact.emit('interact', s.id);
        if (s.id === 'tree') this.ctx.go('map');
      },
    }));
    t.add(this.arrow.group);
    this.setQuestTarget(this.questTarget);
    this.refreshLevels();
    this.bind();
    this.mover.reset(layout.playerStart.x, layout.playerStart.z);
  }

  override exit(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.ctx.prompt.show(null);
    super.exit();
  }

  update(dt: number): void {
    const input = this.ctx.input;
    this.arrow.update(dt);
    this.mover.step(dt, input.moveAxis(), {
      boxes: this.model.boxes,
      circles: this.model.circles,
      halfX: layout.bounds.halfX,
      halfZ: layout.bounds.halfZ,
    });

    const near = nearestInteractable(this.interactables, this.mover.x, this.mover.z);
    this.ctx.prompt.show(near ? this.promptFor(near.id, near.label) : null);
    if (near && input.justPressed('KeyE')) near.onInteract();
  }

  private promptFor(id: string, label: string): string {
    if (id === 'tree') return 'E: open the Tree (body map)';
    if (id === 'npc') return 'E: talk';
    const lv = this.levels.levelOf(id);
    return lv === 0 ? `E: ${label} (ruined)` : `E: ${label} (L${lv})`;
  }

  /** Test/debug: current visual level of a building. */
  visualLevel(id: string): number | undefined {
    return this.visuals.get(id)?.level;
  }
}
