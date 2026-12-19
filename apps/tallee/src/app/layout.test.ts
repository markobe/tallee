import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PHONE_LANDSCAPE_QUERY, PHONE_QUERY } from './screen';
import { displayTitle, showTitle } from './title';

const root = resolve(__dirname, '../..');
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

describe('phone layout', () => {
  it('blocks pinch-zoom: the sheet is an app screen, not a page', () => {
    const viewport = /<meta name="viewport" content="([^"]+)"/.exec(read('index.html'))![1];
    expect(viewport).toContain('maximum-scale=1');
    expect(viewport).toContain('user-scalable=no');
    expect(read('src/app/theme.css')).toMatch(/touch-action:\s*manipulation/);
  });

  it('keeps the shell inside the safe area', () => {
    const css = read('src/app/theme.css');
    for (const side of ['top', 'bottom', 'left', 'right']) {
      expect(css).toContain(`env(safe-area-inset-${side}`);
    }
  });

  it('lets Settings scroll, inside the safe area, so Done can always be reached', () => {
    const css = read('src/app/theme.css');
    const settings = /\.settings\s*{([^}]*)}/.exec(css)![1];
    expect(settings).toMatch(/overflow-y:\s*auto/);
    expect(settings).toContain('env(safe-area-inset-bottom');
  });

  it('lays the Android window out inside the system bars', () => {
    const activity = read('android/MainActivity.kt');
    expect(activity).toContain('setOnApplyWindowInsetsListener');
    expect(activity).toContain('WindowInsetsCompat.Type.systemBars()');
    expect(read('../../.github/workflows/android.yml')).toContain('android/MainActivity.kt');
  });
});

describe('phone screens (spec: "Phone screen layout")', () => {
  const css = () => read('src/app/theme.css');
  const block = (query: string) => {
    const at = css().indexOf(`@media ${query} {`);
    expect(at, `@media ${query}`).toBeGreaterThanOrEqual(0);
    return css().slice(at, css().indexOf('\n}', at));
  };

  it('treats a narrow screen or a short touch screen as a phone', () => {
    expect(PHONE_QUERY).toBe('(max-width: 720px), (pointer: coarse) and (max-height: 500px)');
    expect(block(PHONE_QUERY)).toContain("grid-template-areas: 'topbar' 'sheet' 'keyboard' 'status'");
    // The old width-only rule let a phone turned sideways get the desktop layout.
    expect(css()).not.toContain('@media (max-width: 720px) {');
  });

  it('puts the keyboard beside the sheet in landscape', () => {
    expect(PHONE_LANDSCAPE_QUERY).toBe('(pointer: coarse) and (orientation: landscape) and (max-height: 500px)');
    const landscape = block(PHONE_LANDSCAPE_QUERY);
    expect(landscape).toContain("'sheet keyboard'");
    expect(landscape).toContain('clamp(340px, 45%, 480px)');
    // The landscape rule comes after the phone rule, so it wins.
    expect(css().indexOf(`@media ${PHONE_LANDSCAPE_QUERY}`)).toBeGreaterThan(css().indexOf(`@media ${PHONE_QUERY}`));
  });
});

describe('selection', () => {
  it('lets only the sheet text be selected', () => {
    const css = read('src/app/theme.css');
    expect(css).toMatch(/body\s*{[^}]*user-select:\s*none/);
    expect(css).toMatch(/\.cm-content\s*{[^}]*user-select:\s*text/);
  });
});

describe('displayTitle', () => {
  it('drops the header mark and trims', () => {
    expect(displayTitle('# Welcome to Tallee')).toBe('Welcome to Tallee');
    expect(displayTitle('## Rent  ')).toBe('Rent');
    expect(displayTitle('Budget')).toBe('Budget');
    expect(displayTitle('')).toBe('Tallee');
    expect(displayTitle('#')).toBe('Tallee');
  });
});

describe('showTitle', () => {
  it('puts a saved sheet\'s title in the top bar', () => {
    const el = { textContent: '' as string | null };
    const show = showTitle(el);
    show({ title: 'Untitled-2' });
    expect(el.textContent).toBe('Untitled-2');
    show({ title: '# Budget' });
    expect(el.textContent).toBe('Budget');
  });
});
