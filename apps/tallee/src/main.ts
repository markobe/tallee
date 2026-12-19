import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './app/theme.css';

import { createShell } from './app/shell';
import { SheetEditor } from './editor';
import { createEngineBridge } from './engine-bridge';
import { engineOptions, loadSettings, openSettings, saveSettings } from './settings';

const WELCOME = `# Welcome to Tallee
// Type on the left, results appear on the right. Click a result to copy it.
Rent: 1200 * 12
Groceries: 85 * 52
sum

5 km in miles
20% of 340
`;

// Until the Sheets panel (track 3) stores sheets, one scratch sheet is kept here.
const SCRATCH_KEY = 'tallee.scratch';

async function start() {
  const shell = createShell(document.getElementById('app')!);
  const engine = createEngineBridge();
  let settings = loadSettings();
  const phone = matchMedia('(pointer: coarse)').matches;

  const editor = new SheetEditor(shell.sheet, {
    engine,
    options: engineOptions(settings),
    text: localStorage.getItem(SCRATCH_KEY) ?? WELCOME,
    onChange: (text) => localStorage.setItem(SCRATCH_KEY, text),
    // The phone keyboard (track 2) replaces the system keyboard once it lands.
    systemKeyboard: true,
  });
  if (!phone) editor.focus();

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
    }),
  );
  shell.status.append(label, gear);
}

void start();
