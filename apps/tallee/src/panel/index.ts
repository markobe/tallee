import { invoke } from '@tauri-apps/api/core';
import type { EditorCommands } from '../editor';
import { isTauri } from '../engine-bridge';
import { type Disk, KeyValueDisk, localStorageKeyValue, TauriDisk } from './disk';
import { FileHistoryStore, FileSheetStore } from './file-stores';
import type { HistoryStore, SheetStore } from './types';

export * from './types';
export { MemoryHistoryStore, MemorySheetStore } from './memory-stores';
export { FileHistoryStore, FileSheetStore } from './file-stores';
export { type Disk, KeyValueDisk, MemoryDisk, TauriDisk } from './disk';
export { isPhoneScreen, mountPanel, PHONE_QUERY, type PanelOptions } from './panel';
export { HistoryRecorder, type LineLeft } from './recorder';

function defaultDisk(): Disk {
  return isTauri() ? new TauriDisk(invoke) : new KeyValueDisk(localStorageKeyValue());
}

/**
 * The on-device stores: files in the app's data folder inside the app,
 * localStorage in the browser dev build.
 */
export function createStores(disk: Disk = defaultDisk()): { sheets: SheetStore; history: HistoryStore } {
  return { sheets: new FileSheetStore(disk), history: new FileHistoryStore(disk) };
}

export interface PanelDeps {
  sheets: SheetStore;
  history: HistoryStore;
  /** Inserting a history result or expression goes through the editor. */
  editor: EditorCommands;
  /** Called when the user opens a sheet from the list. */
  openSheet(id: string): void;
  /** The sheet open in the editor, highlighted in the list; null if none. */
  currentSheetId(): string | null;
}

/** Mounts the side panel into `host`. Track 3 implements this. */
export type MountPanel = (host: HTMLElement, deps: PanelDeps) => PanelHandle;

export interface PanelHandle {
  show(tab: 'sheets' | 'history'): void;
  hide(): void;
  /** Re-read the lists, e.g. after the shell autosaves a sheet or opens another one. */
  refresh(): void;
  destroy(): void;
}
