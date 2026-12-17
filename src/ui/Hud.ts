/** Tiny DOM helpers for the HUD layer that sits over the canvas. */

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { id?: string; className?: string; text?: string; style?: Partial<CSSStyleDeclaration> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (props.id) e.id = props.id;
  if (props.className) e.className = props.className;
  if (props.text !== undefined) e.textContent = props.text;
  if (props.style) Object.assign(e.style, props.style);
  e.append(...children);
  return e;
}

/** "Press E to ..." prompt shown near the bottom centre. */
export class Prompt {
  private node = el('div', { id: 'prompt' });

  constructor(parent: HTMLElement = document.body) {
    parent.appendChild(this.node);
    this.show(null);
  }

  show(text: string | null): void {
    this.node.textContent = text ?? '';
    this.node.style.display = text ? 'block' : 'none';
  }
}
