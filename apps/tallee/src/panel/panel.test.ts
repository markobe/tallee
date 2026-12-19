// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TextEditorCommands } from '../editor';
import { MemoryHistoryStore, MemorySheetStore } from './memory-stores';
import { mountPanel } from './panel';
import type { PanelDeps, PanelHandle } from './index';

const now = new Date(2026, 11, 19, 15, 0).getTime();

async function setup(phone = false) {
  let t = now - 10_000;
  const sheets = new MemorySheetStore(() => ++t);
  const history = new MemoryHistoryStore();
  const rent = await sheets.create('# Rent\n1200 + 100');
  await sheets.save(rent.id, '# Rent\n1200 + 100', '1,300');
  const trip = await sheets.create('Trip\n5 km in mi');
  await sheets.save(trip.id, 'Trip\n5 km in mi', '3.11 mi');
  await history.add({
    sheetId: rent.id,
    lineKey: 'r1',
    expression: '1200 + 100',
    result: '1,300',
    at: new Date(2026, 11, 18, 9, 30).getTime(),
  });
  await history.add({
    sheetId: trip.id,
    lineKey: 't1',
    expression: '5 km in mi',
    result: '3.11 mi',
    at: new Date(2026, 11, 19, 14, 5).getTime(),
  });
  const editor = new TextEditorCommands('total = ', 8);
  const opened: string[] = [];
  let current: string | null = rent.id;
  const deps: PanelDeps = {
    sheets,
    history,
    editor,
    openSheet: (id) => opened.push(id),
    currentSheetId: () => current,
  };
  const host = document.createElement('aside');
  document.body.replaceChildren(host);
  const panel = mountPanel(host, deps, { now: () => now, phone: () => phone });
  const setCurrent = (id: string | null) => (current = id);
  return { sheets, history, editor, opened, host, panel, rent, trip, setCurrent };
}

