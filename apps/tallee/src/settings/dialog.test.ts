// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { openSettings } from './dialog';
import { DEFAULT_SETTINGS } from './settings';

function open(onChange = vi.fn(), rates?: Parameters<typeof openSettings>[3]) {
  const dialog = openSettings(document.body, { ...DEFAULT_SETTINGS }, onChange, rates);
  return { dialog, onChange };
}

describe('settings dialog', () => {
  it('shows the current values', () => {
    const { dialog } = open();
    expect(dialog.querySelector<HTMLInputElement>('input[name=decimal][value=point]')!.checked).toBe(true);
    expect(dialog.querySelector<HTMLInputElement>('input[name=precision]')!.value).toBe('2');
    dialog.remove();
  });

  it('reports each change with the whole settings object', () => {
    const { dialog, onChange } = open();
    const comma = dialog.querySelector<HTMLInputElement>('input[name=decimal][value=comma]')!;
    comma.checked = true;
    comma.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, decimalSeparator: 'comma' });

    const precision = dialog.querySelector<HTMLInputElement>('input[name=precision]')!;
    precision.value = '5';
    precision.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, decimalSeparator: 'comma', precision: 5 });
    dialog.remove();
  });

  it('clamps precision to 0..20', () => {
    const { dialog, onChange } = open();
    const precision = dialog.querySelector<HTMLInputElement>('input[name=precision]')!;
    precision.value = '99';
    precision.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ precision: 20 }));
    expect(precision.value).toBe('20');
    dialog.remove();
  });

  it('closes with the Done button', () => {
    const { dialog } = open();
    dialog.querySelector<HTMLButtonElement>('button[data-action=close]')!.click();
    expect(document.body.contains(dialog)).toBe(false);
  });

  it('changes the font size', () => {
    const { dialog, onChange } = open();
    const large = dialog.querySelector<HTMLInputElement>('input[name=font][value=large]')!;
    large.checked = true;
    large.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, fontSize: 'large' });
    dialog.remove();
  });

  it('shows where rates come from and refreshes them', async () => {
    const refresh = vi.fn(async () => ({ asOf: Date.UTC(2026, 11, 19, 9, 30) / 1000, source: 'live' as const }));
    const { dialog } = open(vi.fn(), { status: async () => ({ asOf: null, source: 'builtin' }), refresh });
    await vi.waitFor(() =>
      expect(dialog.querySelector('[data-rates]')!.textContent).toContain('Built-in rates'),
    );
    dialog.querySelector<HTMLButtonElement>('button[data-action=refresh-rates]')!.click();
    await vi.waitFor(() => expect(dialog.querySelector('[data-rates]')!.textContent).toContain('Updated'));
    expect(refresh).toHaveBeenCalledOnce();
    dialog.remove();
  });

  it('switches % between percent and modulo', () => {
    const { dialog, onChange } = open();
    expect(dialog.querySelector<HTMLInputElement>('input[name=percent][value=percent]')!.checked).toBe(true);
    const modulo = dialog.querySelector<HTMLInputElement>('input[name=percent][value=modulo]')!;
    modulo.checked = true;
    modulo.dispatchEvent(new Event('change', { bubbles: true }));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, percentMeaning: 'modulo' });
    dialog.remove();
  });

  it('switches the number format between auto, scientific and engineering', () => {
    const { dialog, onChange } = open();
    expect(dialog.querySelector<HTMLInputElement>('input[name=format][value=auto]')!.checked).toBe(true);
    for (const value of ['scientific', 'engineering', 'auto'] as const) {
      const radio = dialog.querySelector<HTMLInputElement>(`input[name=format][value=${value}]`)!;
      radio.checked = true;
      radio.dispatchEvent(new Event('change', { bubbles: true }));
      expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, numberFormat: value });
    }
    dialog.remove();
  });

  it('picks the phone keyboard: F or System', () => {
    const { dialog, onChange } = open();
    expect(dialog.querySelector<HTMLInputElement>('input[name=keyboard][value=F]')!.checked).toBe(true);
    expect(dialog.querySelector('input[name=keyboard][value=H]')).toBeNull();
    for (const value of ['system', 'F'] as const) {
      const radio = dialog.querySelector<HTMLInputElement>(`input[name=keyboard][value=${value}]`)!;
      radio.checked = true;
      radio.dispatchEvent(new Event('change', { bubbles: true }));
      expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_SETTINGS, keyboard: value });
    }
    dialog.remove();
  });

  it('has a height slider for each keyboard that reports while it moves', () => {
    const { dialog, onChange } = open();
    for (const [name, key] of [
      ['numbers-height', 'numbersHeight'],
      ['letters-height', 'lettersHeight'],
    ] as const) {
      const slider = dialog.querySelector<HTMLInputElement>(`input[type=range][name=${name}]`)!;
      expect(slider.min).toBe('0.7');
      expect(slider.max).toBe('1.5');
      expect(slider.step).toBe('0.05');
      expect(slider.value).toBe('1');
      slider.value = '1.3';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      expect(onChange.mock.lastCall![0]).toMatchObject({ [key]: 1.3 });
      expect(dialog.querySelector(`[data-value=${name}]`)!.textContent).toBe('130%');
    }
    dialog.remove();
  });

  it('credits the rates source', () => {
    const { dialog } = open(vi.fn(), { status: async () => ({ asOf: null, source: 'builtin' }), refresh: vi.fn() });
    const credit = dialog.querySelector<HTMLAnchorElement>('a[data-rates-credit]')!;
    expect(credit.textContent).toBe('Rates by Exchange Rate API');
    expect(credit.href).toBe('https://www.exchangerate-api.com/');
    dialog.remove();
  });
});
