import { describe, expect, it } from 'vitest';
import { allow } from '../rate-limit';

describe('allow', () => {
  it('limits per key within the window', () => {
    for (let i = 0; i < 3; i++) expect(allow('k1', 3)).toBe(true);
    expect(allow('k1', 3)).toBe(false);
    expect(allow('k2', 3)).toBe(true);
  });
});