const q = <T extends Element = HTMLElement>(host: Element, sel: string) => host.querySelector<T & HTMLElement>(sel);
const qa = (host: Element, sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const texts = (host: Element, sel: string) => qa(host, sel).map((e) => e.textContent?.trim());
const click = (el: Element | null) => (el as HTMLElement).click();
function type(input: HTMLInputElement | null, value: string) {
  input!.value = value;
  input!.dispatchEvent(new Event('input', { bubbles: true }));
}
function key(el: Element | null, k: string) {
  el!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
}

describe('side panel', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  let panel: PanelHandle;
  beforeEach(async () => {
    s = await setup();
    panel = s.panel;
  });

  it('starts hidden and shows the tab asked for', async () => {
    expect(s.host.hidden).toBe(true);
    panel.show('history');
    expect(s.host.hidden).toBe(false);
    expect(q(s.host, '[role=tab][aria-selected=true]')!.textContent).toBe('History');
    panel.show('sheets');
    expect(q(s.host, '[role=tab][aria-selected=true]')!.textContent).toBe('Sheets');
    panel.hide();
    expect(s.host.hidden).toBe(true);
  });

  it('switches tabs from the tab buttons', async () => {
    panel.show('sheets');
    click(qa(s.host, '[role=tab]').find((t) => t.textContent === 'History')!);
    await vi.waitFor(() => expect(texts(s.host, '.history-entry .expr')).toEqual(['5 km in mi', '1200 + 100']));
  });

  describe('Sheets tab', () => {
    beforeEach(() => panel.show('sheets'));

    it('lists sheets last edited first, with title and last result', async () => {
      await vi.waitFor(() => expect(texts(s.host, '.sheet-item .title')).toEqual(['Trip', '# Rent']));
      expect(texts(s.host, '.sheet-item .last')).toEqual(['3.11 mi', '1,300']);
    });

    it('marks the open sheet', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.sheet-item')).toHaveLength(2));
      expect(qa(s.host, '.sheet-item').map((e) => e.getAttribute('aria-current'))).toEqual([null, 'page']);
      s.setCurrent(s.trip.id);
      panel.refresh();
      await vi.waitFor(() =>
        expect(qa(s.host, '.sheet-item').map((e) => e.getAttribute('aria-current'))).toEqual(['page', null]),
      );
    });

    it('refresh picks up saves made elsewhere', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.sheet-item')).toHaveLength(2));
      await s.sheets.save(s.rent.id, '# Rent\n1200 + 200', '1,400');
      panel.refresh();
      await vi.waitFor(() => expect(texts(s.host, '.sheet-item .last')).toEqual(['1,400', '3.11 mi']));
    });

    it('opens a sheet on tap', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.sheet-item .open')).toHaveLength(2));
      click(qa(s.host, '.sheet-item .open')[1]);
      expect(s.opened).toEqual([s.rent.id]);
    });

    it('filters with the search box', async () => {
      type(q<HTMLInputElement>(s.host, 'input[type=search]'), 'RENT');
      await vi.waitFor(() => expect(texts(s.host, '.sheet-item .title')).toEqual(['# Rent']));
      type(q<HTMLInputElement>(s.host, 'input[type=search]'), 'nothing like it');
      await vi.waitFor(() => expect(qa(s.host, '.sheet-item')).toHaveLength(0));
      expect(q(s.host, '.empty')!.textContent).toMatch(/No sheets match/);
    });

    it('creates a new sheet and opens it', async () => {
      click(q(s.host, 'button.new-sheet'));
      await vi.waitFor(() => expect(s.opened).toHaveLength(1));
      expect((await s.sheets.list()).map((m) => m.id)).toContain(s.opened[0]);
      expect((await s.sheets.open(s.opened[0])).text).toBe('');
    });

    it('renames from the ⋯ menu, Enter saves and Escape cancels', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.sheet-item')).toHaveLength(2));
      click(q(qa(s.host, '.sheet-item')[0], 'button.more'));
      click(q(s.host, '.sheet-item .menu button[data-action=rename]'));
      const input = q<HTMLInputElement>(s.host, '.sheet-item input.rename')!;
      expect(input.value).toBe('Trip');
      input.value = 'Holiday';
      key(input, 'Enter');
      await vi.waitFor(() => expect(texts(s.host, '.sheet-item .title')).toEqual(['Holiday', '# Rent']));

      click(q(qa(s.host, '.sheet-item')[0], 'button.more'));
      click(q(s.host, '.sheet-item .menu button[data-action=rename]'));
      const again = q<HTMLInputElement>(s.host, '.sheet-item input.rename')!;
      again.value = 'Nope';
      key(again, 'Escape');
      await vi.waitFor(() => expect(texts(s.host, '.sheet-item .title')).toEqual(['Holiday', '# Rent']));
      expect(q(s.host, 'input.rename')).toBeNull();
    });

    it('duplicates from the ⋯ menu', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.sheet-item')).toHaveLength(2));
      click(q(qa(s.host, '.sheet-item')[1], 'button.more'));
      click(q(s.host, '.sheet-item .menu button[data-action=duplicate]'));
      await vi.waitFor(() => expect(texts(s.host, '.sheet-item .title')).toEqual(['# Rent', 'Trip', '# Rent']));
    });

    it('deletes only after confirming', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.sheet-item')).toHaveLength(2));
      click(q(qa(s.host, '.sheet-item')[0], 'button.more'));
      click(q(s.host, '.sheet-item .menu button[data-action=delete]'));
      expect(await s.sheets.list()).toHaveLength(2);
      expect(q(s.host, '.confirm')!.textContent).toMatch(/Delete “Trip”\?/);
      click(q(s.host, '.confirm button[data-action=cancel]'));
      expect(q(s.host, '.confirm')).toBeNull();

      click(q(qa(s.host, '.sheet-item')[0], 'button.more'));
      click(q(s.host, '.sheet-item .menu button[data-action=delete]'));
      click(q(s.host, '.confirm button[data-action=confirm]'));
      await vi.waitFor(() => expect(texts(s.host, '.sheet-item .title')).toEqual(['# Rent']));
      expect((await s.sheets.list()).map((m) => m.id)).toEqual([s.rent.id]);
    });

    it('shows only New sheet when there are none', async () => {
      for (const m of await s.sheets.list()) await s.sheets.delete(m.id);
      panel.show('sheets');
      await vi.waitFor(() => expect(qa(s.host, '.sheet-item')).toHaveLength(0));
      expect(q(s.host, 'button.new-sheet')).not.toBeNull();
    });
  });

  describe('History tab', () => {
    beforeEach(() => panel.show('history'));

    it('groups entries by day, newest first, with sheet and time', async () => {
      await vi.waitFor(() => expect(texts(s.host, '.history-day')).toEqual(['Today', 'Yesterday']));
      expect(texts(s.host, '.history-entry .result')).toEqual(['3.11 mi', '1,300']);
      expect(texts(s.host, '.history-entry .meta')).toEqual(['Trip · 14:05', '# Rent · 09:30']);
    });

    it('inserts the result at the cursor on tap', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.history-entry .use')).toHaveLength(2));
      click(qa(s.host, '.history-entry .use')[1]);
      expect(s.editor.getText()).toBe('total = 1,300 ');
    });

    it('⋯ inserts the expression or opens the source sheet', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.history-entry')).toHaveLength(2));
      click(q(qa(s.host, '.history-entry')[0], 'button.more'));
      click(q(s.host, '.history-entry .menu button[data-action=expression]'));
      expect(s.editor.getText()).toBe('total = 5 km in mi ');
      click(q(qa(s.host, '.history-entry')[0], 'button.more'));
      click(q(s.host, '.history-entry .menu button[data-action=open]'));
      expect(s.opened).toEqual([s.trip.id]);
    });

    it('has no Open sheet once the sheet is deleted, and says so in the meta', async () => {
      await s.sheets.delete(s.trip.id);
      panel.show('history');
      await vi.waitFor(() => expect(texts(s.host, '.history-entry .meta')[0]).toBe('Deleted sheet · 14:05'));
      click(q(qa(s.host, '.history-entry')[0], 'button.more'));
      expect(q(s.host, '.history-entry .menu button[data-action=open]')).toBeNull();
    });

    it('deletes one entry from ⋯', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.history-entry')).toHaveLength(2));
      click(q(qa(s.host, '.history-entry')[0], 'button.more'));
      click(q(s.host, '.history-entry .menu button[data-action=delete]'));
      await vi.waitFor(() => expect(texts(s.host, '.history-entry .expr')).toEqual(['1200 + 100']));
    });

    it('refresh shows entries recorded while it is open', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.history-entry')).toHaveLength(2));
      await s.history.add({
        sheetId: s.rent.id,
        lineKey: 'r2',
        expression: '2 * 2',
        result: '4',
        at: now - 1000,
      });
      panel.refresh();
      await vi.waitFor(() => expect(texts(s.host, '.history-entry .expr')[0]).toBe('2 * 2'));
    });

    it('searches expression and result', async () => {
      type(q<HTMLInputElement>(s.host, 'input[type=search]'), 'MI');
      await vi.waitFor(() => expect(texts(s.host, '.history-entry .expr')).toEqual(['5 km in mi']));
      type(q<HTMLInputElement>(s.host, 'input[type=search]'), '1,3');
      await vi.waitFor(() => expect(texts(s.host, '.history-entry .expr')).toEqual(['1200 + 100']));
    });

    it('keeps a separate search per tab', async () => {
      type(q<HTMLInputElement>(s.host, 'input[type=search]'), 'km');
      await vi.waitFor(() => expect(qa(s.host, '.history-entry')).toHaveLength(1));
      panel.show('sheets');
      await vi.waitFor(() => expect(qa(s.host, '.sheet-item')).toHaveLength(2));
      expect(q<HTMLInputElement>(s.host, 'input[type=search]')!.value).toBe('');
    });

    it('clears all after confirming, then shows the empty note', async () => {
      await vi.waitFor(() => expect(qa(s.host, '.history-entry')).toHaveLength(2));
      click(q(s.host, 'button.clear-history'));
      expect(await s.history.list()).toHaveLength(2);
      click(q(s.host, '.confirm button[data-action=confirm]'));
      await vi.waitFor(() => expect(qa(s.host, '.history-entry')).toHaveLength(0));
      expect(await s.history.list()).toEqual([]);
      expect(q(s.host, '.empty')!.textContent).toMatch(/saved when you press Enter or leave it/);
    });
  });

  it('destroy removes everything it added', () => {
    panel.show('sheets');
    panel.destroy();
    expect(s.host.childElementCount).toBe(0);
  });

  it('hints how to open a sheet, and marks each row as openable', async () => {
    panel.show('sheets');
    await vi.waitFor(() => expect(qa(s.host, '.sheet-item')).toHaveLength(2));
    expect(q(s.host, '.hint')!.textContent).toBe('Tap a sheet to open it.');
    expect(texts(s.host, '.sheet-item .chevron')).toEqual(['›', '›']);
    panel.show('history');
    await vi.waitFor(() => expect(qa(s.host, '.history-entry')).toHaveLength(2));
    expect(q(s.host, '.hint')!.textContent).not.toMatch(/open it/);
  });

  it('stays open on desktop after opening a sheet', async () => {
    panel.show('sheets');
    await vi.waitFor(() => expect(qa(s.host, '.sheet-item .open')).toHaveLength(2));
    click(qa(s.host, '.sheet-item .open')[0]);
    expect(s.opened).toEqual([s.trip.id]);
    expect(s.host.hidden).toBe(false);
  });
});

