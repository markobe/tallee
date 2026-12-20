// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readClipboard } from './clipboard';

vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ readText: vi.fn(async () => 'from tauri') }));

describe('readClipboard', () => {
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it("uses the app's clipboard plugin inside Tauri", async () => {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
    expect(await readClipboard()).toBe('from tauri');
  });

  it("uses the browser's clipboard elsewhere", async () => {
    Object.defineProperty(navigator, 'clipboard', { value: { readText: async () => 'from web' }, configurable: true });
    expect(await readClipboard()).toBe('from web');
  });
});
