// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPhoneScreen, PHONE_QUERY } from './panel';

describe('phone screen (spec: "Side panel")', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('covers narrow screens and short touch screens (a phone in landscape)', () => {
    expect(PHONE_QUERY).toBe('(max-width: 720px), (pointer: coarse) and (max-height: 500px)');
  });

  it('asks the browser with that query', () => {
    const asked: string[] = [];
    vi.stubGlobal('matchMedia', (q: string) => {
      asked.push(q);
      return { matches: true } as MediaQueryList;
    });
    expect(isPhoneScreen()).toBe(true);
    expect(asked).toEqual([PHONE_QUERY]);
  });
});
