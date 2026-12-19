// Spec: Front end → Phone keyboard → ⌫ held keeps deleting.
import { describe, expect, it } from 'vitest';
import { repeatDelay } from './repeat';

// repeatDelay(n): the wait before the next delete, after n repeats so far.
describe('repeatDelay', () => {
  it('waits 400 ms before the first repeat', () => {
    expect(repeatDelay(0)).toBe(400);
  });
  it('repeats every 100 ms, then every 40 ms after 10 repeats', () => {
    expect(repeatDelay(1)).toBe(100);
    expect(repeatDelay(9)).toBe(100);
    expect(repeatDelay(10)).toBe(40);
    expect(repeatDelay(500)).toBe(40);
  });
});
