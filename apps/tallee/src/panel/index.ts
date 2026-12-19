import type { EditorCommands } from '../editor';
import type { HistoryStore, SheetStore } from './types';

export * from './types';
export { MemoryHistoryStore, MemorySheetStore } from './memory-stores';

export interface PanelDeps {
  sheets: SheetStore;
  history: HistoryStore;
  /** Inserting a history result or expression goes through the editor. */
  editor: EditorCommands;
  /** Called when the user opens a sheet from the list. */
  openSheet(id: string): void;
}

/** Mounts the side panel into `host`. Track 3 implements this. */
export type MountPanel = (host: HTMLElement, deps: PanelDeps) => PanelHandle;

export interface PanelHandle {
  show(tab: 'sheets' | 'history'): void;
  hide(): void;
  destroy(): void;
}
