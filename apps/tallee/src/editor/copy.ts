import type { LineResult } from '../engine-bridge';

/** A line as copied with its result: `line = result` (spec: "Results column"). */
export function lineWithResult(text: string, result: LineResult | undefined): string {
  return result?.kind === 'value' && result.display ? `${text.trimEnd()} = ${result.display}` : text;
}

/** The whole sheet, each line that has a result as `line = result`. */
export function sheetWithResults(text: string, results: readonly LineResult[]): string {
  return text
    .split('\n')
    .map((line, i) => lineWithResult(line, results[i]))
    .join('\n');
}
