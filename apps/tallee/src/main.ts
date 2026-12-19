import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './app/theme.css';

import { watchRates } from './app/rates';
import { Autosave } from './app/autosave';
import { isPhoneScreen } from './app/screen';
import { createShell } from './app/shell';
import { showTitle } from './app/title';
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
function copyText(text: string, note = `Copied ${text.includes('\n') ? 'the sheet' : text}`): void {
  void navigator.clipboard
    ?.writeText(text)
    .then(() => toast(note))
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
  const firstId = recent ? recent.id : (await sheets.create(WELCOME)).id;
  const first = await sheets.open(firstId);
  let results: LineResult[] = [];
  const recorder = new HistoryRecorder(history);

  // Set once the bottom bar exists: shows Copy N lines while lines are ticked.
  let showPicks: (count: number) => void = () => {};
  const editor = new SheetEditor(shell.sheet, {
    engine,
    options: engineOptions(settings),
    text: first.text,
    systemKeyboard: !touch,
    copy: (text) => copyText(text),
    onPicks: (n) => showPicks(n),
    onResults: (r) => (results = r),
    onChange: (text) => autosave.edited(text),
    onLineLeave: (e) =>
      void recorder
        .lineLeft({ sheetId: autosave.currentId, lineKey: e.lineKey, text: e.text, result: e.result })
        .then((entry) => entry && panel.refresh()),
  });

  // Saves as you type, and never writes one sheet's text into another (spec: "Autosave").
  const autosave = new Autosave(
    sheets,
    editor,
    {
      delayMs: SAVE_DELAY_MS,
      lastResult: () => lastResult(results),
      // The top bar follows the title as you type (spec: "Phone screen layout").
      onSaved: (meta) => {
        if (meta.id === autosave.currentId) setTitle(meta);
        panel.refresh();
      },
    },
    firstId,
  );

  const title = document.createElement('span');
  title.className = 'title';
  const setTitle = showTitle(title);
  setTitle(first);

  const panel = mountPanel(shell.panel, {
    sheets,
    history,
    editor,
    currentSheetId: () => autosave.currentId,
    openSheet: async (id) => {
      const sheet = await autosave.open(id); // saves the sheet being left first
      setTitle(sheet);
      panel.refresh();
    },
  });
  // Docked beside the sheet on a big screen; on a phone it's an overlay, opened from ☰.
  if (!isPhoneScreen()) panel.show('sheets');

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
  // Copy lines (spec: "Results column"): shown instead of Copy all while lines are ticked.
  const copyLines = document.createElement('button');
  copyLines.className = 'icon-button accent';
  copyLines.type = 'button';
  copyLines.hidden = true;
  // mousedown keeps the sheet's selection while the button is pressed.
  copyLines.addEventListener('mousedown', (e) => e.preventDefault());
  copyLines.addEventListener('click', () => {
    const n = editor.pickedLines().length;
    copyText(editor.copyPickedText(), n === 1 ? 'Copied 1 line' : `Copied ${n} lines`);
    editor.clearPicks();
  });
  const cancelPicks = document.createElement('button');
  cancelPicks.className = 'icon-button';
  cancelPicks.type = 'button';
  cancelPicks.hidden = true;
  cancelPicks.textContent = '✕';
  cancelPicks.setAttribute('aria-label', 'Stop picking lines');
  cancelPicks.addEventListener('mousedown', (e) => e.preventDefault());
  cancelPicks.addEventListener('click', () => editor.clearPicks());
  showPicks = (n) => {
    copyLines.hidden = cancelPicks.hidden = n === 0;
    copyAll.hidden = n > 0;
    copyLines.textContent = n === 1 ? 'Copy 1 line' : `Copy ${n} lines`;
    copyLines.disabled = n === 0;
  };
  showPicks(editor.pickedLines().length);
  const actions = document.createElement('span');
  actions.append(copyLines, cancelPicks, copyAll, gear);
  shell.status.append(label, actions);
}

void start();
