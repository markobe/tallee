import type { RatesStatus } from '../engine-bridge';
import type { Settings } from './settings';

/** Where currency rates come from, and a way to refresh them (EngineBridge). */
export interface RatesControl {
  status(): Promise<RatesStatus>;
  refresh(): Promise<RatesStatus>;
}

function describeRates(r: RatesStatus): string {
  if (r.source === 'builtin' || r.asOf === null) return 'Built-in rates (no download yet)';
  const when = new Date(r.asOf * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return `${r.source === 'live' ? 'Updated' : 'Cached, updated'} ${when}`;
}

/**
 * The settings sheet (spec: "Settings"). Changes apply at once; `onChange`
 * gets the whole new settings object and the caller saves it.
 */
export function openSettings(
  host: HTMLElement,
  current: Settings,
  onChange: (settings: Settings) => void,
  rates?: RatesControl,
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
      <fieldset>
        <legend>% between two numbers</legend>
        <label><input type="radio" name="percent" value="percent"> Percent <span class="settings-example">100 + 10% = 110</span></label>
        <label><input type="radio" name="percent" value="modulo"> Modulo <span class="settings-example">10 % 3 = 1</span></label>
      </fieldset>
      <fieldset>
        <legend>Number format</legend>
        <label><input type="radio" name="format" value="auto"> Auto <span class="settings-example">64 GB/s</span></label>
        <label><input type="radio" name="format" value="scientific"> Scientific <span class="settings-example">6.4 × 10¹⁰ B/s</span></label>
        <label><input type="radio" name="format" value="engineering"> Engineering <span class="settings-example">64 × 10⁹ B/s</span></label>
      </fieldset>
      <label class="settings-row">Decimal places
        <input type="number" name="precision" min="0" max="20" step="1" inputmode="numeric">
      </label>
      <fieldset class="settings-segmented">
        <legend>Text size</legend>
        <label><input type="radio" name="font" value="small"> Small</label>
        <label><input type="radio" name="font" value="medium"> Medium</label>
        <label><input type="radio" name="font" value="large"> Large</label>
      </fieldset>
      <fieldset>
        <legend>Phone keyboard</legend>
        <label><input type="radio" name="keyboard" value="F"> F <span class="settings-example">Tallee, the default</span></label>
        <label><input type="radio" name="keyboard" value="H"> H <span class="settings-example">Tallee</span></label>
        <label><input type="radio" name="keyboard" value="system"> System <span class="settings-example">Android's keyboard</span></label>
      </fieldset>
      <fieldset>
        <legend>Phone keyboard operators</legend>
        <label><input type="radio" name="hand" value="right"> Right</label>
        <label><input type="radio" name="hand" value="left"> Left</label>
      </fieldset>
      <fieldset>
        <legend>Phone keyboard height</legend>
        <label class="settings-slider"><span class="settings-slider-name">Numbers</span><input type="range" name="numbers-height" min="0.7" max="1.5" step="0.05"> <span data-value="numbers-height"></span></label>
        <label class="settings-slider"><span class="settings-slider-name">ABC</span><input type="range" name="letters-height" min="0.7" max="1.5" step="0.05"> <span data-value="letters-height"></span></label>
      </fieldset>
      <div class="settings-row settings-rates" ${rates ? '' : 'hidden'}>
        <span data-rates>Currency rates…</span>
        <button type="button" class="icon-button" data-action="refresh-rates">Refresh</button>
      </div>
      <a class="settings-credit" data-rates-credit href="https://www.exchangerate-api.com/" target="_blank" rel="noopener" ${rates ? '' : 'hidden'}>Rates by Exchange Rate API</a>
      <button type="button" data-action="close">Done</button>
    </div>`;
  const input = (sel: string) => dialog.querySelector<HTMLInputElement>(sel)!;
  input(`input[name=decimal][value=${settings.decimalSeparator}]`).checked = true;
  input(`input[name=hand][value=${settings.keyboardHand}]`).checked = true;
  input(`input[name=font][value=${settings.fontSize}]`).checked = true;
  input(`input[name=keyboard][value=${settings.keyboard}]`).checked = true;
  input(`input[name=percent][value=${settings.percentMeaning}]`).checked = true;
  input(`input[name=format][value=${settings.numberFormat}]`).checked = true;
  input('input[name=precision]').value = String(settings.precision);
  const sliders = { 'numbers-height': 'numbersHeight', 'letters-height': 'lettersHeight' } as const;
  const showHeight = (name: keyof typeof sliders, v: number) =>
    (dialog.querySelector<HTMLElement>(`[data-value=${name}]`)!.textContent = `${Math.round(v * 100)}%`);
  for (const [name, key] of Object.entries(sliders) as [keyof typeof sliders, 'numbersHeight' | 'lettersHeight'][]) {
    input(`input[name=${name}]`).value = String(settings[key]);
    showHeight(name, settings[key]);
  }
  // Sliders report while they move, so the keyboard resizes live.
  dialog.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (!(t.name in sliders)) return;
    const name = t.name as keyof typeof sliders;
    const v = Number(t.value);
    showHeight(name, v);
    settings = { ...settings, [sliders[name]]: v };
    onChange(settings);
  });

  dialog.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'decimal') settings = { ...settings, decimalSeparator: t.value as Settings['decimalSeparator'] };
    if (t.name === 'percent') settings = { ...settings, percentMeaning: t.value as Settings['percentMeaning'] };
    if (t.name === 'format') settings = { ...settings, numberFormat: t.value as Settings['numberFormat'] };
    if (t.name === 'font') settings = { ...settings, fontSize: t.value as Settings['fontSize'] };
    if (t.name === 'keyboard') settings = { ...settings, keyboard: t.value as Settings['keyboard'] };
    if (t.name === 'hand') settings = { ...settings, keyboardHand: t.value as Settings['keyboardHand'] };
    if (t.name === 'precision') {
      const n = Math.min(20, Math.max(0, Math.round(Number(t.value) || 0)));
      t.value = String(n);
      settings = { ...settings, precision: n };
    }
    onChange(settings);
  });
  if (rates) {
    const label = dialog.querySelector<HTMLElement>('[data-rates]')!;
    const button = dialog.querySelector<HTMLButtonElement>('[data-action=refresh-rates]')!;
    const show = (p: Promise<RatesStatus>) =>
      p.then((r) => (label.textContent = describeRates(r))).catch(() => (label.textContent = 'Rates unavailable'));
    void show(rates.status());
    button.addEventListener('click', () => {
      button.disabled = true;
      label.textContent = 'Refreshing…';
      void show(rates.refresh()).finally(() => (button.disabled = false));
    });
  }
  const close = () => dialog.remove();
  dialog.querySelector('[data-action=close]')!.addEventListener('click', close);
  dialog.addEventListener('click', (e) => e.target === dialog && close());
  dialog.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  host.append(dialog);
  return dialog;
}
