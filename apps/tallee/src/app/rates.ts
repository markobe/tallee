import type { RatesStatus } from '../engine-bridge';

/** How soon to look again after asking, to catch a background refresh. */
const RECHECK_MS = 15_000;

export interface RatesWatchEnv {
  doc?: EventTarget & { visibilityState: DocumentVisibilityState };
  later?: (run: () => void) => void;
}

/**
 * Asks the engine for the rates status on start and whenever the app comes
 * back to the foreground; asking also starts a background refresh when the
 * table is an hour old (spec: "Currency"). Calls `onChange` when the table
 * the engine uses has changed, so the sheet can be evaluated again.
 */
export function watchRates(
  rates: { status(): Promise<RatesStatus> },
  onChange: (status: RatesStatus) => void,
  env: RatesWatchEnv = {},
): void {
  const doc = env.doc ?? document;
  const later = env.later ?? ((run) => setTimeout(run, RECHECK_MS));
  let last: RatesStatus | undefined;

  const check = async (recheck: boolean) => {
    const status = await rates.status().catch(() => undefined);
    if (!status) return;
    if (last && (status.asOf !== last.asOf || status.source !== last.source)) onChange(status);
    last = status;
    if (recheck) later(() => void check(false));
  };

  void check(true);
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') void check(true);
  });
}
