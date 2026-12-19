import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './app/theme.css';

import { watchRates } from './app/rates';
import { createShell } from './app/shell';
import { displayTitle } from './app/title';
import { toast } from './app/toast';
import { SheetEditor } from './editor';
import { createEngineBridge, type LineResult } from './engine-bridge';
import { mountKeyboard } from './keyboard';
import { createStores, HistoryRecorder, mountPanel } from './panel';
import { applySettings, engineOptions, loadSettings, openSettings, saveSettings, type Settings } from './settings';

const WELCOME = `# Welcome to Tallee
// Type on the left, results appear on the right.
// Tap a result to copy it; hold it to copy the whole line.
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

/** Copy to the clipboard and say what was copied. */
function copyText(text: string): void {
  void navigator.clipboard
    ?.writeText(text)
    .then(() => toast(`Copied ${text.includes('\n') ? 'the sheet' : text}`))
    .catch(() => toast('Could not copy'));
}

async function start() {
  const shell = createShell(document.getElementById('app')!);
  const engine = createEngineBridge();
  const { sheets, history } = createStores();
  let settings = loadSettings();
  applySettings(settings);
  // A touch screen gets our keyboard instead of the system one (spec: phone keyboard B).
  const touch = matchMedia('(pointer: coarse)').matches;

  // Open the last edited sheet, or start with the welcome sheet.
  const recent = (await sheets.list())[0];
  let currentId = recent ? recent.id : (await sheets.create(WELCOME)).id;
  const first = await sheets.open(currentId);
  let results: LineResult[] = [];
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let saveNow: (() => Promise<void>) | undefined;
  const recorder = new HistoryRecorder(history);

  const editor = new SheetEditor(shell.sheet, {
    engine,
    options: engineOptions(settings),
    text: first.text,
    systemKeyboard: !touch,
    copy: copyText,
    onResults: (r) => (results = r),
    onChange: (text) => {
      const id = currentId;
      clearTimeout(saveTimer);
      saveNow = async () => {
        saveNow = undefined;
        clearTimeout(saveTimer);
        await sheets.save(id, text, lastResult(results));
        panel.refresh();
      };
      saveTimer = setTimeout(() => void saveNow?.(), SAVE_DELAY_MS);
    },
    onLineLeave: (e) =>
      void recorder
        .lineLeft({ sheetId: currentId, lineKey: e.lineKey, text: e.text, result: e.result })
        .then((entry) => entry && panel.refresh()),
  });

  const title = document.createElement('span');
  title.className = 'title';
  title.textContent = displayTitle(first.title);

  const panel = mountPanel(shell.panel, {
    sheets,
    history,
    editor,
    currentSheetId: () => currentId,
    openSheet: async (id) => {
      await saveNow?.();
      const sheet = await sheets.open(id);
      editor.setText(sheet.text); // reports the line being left first
      currentId = id;
      title.textContent = displayTitle(sheet.title);
      panel.refresh();
    },
  });
  const wide = matchMedia('(min-width: 721px)');
  if (wide.matches) panel.show('sheets');

  // Top bar: ☰ toggles Sheets, the clock opens History (spec: side panel).
  const button = (label: string, text: string, onClick: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'icon-button';
    b.setAttribute('aria-label', label);
    b.textContent = text;
    b.addEventListener('click', onClick);
    return b;
  };
  const toggle = (tab: 'sheets' | 'history') => () => {
    if (!shell.panel.hidden && shell.panel.dataset.tab === tab) panel.hide();
    else {
      panel.show(tab);
      shell.panel.dataset.tab = tab;
    }
  };
  shell.topbar.append(
    button('Sheets', '☰', toggle('sheets')),
    title,
    button('History', '🕘', toggle('history')),
  );

  const keyboardOptions = (s: Settings) => ({ hand: s.keyboardHand, decimalSeparator: s.decimalSeparator });
  const keyboard = touch ? mountKeyboard(shell.keyboard, editor, keyboardOptions(settings)) : undefined;
  editor.focus();

  // New rates (downloaded in the background) change currency results.
  watchRates({ status: () => engine.ratesStatus() }, () => editor.setOptions(engineOptions(settings)));

  const info = await engine.engineInfo();
  const label = document.createElement('span');
  label.textContent = `engine ${info.engineVersion} · API ${info.apiVersion}`;
  const gear = document.createElement('button');
  gear.className = 'icon-button';
  gear.type = 'button';
  gear.textContent = 'Settings';
  gear.addEventListener('click', () =>
    openSettings(
      document.body,
      settings,
      (next) => {
        settings = next;
        saveSettings(settings);
        applySettings(settings);
        editor.setOptions(engineOptions(settings));
        keyboard?.setOptions(keyboardOptions(settings));
      },
      { status: () => engine.ratesStatus(), refresh: () => engine.refreshRates() },
    ),
  );
  const copyAll = document.createElement('button');
  copyAll.className = 'icon-button';
  copyAll.type = 'button';
  copyAll.textContent = 'Copy all';
  copyAll.addEventListener('click', () => copyText(editor.copyAllText()));
  const actions = document.createElement('span');
  actions.append(copyAll, gear);
  shell.status.append(label, actions);
}

void start();
