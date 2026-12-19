import { type EditorState, Facet, type Range, StateEffect, StateField, type Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import type { LineResult } from '../engine-bridge';
import { lineWithResult } from './copy';

/** How long a press on a result must last to copy the whole line. */
const LONG_PRESS_MS = 500;

/** New results for the whole sheet, one per line, from the engine. */
export const setResults = StateEffect.define<LineResult[]>();

/** Shows a line's result in the results column; clicking it copies it. */
class ResultWidget extends WidgetType {
  constructor(readonly display: string) {
    super();
  }
  eq(other: ResultWidget) {
    return other.display === this.display;
  }
  toDOM(view: EditorView) {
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
export function resultDecorations(doc: Text, results: readonly LineResult[]): DecorationSet {
  const decos: Range<Decoration>[] = [];
  const n = Math.min(doc.lines, results.length);
  for (let i = 0; i < n; i++) {
    const line = doc.line(i + 1);
    const r = results[i];
    const cls = lineClass[r.kind];
    if (cls) decos.push(Decoration.line({ class: cls }).range(line.from));
    if (r.kind === 'value' && r.display) {
      decos.push(Decoration.widget({ widget: new ResultWidget(r.display), side: -1 }).range(line.from));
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
  decorations: DecorationSet;
}

export const resultsField = StateField.define<ResultsState>({
  create: () => ({ results: [], decorations: Decoration.none }),
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(setResults)) return { results: e.value, decorations: resultDecorations(tr.state.doc, e.value) };
    }
    // Until fresh results arrive, keep the old ones in place as the text moves.
    return tr.docChanged ? { ...value, decorations: value.decorations.map(tr.changes) } : value;
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decorations),
});

export function currentResults(state: EditorState): LineResult[] {
  return state.field(resultsField).results;
}
