import { describe, expect, it, vi } from 'vitest';
import type { RatesStatus } from '../engine-bridge';
import { watchRates } from './rates';

class FakeDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = 'visible';
}

function setup(statuses: RatesStatus[]) {
  const status = vi.fn(async () => statuses.shift() ?? { asOf: null, source: 'builtin' as const });
  const onChange = vi.fn();
  const timers: (() => void)[] = [];
  const doc = new FakeDocument();
  watchRates({ status }, onChange, { doc, later: (run) => timers.push(run) });
  return { status, onChange, doc, timers };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('watchRates', () => {
  it('asks for the rates status on start and checks again shortly after', async () => {
    const { status, onChange, timers } = setup([
      { asOf: null, source: 'builtin' },
      { asOf: 1000, source: 'live' },
    ]);
    await flush();
    expect(status).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
    timers.shift()!();
    await flush();
    expect(onChange).toHaveBeenCalledWith({ asOf: 1000, source: 'live' });
  });

  it('asks again when the app comes back to the foreground', async () => {
    const { status, doc } = setup([]);
    await flush();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(status).toHaveBeenCalledTimes(1);
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    await flush();
    expect(status).toHaveBeenCalledTimes(2);
  });

  it('reports nothing while the table stays the same', async () => {
    const same = { asOf: 1000, source: 'cache' as const };
    const { onChange, timers } = setup([same, same]);
    await flush();
    timers.shift()!();
    await flush();
    expect(onChange).not.toHaveBeenCalled();
  });
});
