import { type EditorState, type Extension, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import type { LineResult } from '../engine-bridge';
import { lineWithResult } from './copy';

/**
 * Copy lines (spec: "Results column"): selecting text ticks every line it
 * touches, a tap on a tick adds or drops that line, and the ticked lines are
 * copied whole with their results.
 */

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

/** The picks with `line` added or dropped. */
export function toggled(picks: readonly number[], line: number): number[] {
  return picks.includes(line) ? picks.filter((n) => n !== line) : [...picks, line].sort((a, b) => a - b);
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

  toDOM(view: EditorView): HTMLElement {
    const tick = document.createElement('span');
    tick.className = this.picked ? 'cm-tl-pick cm-tl-picked' : 'cm-tl-pick';
    tick.setAttribute('role', 'checkbox');
    tick.setAttribute('aria-checked', String(this.picked));
    tick.setAttribute('aria-label', `Line ${this.line}`);
    tick.contentEditable = 'false';
    // mousedown, not click: preventDefault keeps the selection (and its handles) as they are.
    tick.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const next = toggled(pickedLines(view.state), this.line);
      // Dropping the last tick ends picking.
      view.dispatch({ effects: setPicks.of(next.length ? next : null) });
    });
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

export const linePicks: Extension = [picksField, tickDecorations, pickingClass];
