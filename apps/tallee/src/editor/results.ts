import { type EditorState, Facet, type Range, StateEffect, StateField, type Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import type { LineResult } from '../engine-bridge';
import { lineWithResult } from './copy';

/** How long a press on a result must last to copy the whole line. */
const LONG_PRESS_MS = 500;

/** New results for the whole sheet, one per line, from the engine. */
export const setResults = StateEffect.define<LineResult[]>();

/** How many result characters fit in the results column (measured from the layout). */
export const setResultChars = StateEffect.define<number>();

/** The result column's horizontal padding (12 px left + 24 px right, see theme.ts). */
const RESULT_PADDING_PX = 36;

/** Result characters that fit in a column `columnPx` wide, for a monospace `charPx`. */
export function resultColumnChars(columnPx: number, charPx: number): number {
  if (!(columnPx > 0 && charPx > 0)) return Infinity;
  return Math.floor((columnPx - RESULT_PADDING_PX) / charPx);
}

/** Shows a line's result in the results column; clicking it copies it. */
class ResultWidget extends WidgetType {
  /** `below`: too wide for the column, so it gets its own row under the line. */
  constructor(
    readonly display: string,
    readonly below = false,
  ) {
    super();
  }
  eq(other: ResultWidget) {
    return other.display === this.display && other.below === this.below;
  }
  toDOM(view: EditorView) {
    const el = this.button(view);
    if (!this.below) return el;
    const row = document.createElement('div');
    row.className = 'cm-tl-result-below';
    row.append(el);
    return row;
  }
  private button(view: EditorView) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'cm-tl-result';
    el.textContent = this.display;
    el.title = 'Copy';
    el.addEventListener('mousedown', (e) => e.preventDefault()); // keep the cursor where it is
    const copied = (text: string) => {
      view.state.facet(copyResult)(text);
      el.classList.add('cm-tl-copied');
      setTimeout(() => el.classList.remove('cm-tl-copied'), 600);
    };
    // A tap copies the result; holding copies the whole line with it.
    let timer: ReturnType<typeof setTimeout> | undefined;
    let longPressed = false;
    el.addEventListener('pointerdown', () => {
      longPressed = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        longPressed = true;
        const line = view.state.doc.lineAt(view.posAtDOM(el));
        copied(lineWithResult(line.text, currentResults(view.state)[line.number - 1]));
      }, LONG_PRESS_MS);
    });
    for (const end of ['pointerup', 'pointercancel', 'pointerleave']) {
      el.addEventListener(end, () => clearTimeout(timer));
    }
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('click', () => {
      if (longPressed) {
        longPressed = false;
        return;
      }
      copied(this.display);
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

/** What a click on a result does. Defaults to the clipboard. */
export const copyResult = Facet.define<(text: string) => void, (text: string) => void>({
  combine: (values) =>
    values[0] ??
    ((text: string) => {
      void navigator.clipboard?.writeText(text);
    }),
});

const lineClass: Partial<Record<LineResult['kind'], string>> = {
  header: 'cm-tl-header-line',
  comment: 'cm-tl-comment-line',
  error: 'cm-tl-error-line',
};

/** Decorations for results: line classes, result widgets and syntax spans. */
export function resultDecorations(doc: Text, results: readonly LineResult[], fit = Infinity): DecorationSet {
  const decos: Range<Decoration>[] = [];
  const n = Math.min(doc.lines, results.length);
  for (let i = 0; i < n; i++) {
    const line = doc.line(i + 1);
    const r = results[i];
    const cls = lineClass[r.kind];
    if (cls) decos.push(Decoration.line({ class: cls }).range(line.from));
    if (r.kind === 'value' && r.display && r.display.length > fit) {
      // Too wide for the column: its own row under the line (spec: "Results column").
      decos.push(
        Decoration.widget({
          widget: new ResultWidget(r.display, true),
          side: 1,
          block: true,
        }).range(line.to),
      );
    } else if (r.kind === 'value' && r.display) {
      decos.push(
        Decoration.widget({
          widget: new ResultWidget(r.display),
          side: -1,
        }).range(line.from),
      );
    }
    for (const s of r.spans) {
      const from = line.from + Math.max(0, s.start);
      const to = line.from + Math.min(line.length, s.end);
      if (to > from) decos.push(Decoration.mark({ class: `cm-tl-${s.kind}` }).range(from, to));
    }
  }
  return Decoration.set(decos, true);
}

interface ResultsState {
  results: LineResult[];
  /** Result characters that fit in the column. */
  fit: number;
  decorations: DecorationSet;
}

export const resultsField = StateField.define<ResultsState>({
  create: () => ({
    results: [],
    fit: Infinity,
    decorations: Decoration.none,
  }),
  update(value, tr) {
    let next: ResultsState | null = null;
    for (const e of tr.effects) {
      if (e.is(setResults)) next = { ...(next ?? value), results: e.value };
      if (e.is(setResultChars) && e.value !== (next ?? value).fit) next = { ...(next ?? value), fit: e.value };
    }
    if (next)
      return {
        ...next,
        decorations: resultDecorations(tr.state.doc, next.results, next.fit),
      };
    // Until fresh results arrive, keep the old ones in place as the text moves.
    return tr.docChanged ? { ...value, decorations: value.decorations.map(tr.changes) } : value;
  },
  provide: (f) => [EditorView.decorations.from(f, (v) => v.decorations), measureResultColumn()],
});

/** Measures how many result characters fit whenever the layout changes. */
function measureResultColumn() {
  return ViewPlugin.define((view) => {
    const measure = () =>
      view.requestMeasure({
        read: (v) => {
          const column = parseFloat(getComputedStyle(v.contentDOM).getPropertyValue('--results-width'));
          return resultColumnChars(column, v.defaultCharacterWidth);
        },
        write: (fit, v) => {
          // Not inside an update: dispatch once the measure cycle is done.
          if (fit !== v.state.field(resultsField).fit)
            queueMicrotask(() => v.dispatch({ effects: setResultChars.of(fit) }));
        },
      });
    measure();
    return {
      update: (u) => (u.geometryChanged || u.viewportChanged ? measure() : undefined),
    };
  });
}

export function currentResults(state: EditorState): LineResult[] {
  return state.field(resultsField).results;
}
