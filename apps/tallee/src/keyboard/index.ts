// Track 2 (phone keyboard D). Owns everything under src/keyboard/.
import type { EditorCommands } from '../editor';
import type { DecimalSeparator } from '../engine-bridge';

export interface KeyboardOptions {
  /** Operator column on the right (default) or flipped to the left. */
  hand: 'right' | 'left';
  /** What the decimal key types: `.` for point, `,` for comma (Settings.decimalSeparator). */
  decimalSeparator: DecimalSeparator;
  /**
   * ABC layer layout (Settings → Keyboard): `hold` = F, digits carry operators on hold (default);
   * `column` = H, an operator column. "System" in Settings means the shell doesn't mount this keyboard.
   */
  abcLayout?: 'hold' | 'column';
  /** Settings height sliders: key height scale for the number layer and the ABC layer (default 1, clamped 0.7–1.5). */
  numbersHeight?: number;
  lettersHeight?: number;
}

/** Mounts the custom keyboard into `host`. It edits the sheet only through `commands`. */
export type MountKeyboard = (
  host: HTMLElement,
  commands: EditorCommands,
  options: KeyboardOptions,
) => KeyboardHandle;

export interface KeyboardHandle {
  setOptions(options: KeyboardOptions): void;
  /** Re-reads the sheet for the variable chips. Call when the sheet changes other than by a key (another sheet opened, typing elsewhere). */
  refresh(): void;
  destroy(): void;
}

export { mountKeyboard } from './keyboard';
