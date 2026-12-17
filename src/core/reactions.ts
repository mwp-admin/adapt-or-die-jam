// Reactions: character events -> skills, straight from the character's `reactions` data.
// damaged -> stagger/hurt (normal priority rules), death -> die (forced, then despawn).
// Knows nothing about what a skill does; Health only reports through events.
import { ActionController } from './actions';
import { Component } from './character';
import type { SkillSource } from './slots';
import type { Registry } from './registry';
import type { SpawnEffect } from './effects';
import { SkillAction } from './skill';

declare module './character' {
  interface CharacterEvents {
    /** the death reaction has finished: the game removes the character now */
    despawn: Record<string, never>;
  }
}

export interface ReactionsOptions {
  /** event name -> skill id (CharacterDef.reactions). A function so hot reload applies. */
  reactions: () => Readonly<Record<string, string | undefined>>;
  source: SkillSource;
  registry: Registry;
  spawn?: SpawnEffect;
}

/** The events a character file can map (schema: reactions). */
const REACTION_EVENTS = ['damaged', 'death'] as const;

/** Damage with these tags hurts but never staggers: damage over time and self-inflicted drawbacks. */
const NO_STAGGER = ['dot', 'self'];

/** Events that always win: they skip the priority check and lock the character out of new casts. */
const FINAL = new Set(['death']);

export class Reactions extends Component {
  private offs: (() => void)[] = [];
  private dying: SkillAction | null = null;
  private dead = false;

  constructor(private opts: ReactionsOptions) {
    super();
  }

  get isDead(): boolean {
    return this.dead;
  }

  /** Back from the dead (run restart): the death lock and `dead` tag go, the next death reacts again. */
  revive(): void {
    if (!this.dead) return;
    this.dead = false;
    this.dying = null;
    this.ch.tags.remove('dead');
  }

  override onAdded(): void {
    for (const event of REACTION_EVENTS) {
      this.offs.push(this.ch.events.on(event, (e) => this.react(event, e)));
    }
  }

  override onRemoved(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }

    private react(event: string, payload: unknown): void {
    const id = this.opts.reactions()[event];
    if (!id || this.dead) return;
    // The killing blow emits `damaged` (hp 0) just before `death`: no stagger for a hit that kills.
    if (!FINAL.has(event) && (payload as { hp?: number } | undefined)?.hp === 0) return;
    if (event === 'damaged' && (payload as { tags?: readonly string[] } | undefined)?.tags?.some((t) => NO_STAGGER.includes(t))) return;
    // The hit did not beat the target's poise (big germs shrug off light hits).
    if (event === 'damaged' && (payload as { stagger?: boolean } | undefined)?.stagger === false) return;
    const final = FINAL.has(event);
    const action = new SkillAction(this.opts.source.skill(id), this.ch, { registry: this.opts.registry, spawn: this.opts.spawn });
    if (final) {
      this.dead = true;
      // `dead` stops the slot layer from casting while the death skill plays.
      this.ch.tags.add('dead');
    }
    const started = this.ch.get(ActionController).tryStart(action, { force: final });
    if (final && started && !action.done) this.dying = action;
    else if (final) this.finishDying();
  }

  override update(): void {
    if (this.dying && this.ch.get(ActionController).current !== this.dying) this.finishDying();
  }

  private finishDying(): void {
    this.dying = null;
    this.ch.events.emit('despawn', {});
  }
}
