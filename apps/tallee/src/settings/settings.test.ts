import { describe, expect, it } from 'vitest';
import { applySettings, DEFAULT_SETTINGS, engineOptions, loadSettings, saveSettings } from './settings';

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
