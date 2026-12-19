import { type EditorState, RangeSet, RangeValue, StateField, type Text } from '@codemirror/state';

/**
 * A stable key for every line, kept through edits: a line keeps its key when
 * lines are inserted or removed around it. History uses it so editing a line
 * updates that line's entry instead of adding another. Keys last for the
 * editor's lifetime; they aren't saved with the sheet.
 */
class LineKey extends RangeValue {
  constructor(readonly key: string) {
    super();
  }
  eq(other: LineKey) {
    return other.key === this.key;
  }
}
LineKey.prototype.point = true;

let counter = 0;
const newKey = () => `l${(counter++).toString(36)}`;

/** One key per line start. A key whose line was merged into another is dropped. */
function normalize(doc: Text, keys: RangeSet<LineKey>): RangeSet<LineKey> {
  const at = new Map<number, string>();
  for (let it = keys.iter(); it.value; it.next()) {
    if (!at.has(it.from)) at.set(it.from, it.value.key);
  }
  const ranges = [];
  for (let i = 1; i <= doc.lines; i++) {
    const from = doc.line(i).from;
    ranges.push(new LineKey(at.get(from) ?? newKey()).range(from));
  }
  return RangeSet.of(ranges);
}

export const lineKeysField = StateField.define<RangeSet<LineKey>>({
  create: (state) => normalize(state.doc, RangeSet.empty),
  update: (keys, tr) => (tr.docChanged ? normalize(tr.state.doc, keys.map(tr.changes)) : keys),
});

/** The key of 1-based line `number`. */
export function lineKey(state: EditorState, number: number): string {
  const from = state.doc.line(number).from;
  let key = '';
  state.field(lineKeysField).between(from, from, (f, _t, v) => {
    if (f === from) {
      key = v.key;
      return false;
    }
  });
  return key;
}

/** The 1-based line number that has `key`, or null if that line is gone. */
export function lineWithKey(state: EditorState, key: string): number | null {
  for (let it = state.field(lineKeysField).iter(); it.value; it.next()) {
    if (it.value.key === key) return state.doc.lineAt(it.from).number;
  }
  return null;
}
