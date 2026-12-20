import {
  EditorSelection,
  EditorState,
  type Extension,
  Prec,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type TransactionSpec,
} from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, WidgetType } from '@codemirror/view';
import type { LineResult } from '../engine-bridge';
import { lineWithResult } from './copy';

/**
 * Copy lines (spec: "Results column"): picked lines are one block of whole
 * lines. Selecting text (or, on the phone, holding a line for 400 ms) starts
 * a pick; tapping a line below or above extends it, tapping an end line drops
 * it; the ticked lines are copied whole with their results.
 */

/** How long a finger must rest on a line to pick it (phone). */
export const HOLD_MS = 400;
/** A finger that moves further than this is scrolling, not holding. */
const HOLD_SLOP_PX = 10;

/** Replace the ticked lines (1-based, sorted), or stop picking with null. */
export const setPicks = StateEffect.define<number[] | null>();

/** The ticked lines, or null when not picking. */
export const picksField = StateField.define<number[] | null>({
  create: () => null,
  update(picks, tr) {
    for (const e of tr.effects) if (e.is(setPicks)) return e.value;
    if (tr.docChanged) return null;
    if (tr.selection) {
      const touched = new Set<number>();
      for (const r of tr.selection.ranges) {
        if (r.empty) continue;
        const first = tr.state.doc.lineAt(r.from).number;
        const last = tr.state.doc.lineAt(r.to).number;
        for (let n = first; n <= last; n++) touched.add(n);
      }
      return touched.size ? [...touched].sort((a, b) => a - b) : null;
    }
    return picks;
  },
});

export function pickedLines(state: EditorState): number[] {
  return state.field(picksField, false) ?? [];
}

/** Pick lines `first`..`last` (1-based): ticks, plus a selection over exactly those lines. */
export function pickSpec(state: EditorState, first: number, last: number): TransactionSpec {
  if (first > last) return clearSpec(state);
  const lines = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return {
    effects: setPicks.of(lines),
    selection: EditorSelection.range(state.doc.line(first).from, state.doc.line(last).to),
  };
}

/** End picking: no ticks, the selection collapsed to its head. */
export function clearSpec(state: EditorState): TransactionSpec {
  return { effects: setPicks.of(null), selection: EditorSelection.cursor(state.selection.main.head) };
}

/** A tap on line `n` while picking: extend the block to it, or drop it if it's an end line. */
export function tapSpec(state: EditorState, n: number): TransactionSpec | null {
  const picks = pickedLines(state);
  if (!picks.length) return pickSpec(state, n, n);
  const first = picks[0]!;
  const last = picks[picks.length - 1]!;
  if (n > last) return pickSpec(state, first, n);
  if (n < first) return pickSpec(state, n, last);
  if (n === last) return pickSpec(state, first, last - 1);
  if (n === first) return pickSpec(state, first + 1, last);
  return null; // a middle line: nothing to do
}

/** The ticked lines as copied: `line = result`, one per line, in sheet order. */
export function pickedText(state: EditorState, results: readonly LineResult[]): string {
  return pickedLines(state)
    .map((n) => lineWithResult(state.doc.line(n).text, results[n - 1]))
    .join('\n');
}

class TickWidget extends WidgetType {
  constructor(
    readonly line: number,
    readonly picked: boolean,
  ) {
    super();
  }

  eq(other: TickWidget): boolean {
    return other.line === this.line && other.picked === this.picked;
  }

