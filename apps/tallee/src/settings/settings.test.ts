import { describe, expect, it } from 'vitest';
import {
  applySettings,
  DEFAULT_SETTINGS,
  engineOptions,
  keyboardSetup,
  loadSettings,
  needsReload,
  saveSettings,
} from './settings';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

describe('settings', () => {
  it('defaults to point, 2 places, % as percent', () => {
    expect(DEFAULT_SETTINGS).toMatchObject({
      decimalSeparator: 'point',
      precision: 2,
      percentMeaning: 'percent',
      numberFormat: 'auto',
    });
  });

  it('round-trips through storage', () => {
    const storage = new MemoryStorage();
    const s = { ...DEFAULT_SETTINGS, decimalSeparator: 'comma' as const, precision: 4 };
    saveSettings(s, storage);
    expect(loadSettings(storage)).toEqual(s);
  });

  it('falls back to defaults for missing, broken or out-of-range values', () => {
    const storage = new MemoryStorage();
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    storage.setItem('tallee.settings', '{not json');
    expect(loadSettings(storage)).toEqual(DEFAULT_SETTINGS);
    storage.setItem('tallee.settings', JSON.stringify({ precision: 99, decimalSeparator: 'x' }));
    expect(loadSettings(storage)).toEqual({ ...DEFAULT_SETTINGS, precision: 20 });
  });

  it('maps to engine options with thousands grouped', () => {
    expect(engineOptions({ ...DEFAULT_SETTINGS, decimalSeparator: 'comma', precision: 3 })).toEqual({
      decimalSeparator: 'comma',
      precision: 3,
      groupThousands: true,
      percentMeaning: 'percent',
      numberFormat: 'auto',
    });
    expect(engineOptions({ ...DEFAULT_SETTINGS, percentMeaning: 'modulo' }).percentMeaning).toBe('modulo');
    expect(engineOptions({ ...DEFAULT_SETTINGS, numberFormat: 'engineering' }).numberFormat).toBe('engineering');
  });

  it('keeps a saved number format and repairs an unknown one', () => {
    const storage = new MemoryStorage();
    saveSettings({ ...DEFAULT_SETTINGS, numberFormat: 'scientific' }, storage);
    expect(loadSettings(storage).numberFormat).toBe('scientific');
    storage.setItem('tallee.settings', JSON.stringify({ numberFormat: 'roman' }));
    expect(loadSettings(storage).numberFormat).toBe('auto');
  });
});

describe('font size', () => {
  it('defaults to medium and survives storage', () => {
    expect(DEFAULT_SETTINGS.fontSize).toBe('medium');
    const storage = new MemoryStorage();
    saveSettings({ ...DEFAULT_SETTINGS, fontSize: 'large' }, storage);
    expect(loadSettings(storage).fontSize).toBe('large');
    storage.setItem('tallee.settings', JSON.stringify({ fontSize: 'huge' }));
    expect(loadSettings(storage).fontSize).toBe('medium');
  });

  it('sets the sheet size and line height on the page', () => {
    const style = new Map<string, string>();
    const target = { setProperty: (k: string, v: string) => void style.set(k, v) };
    applySettings({ ...DEFAULT_SETTINGS, fontSize: 'large' }, target);
    expect(style.get('--sheet-size')).toBe('19px');
    expect(style.get('--sheet-line')).toBe('32px');
    applySettings({ ...DEFAULT_SETTINGS, fontSize: 'small' }, target);
    expect(style.get('--sheet-size')).toBe('14px');
  });
});

describe('phone keyboard setting', () => {
  it('defaults to F and repairs unknown values', () => {
    expect(DEFAULT_SETTINGS.keyboard).toBe('F');
    const storage = new MemoryStorage();
    storage.setItem('tallee.settings', JSON.stringify({ keyboard: 'system' }));
    expect(loadSettings(storage).keyboard).toBe('system');
    storage.setItem('tallee.settings', JSON.stringify({ keyboard: 'H' })); // H was dropped
    expect(loadSettings(storage).keyboard).toBe('F');
    storage.setItem('tallee.settings', JSON.stringify({ keyboard: 'Q' }));
    expect(loadSettings(storage).keyboard).toBe('F');
  });

  it("mounts Tallee's keyboard on a touch screen unless System is chosen", () => {
    expect(keyboardSetup({ ...DEFAULT_SETTINGS, keyboard: 'F' }, true)).toEqual({ ours: true, numbersHeight: 1, lettersHeight: 1 });
    expect(keyboardSetup({ ...DEFAULT_SETTINGS, keyboard: 'system' }, true).ours).toBe(false);
    expect(keyboardSetup({ ...DEFAULT_SETTINGS, keyboard: 'F' }, false).ours).toBe(false);
  });

  it('keeps each keyboard height between 0.7 and 1.5 in 0.05 steps, default 1', () => {
    expect(DEFAULT_SETTINGS.numbersHeight).toBe(1);
    expect(DEFAULT_SETTINGS.lettersHeight).toBe(1);
    const storage = new MemoryStorage();
    const v = { keyboardHeights: 2 };
    storage.setItem('tallee.settings', JSON.stringify({ ...v, numbersHeight: 1.23, lettersHeight: 9 }));
    expect(loadSettings(storage)).toMatchObject({ numbersHeight: 1.25, lettersHeight: 1.5 });
    storage.setItem('tallee.settings', JSON.stringify({ ...v, numbersHeight: 'tall', lettersHeight: 0.1 }));
    expect(loadSettings(storage)).toMatchObject({ numbersHeight: 1, lettersHeight: 0.7 });
  });

  it('resets heights saved before the new 100% (keyboards 1.2 x the old ABC height) once', () => {
    const storage = new MemoryStorage();
    storage.setItem('tallee.settings', JSON.stringify({ numbersHeight: 1.2, lettersHeight: 0.8, keyboard: 'system' }));
    const s = loadSettings(storage);
    expect(s).toMatchObject({ numbersHeight: 1, lettersHeight: 1, keyboard: 'system' });
    saveSettings({ ...s, numbersHeight: 1.2 }, storage);
    expect(loadSettings(storage).numbersHeight).toBe(1.2);
  });

  it("passes the heights to Tallee's keyboard", () => {
    const s = { ...DEFAULT_SETTINGS, numbersHeight: 0.9, lettersHeight: 1.2 };
    expect(keyboardSetup(s, true)).toMatchObject({ numbersHeight: 0.9, lettersHeight: 1.2 });
  });

  it('reloads only when switching between System and our keyboards on a touch screen', () => {
    const f = { ...DEFAULT_SETTINGS, keyboard: 'F' as const };
    expect(needsReload(f, { ...f }, true)).toBe(false);
    expect(needsReload(f, { ...f, keyboard: 'system' }, true)).toBe(true);
    expect(needsReload({ ...f, keyboard: 'system' }, f, true)).toBe(true);
    expect(needsReload(f, { ...f, keyboard: 'system' }, false)).toBe(false);
  });
});
