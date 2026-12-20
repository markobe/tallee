import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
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

  it('keeps the system keyboard hidden when the window regains focus (app switcher)', () => {
    expect(read('android/MainActivity.kt')).toContain('SOFT_INPUT_STATE_ALWAYS_HIDDEN');
  });

  it("turns off Android's copy/paste pop-up (Paste is in the bottom bar)", () => {
    const activity = read('android/MainActivity.kt');
    expect(activity).toContain('override fun onActionModeStarted');
    expect(activity).toContain('mode.finish()');
  });

  it('may read the clipboard for Paste', () => {
    expect(read('src-tauri/capabilities/default.json')).toContain('clipboard-manager:allow-read-text');
    expect(read('src-tauri/src/lib.rs')).toContain('tauri_plugin_clipboard_manager::init()');
  });

  it('keeps the Android app in portrait (landscape is issue #56)', () => {
    expect(read('android/MainActivity.kt')).toContain('ActivityInfo.SCREEN_ORIENTATION_PORTRAIT');
  });

  it('lays the Android window out inside the system bars', () => {
    const activity = read('android/MainActivity.kt');
    expect(activity).toContain('setOnApplyWindowInsetsListener');
    expect(activity).toContain('WindowInsetsCompat.Type.systemBars()');
    expect(read('../../.github/workflows/android.yml')).toContain('android/MainActivity.kt');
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
