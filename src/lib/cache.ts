/** Tiny in-memory TTL + LRU cache so repeated visits to the same page are instant. */
export class TtlCache<V> {
  private store = new Map<string, { value: V; expires: number }>();
  constructor(private max = 100, private ttlMs = 5 * 60_000) {}

  get(key: string): V | undefined {
    const hit = this.store.get(key);
    if (!hit) return undefined;
    if (hit.expires < Date.now()) {
      this.store.delete(key);
      return undefined;
    }
    this.store.delete(key); // refresh LRU position
    this.store.set(key, hit);
    return hit.value;
  }

  set(key: string, value: V): void {
    this.store.delete(key);
    this.store.set(key, { value, expires: Date.now() + this.ttlMs });
    if (this.store.size > this.max) this.store.delete(this.store.keys().next().value as string);
  }
}