  toDOM(): HTMLElement {
    const tick = document.createElement('span');
    tick.className = this.picked ? 'cm-tl-pick cm-tl-picked' : 'cm-tl-pick';
    tick.setAttribute('role', 'checkbox');
    tick.setAttribute('aria-checked', String(this.picked));
    tick.setAttribute('aria-label', `Line ${this.line}`);
    tick.contentEditable = 'false';
    // Taps are handled for the whole row by pickTaps below.
    return tick;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const pickedLine = Decoration.line({ class: 'cm-tl-picked-line' });

const tickDecorations = EditorView.decorations.compute([picksField], (state): DecorationSet => {
  const picks = state.field(picksField);
  if (!picks) return Decoration.none;
  const builder = new RangeSetBuilder<Decoration>();
  for (let n = 1; n <= state.doc.lines; n++) {
    const from = state.doc.line(n).from;
    if (picks.includes(n)) builder.add(from, from, pickedLine);
    builder.add(from, from, Decoration.widget({ widget: new TickWidget(n, picks.includes(n)), side: -1 }));
  }
  return builder.finish();
});

/** `cm-tl-picking` on the editor while picking, so the theme can hide the partial text highlight. */
const pickingClass = EditorView.editorAttributes.compute([picksField], (state) =>
  state.field(picksField) ? { class: 'cm-tl-picking' } : ({} as Record<string, string>),
);

/** The line (1-based) under a pointer event, from the row it hit. */
function lineOf(view: EditorView, e: MouseEvent): number | null {
  const row = (e.target as Element | null)?.closest?.('.cm-line');
  let pos: number | null = null;
  if (row && view.contentDOM.contains(row)) pos = view.posAtDOM(row);
  else pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
  return pos === null ? null : view.state.doc.lineAt(pos).number;
}

/**
 * While picking, a tap anywhere on a row (tick, text or result) adjusts the
 * pick instead of moving the cursor or copying a result. On the phone, a
 * finger resting on a line for HOLD_MS picks it.
 */
const pickTaps = (phone: boolean) =>
  ViewPlugin.fromClass(
    class {
      private swallowClick = false;
      /** The finger that just picked a line by holding is still down: its release is not a tap. */
      private held = false;
      private hold: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | null = null;
      private readonly listeners: [string, (e: Event) => void][];

      constructor(readonly view: EditorView) {
        const picking = () => view.state.field(picksField) !== null;
        this.listeners = [
          [
            'pointerdown',
            (e) => {
              const p = e as PointerEvent;
              this.held = false;
              if (picking()) {
                // Keep the result's own press-and-hold copy out of it.
                e.stopPropagation();
                return;
              }
              const target = p.target as Element | null;
              if (!phone || p.pointerType !== 'touch' || target?.closest?.('.cm-tl-result, .cm-tl-pick')) return;
              this.cancelHold();
              const n = lineOf(view, p);
              if (n === null) return;
              this.hold = {
                x: p.clientX,
                y: p.clientY,
                timer: setTimeout(() => {
                  this.hold = null;
                  this.held = true;
                  view.dispatch(pickSpec(view.state, n, n));
                  navigator.vibrate?.(15);
                }, HOLD_MS),
              };
            },
          ],
          [
            'pointermove',
            (e) => {
              const p = e as PointerEvent;
              if (this.hold && Math.hypot(p.clientX - this.hold.x, p.clientY - this.hold.y) > HOLD_SLOP_PX) {
                this.cancelHold();
              }
            },
          ],
          ['pointerup', () => this.cancelHold()],
          ['pointercancel', () => this.cancelHold()],
          [
            'mousedown',
            (e) => {
              if (this.held) {
                // The mouse events that follow a held finger's release.
                this.held = false;
                e.preventDefault();
                e.stopPropagation();
                this.swallowClick = true;
                return;
              }
              if (!picking()) return;
              const n = lineOf(view, e as MouseEvent);
              if (n === null) return;
              e.preventDefault();
              e.stopPropagation();
              this.swallowClick = true;
              const spec = tapSpec(view.state, n);
              if (spec) view.dispatch(spec);
            },
          ],
          [
            'click',
            (e) => {
              if (!this.swallowClick) return;
              this.swallowClick = false;
              e.preventDefault();
              e.stopPropagation();
            },
          ],
        ];
        for (const [type, fn] of this.listeners) view.contentDOM.addEventListener(type, fn, true);
      }

      cancelHold() {
        if (this.hold) clearTimeout(this.hold.timer);
        this.hold = null;
      }

      destroy() {
        this.cancelHold();
        for (const [type, fn] of this.listeners) this.view.contentDOM.removeEventListener(type, fn, true);
      }
    },
  );

/** On the phone a selection always covers whole lines, so its handles sit at line ends. */
const snapToLines = EditorState.transactionFilter.of((tr) => {
  if (!tr.selection || tr.docChanged) return tr;
  const r = tr.selection.main;
  if (r.empty) return tr;
  const doc = tr.newDoc;
  let from = r.from;
  let to = r.to;
  // A range that ends at the very start of a line doesn't take that line.
  if (to > from && to === doc.lineAt(to).from) to -= 1;
  if (from < to && from === doc.lineAt(from).to) from += 1;
  from = doc.lineAt(from).from;
  to = doc.lineAt(Math.max(from, to)).to;
  if (from === r.from && to === r.to) return tr;
  const forward = r.head >= r.anchor;
  return [tr, { selection: forward ? EditorSelection.range(from, to) : EditorSelection.range(to, from), sequential: true }];
});

/**
 * While picking, a tap that the WebView turns into a caret move (Android
 * sometimes places the caret before our mousedown handler runs) must not end
 * the pick: the selection goes back over the picked lines.
 */
const keepPickOnStrayTaps = EditorState.transactionFilter.of((tr) => {
  const picks = tr.startState.field(picksField, false);
  if (!picks || !tr.selection || tr.docChanged || !tr.isUserEvent('select.pointer')) return tr;
  if (tr.effects.some((e) => e.is(setPicks)) || !tr.selection.main.empty) return tr;
  const doc = tr.startState.doc;
  const range = EditorSelection.range(doc.line(picks[0]!).from, doc.line(picks[picks.length - 1]!).to);
  return [tr, { selection: range, effects: setPicks.of(picks), sequential: true }];
});

const escapeEndsPicking = Prec.high(
  keymap.of([
    {
      key: 'Escape',
      run: (view) => {
        if (view.state.field(picksField) === null) return false;
        view.dispatch(clearSpec(view.state));
        return true;
      },
    },
  ]),
);

/** Line picking. `phone` adds the 400 ms hold and whole-line snapping. */
export function linePicks(phone: boolean): Extension {
  return [
    picksField,
    tickDecorations,
    pickingClass,
    pickTaps(phone),
    escapeEndsPicking,
    keepPickOnStrayTaps,
    phone ? snapToLines : [],
  ];
}
