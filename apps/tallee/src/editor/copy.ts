import type { LineResult } from '../engine-bridge';

/** Text with spaces and digit grouping (and the decimal mark) taken out, to compare a value with its result. */
const bare = (s: string) => s.replace(/[\s,.'\u00a0\u202f]/g, '');

/** True when the line's value is only written out, so its result would just repeat it. */
function writtenOut(text: string, display: string): boolean {
  const eq = text.lastIndexOf('=');
  const colon = text.indexOf(':');
  const candidates = [text, eq >= 0 ? text.slice(eq + 1) : null, colon >= 0 ? text.slice(colon + 1) : null];
  const target = bare(display);
  return candidates.some((c) => c !== null && bare(c) === target);
}

/**
 * A line as copied with its result: `line = result` (spec: "Results column").
 * A line whose value is only written out (`s = 52km`) is copied as it is.
 */
export function lineWithResult(text: string, result: LineResult | undefined): string {
  if (result?.kind !== 'value' || !result.display || writtenOut(text, result.display)) return text;
  return `${text.trimEnd()} = ${result.display}`;
}

/** The whole sheet, each line that has a result as `line = result`. */
export function sheetWithResults(text: string, results: readonly LineResult[]): string {
  return text
    .split('\n')
    .map((line, i) => lineWithResult(line, results[i]))
    .join('\n');
}
