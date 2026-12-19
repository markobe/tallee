import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHONE_QUERY } from './panel';

// jsdom has no layout, so the scrolling rule is checked in the stylesheet itself.
const css = readFileSync(new URL('./panel.css', import.meta.url), 'utf8');

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&');
  const m = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  return m ? m[2] : '';
}

describe('panel.css', () => {
  it('scrolls a long list instead of squashing its rows', () => {
    expect(rule('.panel .list')).toMatch(/overflow-y:\s*auto/);
    expect(rule('.panel .list > *')).toMatch(/flex-shrink:\s*0/);
  });

  it('uses the phone overlay on narrow screens and on a phone in landscape', () => {
    expect(css).toContain(`@media ${PHONE_QUERY} {`);
  });
});