describe('side panel on the phone', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    s = await setup(true);
  });

  it('closes after tapping a sheet', async () => {
    s.panel.show('sheets');
    await vi.waitFor(() => expect(qa(s.host, '.sheet-item .open')).toHaveLength(2));
    click(qa(s.host, '.sheet-item .open')[1]);
    expect(s.opened).toEqual([s.rent.id]);
    expect(s.host.hidden).toBe(true);
  });

  it('closes after New sheet opens it', async () => {
    s.panel.show('sheets');
    click(q(s.host, 'button.new-sheet'));
    await vi.waitFor(() => expect(s.opened).toHaveLength(1));
    expect(s.host.hidden).toBe(true);
  });

  it('closes after Open sheet and after inserting from history', async () => {
    s.panel.show('history');
    await vi.waitFor(() => expect(qa(s.host, '.history-entry')).toHaveLength(2));
    click(q(qa(s.host, '.history-entry')[0], 'button.more'));
    click(q(s.host, '.history-entry .menu button[data-action=open]'));
    expect(s.opened).toEqual([s.trip.id]);
    expect(s.host.hidden).toBe(true);

    s.panel.show('history');
    await vi.waitFor(() => expect(qa(s.host, '.history-entry .use')).toHaveLength(2));
    click(qa(s.host, '.history-entry .use')[0]);
    expect(s.editor.getText()).toBe('total = 3.11 mi ');
    expect(s.host.hidden).toBe(true);
  });
});
