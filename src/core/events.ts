// Tiny typed event emitter. `on('*')` sees every event (debug panel, event feed).

type AnyMap = Record<string, unknown>;
type Listener<T> = (payload: T) => void;
type WildListener<M> = (type: keyof M & string, payload: M[keyof M]) => void;

export class Emitter<M extends AnyMap> {
  private listeners = new Map<string, Set<Listener<never>>>();
  private wild = new Set<WildListener<M>>();

  /** Returns an unsubscribe function. */
  on<K extends keyof M & string>(type: K, cb: Listener<M[K]>): () => void;
  on(type: '*', cb: WildListener<M>): () => void;
  on(type: string, cb: Listener<never> | WildListener<M>): () => void {
    if (type === '*') {
      const w = cb as WildListener<M>;
      this.wild.add(w);
      return () => this.wild.delete(w);
    }
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    const l = cb as Listener<never>;
    set.add(l);
    return () => set.delete(l);
  }

  emit<K extends keyof M & string>(type: K, payload: M[K]): void {
    const set = this.listeners.get(type);
    if (set) for (const cb of [...set]) (cb as Listener<M[K]>)(payload);
    for (const cb of [...this.wild]) cb(type, payload);
  }

  clear(): void {
    this.listeners.clear();
    this.wild.clear();
  }
}
