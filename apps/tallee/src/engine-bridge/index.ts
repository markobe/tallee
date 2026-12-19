import { MockEngineBridge } from './mock';
import { TauriEngineBridge } from './tauri';
import type { EngineBridge } from './types';

export * from './types';
export { MockEngineBridge } from './mock';
export { TauriEngineBridge } from './tauri';

/** True inside the Tauri webview, false in a plain browser or in tests. */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** The real engine inside the app, the mock everywhere else. */
export function createEngineBridge(): EngineBridge {
  return isTauri() ? new TauriEngineBridge() : new MockEngineBridge();
}
