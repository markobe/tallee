import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './app/theme.css';

import { createShell } from './app/shell';
import { createEngineBridge } from './engine-bridge';
import { engineOptions, loadSettings } from './settings';

const SAMPLE = '# Tallee\n12 * 3\n(1200 + 34) / 4\n// the editor lands next';

async function start() {
  const shell = createShell(document.getElementById('app')!);
  const engine = createEngineBridge();
  const settings = loadSettings();

  // Placeholder until the CodeMirror sheet lands: show the sample and its results.
  const results = await engine.evaluateSheet(SAMPLE, engineOptions(settings));
  const pre = document.createElement('pre');
  pre.style.cssText = 'margin:0;padding:16px;font:var(--sheet-size)/var(--sheet-line) var(--font-sheet)';
  pre.textContent = SAMPLE.split('\n')
    .map((line, i) => `${line.padEnd(32)}${results[i]?.display ?? ''}`)
    .join('\n');
  shell.sheet.append(pre);

  const info = await engine.engineInfo();
  shell.status.textContent = `engine ${info.engineVersion} · API ${info.apiVersion}`;
}

void start();
