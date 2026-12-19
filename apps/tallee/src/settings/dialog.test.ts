// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { openSettings } from './dialog';
import { DEFAULT_SETTINGS } from './settings';

function open(onChange = vi.fn()) {
  const dialog = openSettings(document.body, { ...DEFAULT_SETTINGS }, onChange);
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
});
