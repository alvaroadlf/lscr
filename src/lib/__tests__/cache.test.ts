import { describe, expect, it, vi } from 'vitest';
import { TtlCache } from '../cache';

describe('TtlCache', () => {
  it('stores and returns values', () => {
    const c = new TtlCache<string>(2, 1000);
    c.set('a', '1');
    expect(c.get('a')).toBe('1');
    expect(c.get('missing')).toBeUndefined();
  });
  it('evicts the least recently used entry', () => {
    const c = new TtlCache<string>(2, 1000);
    c.set('a', '1');
    c.set('b', '2');
    c.get('a');
    c.set('c', '3');
    expect(c.get('b')).toBeUndefined();
    expect(c.get('a')).toBe('1');
  });
  it('expires entries', () => {
    vi.useFakeTimers();
    const c = new TtlCache<string>(2, 1000);
    c.set('a', '1');
    vi.advanceTimersByTime(1500);
    expect(c.get('a')).toBeUndefined();
    vi.useRealTimers();
  });
});
