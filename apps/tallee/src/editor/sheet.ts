import {
  defaultKeymap,
  deleteCharBackward,
  history,
  historyKeymap,
  isolateHistory,
  undo,
  undoDepth,
} from '@codemirror/commands';
import { Compartment, EditorSelection, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import type { EngineBridge, EngineOptions, LineResult } from '../engine-bridge';
import type { CursorDirection, EditorCommands } from './commands';
import { sheetWithResults } from './copy';
import { chipText, lineAt, moveTarget } from './motion';
import { lineKey, lineKeysField, lineWithKey } from './line-keys';
import { clearSpec, linePicks, pickedLines, pickedText } from './line-picks';
import { copyResult, currentResults, resultsField, setResults } from './results';
import { sheetTheme } from './theme';

/**
 * On Android, CodeMirror types through the EditContext API, which can show the
 * system keyboard despite inputmode="none". The phone sheet types only through
 * our keyboard, so it uses plain contenteditable instead.
 */
class PhoneEditorView extends EditorView {
  static EDIT_CONTEXT = false;
}

/** The cursor left a line that has a result (spec: "When history records"). */
export interface LineLeave {
  /** Stable while the sheet is open, through edits above the line. */
  lineKey: string;
  /** 0-based. */
  lineNumber: number;
  text: string;
  result: LineResult;
}

export interface UndoState {
  canUndo: boolean;
  /** The sheet has no text, so Clear all has nothing to do. */
  empty: boolean;
}

export interface SheetEditorOptions {
  engine: EngineBridge;
  options: EngineOptions;
  text?: string;
  /** Called with every new set of results (status bar, history, sheet list). */
  onResults?: (results: LineResult[], text: string) => void;
  /**
   * Called when the cursor leaves a line whose result is a value: Enter, a
   * move to another line, the editor losing focus, or setText. It fires once
   * the line's latest result is known.
   */
  onLineLeave?: (e: LineLeave) => void;
  /** Called after every text change (autosave). */
  onChange?: (text: string) => void;
  /** Called with the number of ticked lines whenever it changes (0 when picking ends). */
  onPicks?: (count: number) => void;
  /** Whether Undo and Clear all can do anything, whenever that changes (top bar buttons). */
  onUndoState?: (state: UndoState) => void;
  /** What clicking a result does; the clipboard by default. */
  copy?: (text: string) => void;
  /**
   * false on the phone: the sheet gets `inputmode="none"`, so the system
   * keyboard never opens and only our keyboard edits it.
   */
  systemKeyboard?: boolean;
  /** How evaluation is deferred; one animation frame by default. Tests pass their own. */
  schedule?: (run: () => void) => void;
}

/**
 * The sheet: a CodeMirror 6 editor with the results column. Every edit
 * re-evaluates the whole sheet, at most once per animation frame (spec:
 * "Engine API" -> "Tauri commands").
 */
export class SheetEditor implements EditorCommands {
  readonly view: EditorView;
  private options: EngineOptions;
  private pending = false;
  private goal: number | null = null;
  private goalAt = -1;
  /** Lines the cursor left, reported once their results are in. */
  private leftLines = new Set<string>();
  /** Holds the undo history, so opening another sheet can start a fresh one. */
  private readonly historySlot = new Compartment();
  private lastUndoState = '';
  /** Resolves when the evaluation in flight (if any) has been applied. */
  private settled: Promise<void> = Promise.resolve();

  constructor(
    parent: HTMLElement,
    private readonly config: SheetEditorOptions,
  ) {
    this.options = config.options;
    const extensions: Extension[] = [
      this.historySlot.of(history()),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      EditorView.lineWrapping,
      // On the phone, Android's long-press selection (its pop-up and the
      // magnifier bubble) is off; the 400 ms hold picks lines instead.
      ...(config.systemKeyboard === false
        ? [EditorView.domEventHandlers({ contextmenu: (e) => (e.preventDefault(), true) })]
        : []),
      resultsField,
      lineKeysField,
      linePicks(config.systemKeyboard === false),
      sheetTheme,
      EditorView.contentAttributes.of({
        'aria-label': 'Sheet',
        spellcheck: 'false',
        autocapitalize: 'off',
        autocorrect: 'off',
        // Never show the system keyboard on its own; ours is the only one (spec: "Phone keyboard").
        ...(config.systemKeyboard === false ? { inputmode: 'none', virtualkeyboardpolicy: 'manual' } : {}),
      }),
      EditorView.updateListener.of((u) => {
        this.reportUndoState(u.state);
        const picksBefore = pickedLines(u.startState);
        const picksAfter = pickedLines(u.state);
        if (picksBefore !== picksAfter && picksBefore.join() !== picksAfter.join()) {
          this.config.onPicks?.(picksAfter.length);
        }
        const before = u.startState.doc.lineAt(u.startState.selection.main.head).number;
        const after = u.state.doc.lineAt(u.state.selection.main.head).number;
        const leftKey = lineKey(u.startState, before);
        if (u.focusChanged && !u.view.hasFocus) this.leftLines.add(lineKey(u.state, after));
        else if (lineWithKey(u.state, leftKey) !== after) this.leftLines.add(leftKey);
        if (u.docChanged) {
          this.config.onChange?.(u.state.doc.toString());
          this.requestEvaluation();
        } else if (this.leftLines.size && !this.pending) {
          this.reportLeftLines();
        }
      }),
    ];
    if (config.copy) extensions.push(copyResult.of(config.copy));
    const doc = config.text ?? '';
    const View = config.systemKeyboard === false ? PhoneEditorView : EditorView;
    this.view = new View({
      parent,
      // An opened sheet starts with the cursor at the end, ready to add a line.
      state: EditorState.create({ doc, selection: EditorSelection.cursor(doc.length), extensions }),
    });
    if (config.systemKeyboard === false) this.keepSystemKeyboardHidden();
    this.reportUndoState(this.view.state);
    this.requestEvaluation();
  }

  private stopHidingKeyboard?: () => void;

  /**
   * Coming back from the app switcher, Android can show the system keyboard
   * for the focused sheet even with inputmode none (spec: "Phone keyboard").
   * The window keeps it hidden too (MainActivity); this hides it on the web side.
   */
  private keepSystemKeyboardHidden(): void {
    const hide = () => {
      if (document.visibilityState === 'hidden') return;
      const vk = (navigator as Navigator & { virtualKeyboard?: { hide(): void } }).virtualKeyboard;
      vk?.hide();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('focus', hide);
    this.stopHidingKeyboard = () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('focus', hide);
    };
  }

  get results(): LineResult[] {
    return currentResults(this.view.state);
  }

  /** The sheet with each line's result, for Copy all (spec: "Results column"). */
  copyAllText(): string {
    return sheetWithResults(this.view.state.doc.toString(), this.results);
  }

  canUndo(): boolean {
    return undoDepth(this.view.state) > 0;
  }

  /** Undo the last edit of this sheet (Clear all included). False if there was none. */
  undo(): boolean {
    return undo(this.view);
  }

  /** Empty the sheet in one step that Undo brings back. */
  clearAll(): void {
    const { state } = this.view;
    if (!state.doc.length) return;
    this.view.dispatch({
      changes: { from: 0, to: state.doc.length, insert: '' },
      selection: EditorSelection.cursor(0),
      annotations: isolateHistory.of('full'),
      userEvent: 'delete',
      scrollIntoView: true,
    });
  }

  private reportUndoState(state: EditorState): void {
    const now: UndoState = { canUndo: undoDepth(state) > 0, empty: state.doc.length === 0 };
    const key = JSON.stringify(now);
    if (key === this.lastUndoState) return;
    this.lastUndoState = key;
    this.config.onUndoState?.(now);
  }

  /** The ticked lines (1-based), empty when not picking. */
  pickedLines(): number[] {
    return pickedLines(this.view.state);
  }

  /** The ticked lines with their results, for Copy lines (spec: "Results column"). */
  copyPickedText(): string {
    return pickedText(this.view.state, this.results);
  }

  /** Stop picking: drop the ticks and the selection. */
  clearPicks(): void {
    this.view.dispatch(clearSpec(this.view.state));
  }

  /** Waits until the latest edit's results are shown. */
  async idle(): Promise<void> {
    let last: Promise<void>;
    do {
      last = this.settled;
      await last;
    } while (last !== this.settled || this.pending);
  }

  setOptions(options: EngineOptions): void {
    this.options = options;
    this.requestEvaluation();
  }

  private requestEvaluation(): void {
    if (this.pending) return;
    this.pending = true;
    const schedule = this.config.schedule ?? ((run) => requestAnimationFrame(run));
    let done!: () => void;
    const settled = new Promise<void>((r) => (done = r));
    this.settled = settled;
    schedule(() => {
      this.pending = false;
      void this.evaluate().finally(done);
    });
  }

  private async evaluate(): Promise<void> {
    const doc = this.view.state.doc;
    const text = doc.toString();
    const results = await this.config.engine.evaluateSheet(text, this.options);
    // A newer edit has its own evaluation coming; drop this stale one.
    if (this.view.state.doc !== doc) return;
    this.view.dispatch({ effects: setResults.of(results) });
    this.config.onResults?.(results, text);
    this.reportLeftLines();
  }

  private reportLeftLines(): void {
    const { state } = this.view;
    const results = currentResults(state);
    for (const key of this.leftLines) {
      const number = lineWithKey(state, key);
      const result = number === null ? undefined : results[number - 1];
      if (number !== null && result?.kind === 'value') {
        this.config.onLineLeave?.({ lineKey: key, lineNumber: number - 1, text: state.doc.line(number).text, result });
      }
    }
    this.leftLines.clear();
  }

  destroy(): void {
    this.stopHidingKeyboard?.();
    this.view.destroy();
  }

  // EditorCommands

  private replaceSelection(text: string): void {
    this.view.dispatch(this.view.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input' });
  }

  /** Paste: text at the cursor, replacing a selection; ends picking; one Undo step. */
  paste(text: string): void {
    if (!text) return;
    this.view.dispatch(this.view.state.replaceSelection(text), {
      scrollIntoView: true,
      userEvent: 'input.paste',
      annotations: isolateHistory.of('full'),
    });
  }

  insertText(text: string): void {
    this.replaceSelection(text);
  }

  insertChip(word: string): void {
    const { state } = this.view;
    const from = state.selection.main.from;
    this.replaceSelection(chipText(state.sliceDoc(from - 1, from), word));
  }

  deleteBackward(): void {
    deleteCharBackward(this.view);
  }

  enter(): void {
    this.replaceSelection('\n');
  }

  moveCursor(direction: CursorDirection): void {
    const { state } = this.view;
    const { anchor, head } = state.selection.main;
    const goal = this.goalAt === head ? this.goal : null;
    const next = moveTarget(state.doc.toString(), anchor, head, goal, direction);
    this.view.dispatch({ selection: EditorSelection.cursor(next.pos), scrollIntoView: true, userEvent: 'select' });
    this.goal = next.goal;
    this.goalAt = next.pos;
  }

  currentLine(): { text: string; number: number } {
    const { state } = this.view;
    return lineAt(state.doc.toString(), state.selection.main.head);
  }

  setText(text: string): void {
    const { state } = this.view;
    // Leaving the sheet leaves its current line; report with the results we have.
    this.leftLines.add(lineKey(state, state.doc.lineAt(state.selection.main.head).number));
    this.reportLeftLines();
    // Another sheet: its undo history starts fresh (spec: "Undo and Clear all").
    this.view.dispatch({
      changes: { from: 0, to: state.doc.length, insert: text },
      selection: EditorSelection.cursor(text.length),
      effects: this.historySlot.reconfigure([]),
    });
    this.view.dispatch({ effects: this.historySlot.reconfigure(history()) });
  }

  getText(): string {
    return this.view.state.doc.toString();
  }

  focus(): void {
    this.view.focus();
  }
}
