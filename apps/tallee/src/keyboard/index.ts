// Track 2 (phone keyboard B). Owns everything under src/keyboard/.
import type { EditorCommands } from '../editor';

export interface KeyboardOptions {
  /** Operator column on the right (default) or flipped to the left. */
  hand: 'right' | 'left';
}

/** Mounts the custom keyboard into `host`. It edits the sheet only through `commands`. */
export type MountKeyboard = (
  host: HTMLElement,
  commands: EditorCommands,
  options: KeyboardOptions,
) => KeyboardHandle;

export interface KeyboardHandle {
  setOptions(options: KeyboardOptions): void;
  destroy(): void;
}
