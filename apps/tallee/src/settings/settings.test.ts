import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, engineOptions, loadSettings, saveSettings } from './settings';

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
    });
  });
});
