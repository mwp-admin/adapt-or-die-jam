// The body map screen: pix's image, one marker per incursion in data, a card for the selected one, Go.
// Markers come from body_map.layout.json by incursion id; incursions without one take the spare slots,
// so a new incursion in JSON appears on the map with no code change.
import layout from '../scenes/body_map.layout.json';
import { incursionCard } from './IncursionCard';
import { el } from './Hud';
import type { IncursionDef, TownView } from './townApi';
import { prettyId } from './format';

const FALLBACK_COLOR = '#cfd6e2';

interface Placed {
  inc: IncursionDef;
  x: number;
  y: number;
  color: string;
}

/** Match incursions to marker positions: by id first, then the spare slots in order. */
export function placeIncursions(incursions: Iterable<IncursionDef>, markers = layout.markers, spare = layout.spare): Placed[] {
  const byId = new Map(markers.map((m) => [m.incursion, m]));
  const out: Placed[] = [];
  let s = 0;
  for (const inc of incursions) {
    const m = byId.get(inc.id);
    if (m) out.push({ inc, x: m.x, y: m.y, color: m.color });
    else {
      const slot = spare[s++];
      out.push({ inc, x: slot?.x ?? 0.5, y: slot?.y ?? 0.5, color: FALLBACK_COLOR });
    }
  }
  return out;
}

export class BodyMap {
  readonly root: HTMLElement;
  private selected: string | null = null;
  private cardHost = el('div', { className: 'card-host' });
  private markerEls = new Map<string, HTMLElement>();
  private placed: Placed[];
  private off: () => void;
  private keyHandler = (e: KeyboardEvent) => {
    // Enter on the Go or Back button is theirs; anywhere else (including a focused marker) it means Go.
    if ((e.code === 'Enter' || e.code === 'KeyG') && !(document.activeElement as HTMLElement | null)?.closest('.btn, .card')) this.go();
  };

  constructor(private town: TownView, private onGo: (incursionId: string) => void, private onBack: () => void) {
    this.placed = placeIncursions(town.meta.incursions.values());
    const stage = el('div', { className: 'stage', style: { background: layout.background } });
    const img = el('img', { className: 'body' });
    img.src = `${import.meta.env.BASE_URL}${layout.image}`;
    img.alt = 'Body map';
    img.draggable = false;
    stage.append(img);

    for (const p of this.placed) {
      const m = el(
        'button',
        { className: 'marker', style: { left: `${p.x * 100}%`, top: `${p.y * 100}%`, borderColor: p.color, color: p.color } },
        el('span', { className: 'dot', style: { background: p.color } }),
        el('span', { className: 'lock', text: '🔒' }),
        el('span', { className: 'label', text: p.inc.name }),
      );
      m.type = 'button';
      m.dataset.incursion = p.inc.id;
      m.dataset.key = `m:${p.inc.id}`;
      m.title = `${p.inc.name} (${prettyId(p.inc.biome)})`;
      m.addEventListener('click', () => this.select(p.inc.id));
      m.addEventListener('mouseenter', () => this.select(p.inc.id));
      stage.append(m);
      this.markerEls.set(p.inc.id, m);
    }

    const back = el('button', { className: 'btn', text: 'Back to town (Esc)' });
    back.type = 'button';
    back.addEventListener('click', () => this.onBack());
    this.root = el(
      'div',
      { id: 'map', className: 'ui' },
      el('h2', { text: 'Body map' }),
      el('div', { className: 'layout' }, stage, this.cardHost),
      el('div', { className: 'foot' }, back, el('span', { className: 'hint dim', text: 'Click a site, then Go · Enter = Go' })),
    );
    window.addEventListener('keydown', this.keyHandler);
    this.off = town.onChange(() => this.render());
    this.select((this.placed.find((p) => town.incursionOpen(p.inc.id)) ?? this.placed[0])?.inc.id ?? null);
  }

  select(id: string | null): void {
    this.selected = id;
    this.render();
  }

  private go(): void {
    if (this.selected && this.town.incursionOpen(this.selected)) this.onGo(this.selected);
  }

  private render(): void {
    for (const p of this.placed) {
      const m = this.markerEls.get(p.inc.id)!;
      m.classList.toggle('sel', p.inc.id === this.selected);
      m.classList.toggle('locked', !this.town.incursionOpen(p.inc.id));
    }
    const sel = this.placed.find((p) => p.inc.id === this.selected);
    this.cardHost.replaceChildren(sel ? incursionCard(this.town, sel.inc, sel.color, () => this.go()) : el('div', { className: 'panel card', text: 'Pick an infection site.' }));
  }

  destroy(): void {
    window.removeEventListener('keydown', this.keyHandler);
    this.off();
    this.root.remove();
  }
}
