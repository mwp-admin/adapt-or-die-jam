// The one handle scenes get for everything outside combat: panels, dialog, HUD, run summary.
// Scenes ask it to open things and check `blocking` to stop moving the player while a panel is up.
import { NpcDialog } from './NpcDialog';
import { Modal } from './Modal';
import { buildingPanel, type PanelHooks } from './BuildingPanel';
import { currentQuest } from './quest';
import { BossBar } from './BossBar';
import { ResourceHud } from './ResourceHud';
import { SlotHud } from './SlotHud';
import { DnaMeter } from './DnaMeter';
import { runSummaryPanel } from './RunSummary';
import { dnaCards, dnaOfferPanel, type DnaLookup } from './DnaOffer';
import type { DnaChoice } from '../meta/dna';
import { el } from './Hud';
import type { Cost, RunReport, TownView } from './townApi';

export type UiSound = 'build' | 'upgrade' | 'equip' | 'denied' | 'open' | 'confirm' | 'back';

export class UiRoot {
  readonly hud: ResourceHud;
  readonly bossBar: BossBar;
  readonly slots: SlotHud;
  readonly dna: DnaMeter;
  readonly modal: Modal;
  readonly dialog: NpcDialog;
  private questEl = el('div', { id: 'quest', className: 'ui' });
  private dialogClosedAt = -Infinity;
  /** Play a UI sfx by event id. main.ts wires this to echo's manifest. */
  onSound: (s: UiSound) => void = () => {};

  constructor(readonly town: TownView, parent: HTMLElement = document.body) {
    this.hud = new ResourceHud(town, parent);
    this.bossBar = new BossBar(parent);
    this.slots = new SlotHud(parent);
    this.dna = new DnaMeter(parent);
    this.hud.onRunChange = (on) => {
      this.slots.show(on);
      this.dna.show(on);
    };
    this.modal = new Modal(parent);
    this.dialog = new NpcDialog(parent);
    parent.appendChild(this.questEl);
    town.onChange(() => {
      this.refreshQuest();
      this.modal.refresh();
    });
    this.refreshQuest();
  }

  /** True while any panel or dialog is up (and a moment after): scenes skip movement and interaction. */
  get blocking(): boolean {
    return this.modal.blocking || this.dialog.isOpen || performance.now() - this.dialogClosedAt < 150;
  }

  /** Drop whatever is up (a scene change starts clean). */
  closeAll(): void {
    this.modal.close();
    this.dialog.finish();
  }

  /** Where the quest arrow should point (an interactable id) or null. */
  get questTarget(): string | null {
    return currentQuest(this.town)?.target ?? null;
  }

  private refreshQuest(): void {
    const q = currentQuest(this.town);
    this.questEl.classList.toggle('on', !!q);
    this.questEl.replaceChildren(...(q ? [el('b', { text: 'Quest  ' }), q.text] : []));
  }

  private hooks: PanelHooks = {
    onAction: (k) => this.onSound(k),
  };

  openBuilding(id: string): void {
    this.onSound('open');
    this.modal.open(() => buildingPanel(this.town, id, () => this.modal.close(), this.hooks), () => this.onSound('back'));
  }

  /**
   * The in-run DNA offer: show `choices`, call `onPick` with the one taken. Esc doesn't close it; keys 1-3 pick.
   * Returns false (and shows nothing) when there is nothing to offer.
   */
  openDnaOffer(choices: readonly DnaChoice[], lookup: DnaLookup, onPick: (c: DnaChoice) => void): boolean {
    if (!choices.length) return false;
    const cards = dnaCards(this.town, choices, lookup);
    this.onSound('open');
    const pick = (c: DnaChoice) => {
      this.onSound('confirm');
      this.modal.close();
      onPick(c);
    };
    const onKey = (e: KeyboardEvent) => {
      const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code);
      if (i < 0 || !cards[i] || !this.modal.isOpen) return;
      e.preventDefault();
      window.removeEventListener('keydown', onKey);
      pick(cards[i]!.choice);
    };
    window.addEventListener('keydown', onKey);
    this.modal.open(
      () => dnaOfferPanel(cards, pick),
      () => window.removeEventListener('keydown', onKey),
      { sticky: true },
    );
    return true;
  }

  /** Display name of a DNA pick (for the Q slot after a special is taken). */
  dnaName(c: DnaChoice): string {
    return dnaCards(this.town, [c], { adaptation: () => undefined })[0]!.title;
  }

  /** The dying cell talks. Sets the introSeen flag when it's done. */
  talk(onDone?: () => void): void {
    this.dialog.start(() => {
      this.dialogClosedAt = performance.now();
      this.town.setFlag('introSeen');
      onDone?.();
    });
  }

  /** Settle a finished run in the Town, then show the summary. `onContinue` sends the player home. */
  endRun(report: RunReport & { incursionName?: string }, onContinue: () => void): void {
    const reward = this.town.finishRun(report);
    const name = report.incursionName ?? this.town.meta.incursions.get(report.incursion)?.name ?? report.incursion;
    this.hud.setRun(false);
    this.modal.open(() => runSummaryPanel(this.town, { won: report.won, incursionName: name, collected: report.loot as Cost, reward }, () => this.modal.close()), onContinue);
  }
}
