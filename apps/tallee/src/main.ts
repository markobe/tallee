import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './app/theme.css';

import { createShell } from './app/shell';
import { SheetEditor } from './editor';
import { createEngineBridge, type LineResult } from './engine-bridge';
import { mountKeyboard } from './keyboard';
import { createStores } from './panel';
import { engineOptions, loadSettings, openSettings, saveSettings, type Settings } from './settings';

const WELCOME = `# Welcome to Tallee
// Type on the left, results appear on the right. Tap a result to copy it.
Rent: 1200 * 12
Groceries: 85 * 52
sum

5 km in miles
20% of 340
`;

const SAVE_DELAY_MS = 400;

/** The result shown in the sheet list: the last line that has one. */
function lastResult(results: LineResult[]): string {
  return [...results].reverse().find((r) => r.kind === 'value')?.display ?? '';
}

async function start() {
  const shell = createShell(document.getElementById('app')!);
  const engine = createEngineBridge();
  const { sheets } = createStores();
  let settings = loadSettings();
  // A touch screen gets our keyboard instead of the system one (spec: phone keyboard B).
  const touch = matchMedia('(pointer: coarse)').matches;

  // Open the last edited sheet, or start with the welcome sheet.
  const recent = (await sheets.list())[0];
  const current = recent ? await sheets.open(recent.id) : { ...(await sheets.create(WELCOME)), text: WELCOME };
  let results: LineResult[] = [];
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  const editor = new SheetEditor(shell.sheet, {
    engine,
    options: engineOptions(settings),
    text: current.text,
    systemKeyboard: !touch,
    onResults: (r) => (results = r),
    onChange: (text) => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => void sheets.save(current.id, text, lastResult(results)), SAVE_DELAY_MS);
    },
  });

  const keyboardOptions = (s: Settings) => ({ hand: s.keyboardHand, decimalSeparator: s.decimalSeparator });
  const keyboard = touch ? mountKeyboard(shell.keyboard, editor, keyboardOptions(settings)) : undefined;
  editor.focus();

  const info = await engine.engineInfo();
  const label = document.createElement('span');
  label.textContent = `engine ${info.engineVersion} · API ${info.apiVersion}`;
  const gear = document.createElement('button');
  gear.className = 'icon-button';
  gear.type = 'button';
  gear.textContent = 'Settings';
  gear.addEventListener('click', () =>
    openSettings(document.body, settings, (next) => {
      settings = next;
      saveSettings(settings);
      editor.setOptions(engineOptions(settings));
      keyboard?.setOptions(keyboardOptions(settings));
    }),
  );
  shell.status.append(label, gear);
}

void start();
