import type { Settings } from './settings';

/**
 * The settings sheet (spec: "Settings"). Changes apply at once; `onChange`
 * gets the whole new settings object and the caller saves it.
 *
 * `%` as modulo is stored in Settings but not offered here until the engine
 * supports it.
 */
export function openSettings(
  host: HTMLElement,
  current: Settings,
  onChange: (settings: Settings) => void,
): HTMLElement {
  let settings = { ...current };
  const dialog = document.createElement('div');
  dialog.className = 'settings';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Settings');
  dialog.innerHTML = `
    <div class="settings-card">
      <h2>Settings</h2>
      <fieldset>
        <legend>Decimal separator</legend>
        <label><input type="radio" name="decimal" value="point"> Point <span class="settings-example">1,234.5</span></label>
        <label><input type="radio" name="decimal" value="comma"> Comma <span class="settings-example">1.234,5</span></label>
      </fieldset>
      <label class="settings-row">Decimal places
        <input type="number" name="precision" min="0" max="20" step="1" inputmode="numeric">
      </label>
      <fieldset>
        <legend>Phone keyboard operators</legend>
        <label><input type="radio" name="hand" value="right"> Right</label>
        <label><input type="radio" name="hand" value="left"> Left</label>
      </fieldset>
      <button type="button" data-action="close">Done</button>
    </div>`;
  const input = (sel: string) => dialog.querySelector<HTMLInputElement>(sel)!;
  input(`input[name=decimal][value=${settings.decimalSeparator}]`).checked = true;
  input(`input[name=hand][value=${settings.keyboardHand}]`).checked = true;
  input('input[name=precision]').value = String(settings.precision);

  dialog.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'decimal') settings = { ...settings, decimalSeparator: t.value as Settings['decimalSeparator'] };
    if (t.name === 'hand') settings = { ...settings, keyboardHand: t.value as Settings['keyboardHand'] };
    if (t.name === 'precision') {
      const n = Math.min(20, Math.max(0, Math.round(Number(t.value) || 0)));
      t.value = String(n);
      settings = { ...settings, precision: n };
    }
    onChange(settings);
  });
  const close = () => dialog.remove();
  dialog.querySelector('[data-action=close]')!.addEventListener('click', close);
  dialog.addEventListener('click', (e) => e.target === dialog && close());
  dialog.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  host.append(dialog);
  return dialog;
}
