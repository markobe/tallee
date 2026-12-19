// The side panel: Sheets and History tabs (spec: "Side panel: saved sheets and history").
import './panel.css';
import { clockTime, groupByDay } from './days';
import type { MountPanel, PanelDeps, PanelHandle } from './index';
import type { HistoryEntry, SheetMeta } from './types';

type Tab = 'sheets' | 'history';

export interface PanelOptions {
  /** The clock for Today/Yesterday; tests pass a fixed one. */
  now?: () => number;
  /** Whether the panel is the phone's full-screen overlay; defaults to a media query. */
  phone?: () => boolean;
}

type Confirm = { kind: 'delete-sheet'; id: string; title: string } | { kind: 'clear-history' };

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> & { className?: string } = {},
  ...children: (Node | string | null | false | undefined)[]
): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  for (const c of children) if (c) e.append(c);
  return e;
}

function button(className: string, text: string, onClick: () => void, attrs: Record<string, string> = {}) {
  const b = el('button', { type: 'button', className, textContent: text });
  for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return b;
}

/** Where the panel is a full-screen overlay: narrow screens, and a phone turned sideways. Same as panel.css. */
export const PHONE_QUERY = '(max-width: 720px), (pointer: coarse) and (max-height: 500px)';

export const isPhoneScreen = () => typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches;

export function mountPanel(host: HTMLElement, deps: PanelDeps, options: PanelOptions = {}): PanelHandle {
  const now = options.now ?? Date.now;
  const isPhone = options.phone ?? isPhoneScreen;
  let tab: Tab = 'sheets';
  const query: Record<Tab, string> = { sheets: '', history: '' };
  let sheets: SheetMeta[] = [];
  let allSheets = new Map<string, SheetMeta>();
  let history: HistoryEntry[] = [];
  let menu: string | null = null;
  let renaming: string | null = null;
  let confirm: Confirm | null = null;
  let loadToken = 0;

  const tabs = (['sheets', 'history'] as const).map((t) =>
    button('tab', t === 'sheets' ? 'Sheets' : 'History', () => show(t), { role: 'tab' }),
  );
  const close = button('close', '✕', () => hide(), { 'aria-label': 'Close panel' });
  const search = el('input', { type: 'search', className: 'search' });
  search.addEventListener('input', () => {
    query[tab] = search.value;
    void reload();
  });
  const hint = el('p', { className: 'hint' });
  const list = el('div', { className: 'list' });
  const footer = el('div', { className: 'footer' });
  const root = el(
    'div',
    { className: 'panel' },
    el('div', { className: 'panel-head' }, el('div', { className: 'tabs' }, ...tabs), close),
    search,
    hint,
    list,
    footer,
  );
  root.querySelector('.tabs')!.setAttribute('role', 'tablist');
  host.append(root);
  host.hidden = true;
  host.addEventListener('keydown', onKey);

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && (menu || confirm)) {
      menu = null;
      confirm = null;
      draw();
    }
  }

  async function reload(): Promise<void> {
    const token = ++loadToken;
    const [s, all, h] = await Promise.all([
      deps.sheets.list(query.sheets),
      deps.sheets.list(),
      tab === 'history' ? deps.history.search(query.history) : Promise.resolve(history),
    ]);
    if (token !== loadToken) return; // a newer load started meanwhile
    sheets = s;
    allSheets = new Map(all.map((m) => [m.id, m]));
    history = h;
    draw();
  }

  /** Runs a store change, then reloads; a failure is shown instead of lost. */
  async function act(job: () => Promise<unknown>) {
    menu = null;
    confirm = null;
    try {
      await job();
    } catch (err) {
      console.error('panel:', err);
    }
    await reload();
  }

  function toggleMenu(id: string) {
    menu = menu === id ? null : id;
    confirm = null;
    draw();
  }

  /** Opens a sheet; on the phone the panel gets out of the way. */
  function openSheet(id: string) {
    deps.openSheet(id);
    if (isPhone()) hide();
  }

  function insert(text: string) {
    deps.editor.insertChip(text);
    deps.editor.focus();
    if (isPhone()) hide();
  }

  function draw() {
    tabs.forEach((t, i) => {
      const on = (i === 0 ? 'sheets' : 'history') === tab;
      t.setAttribute('aria-selected', String(on));
      t.classList.toggle('on', on);
    });
    search.placeholder = tab === 'sheets' ? 'Search sheets' : 'Search history';
    search.setAttribute('aria-label', search.placeholder);
    hint.textContent =
      tab === 'sheets'
        ? 'Tap a sheet to open it.'
        : 'Tap to insert the result. ⋯ inserts the expression or opens its sheet.';
    list.replaceChildren(...(tab === 'sheets' ? drawSheets() : drawHistory()));
    footer.replaceChildren(...drawFooter());
    host.querySelector<HTMLInputElement>('input.rename')?.focus();
  }

  function drawSheets(): Node[] {
    if (!sheets.length) {
      return query.sheets.trim()
        ? [el('p', { className: 'empty', textContent: `No sheets match “${query.sheets.trim()}”.` })]
        : [];
    }
    return sheets.map((m) => {
      const item = el('div', { className: 'item sheet-item' });
      if (m.id === deps.currentSheetId()) item.setAttribute('aria-current', 'page');
      if (renaming === m.id) {
        const input = el('input', { className: 'rename', value: m.title });
        input.setAttribute('aria-label', 'Sheet name');
        const commit = () => {
          if (renaming !== m.id) return;
          renaming = null;
          void act(() => deps.sheets.rename(m.id, input.value));
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            e.stopPropagation();
            renaming = null;
            draw();
          }
        });
        input.addEventListener('blur', commit);
        item.append(input);
      } else {
        const open = button('open', '', () => openSheet(m.id));
        open.append(
          el('span', { className: 'title', textContent: m.title || 'Untitled' }),
          el('span', { className: 'last', textContent: m.lastResult }),
          el('span', { className: 'chevron', textContent: '›', ariaHidden: 'true' }),
        );
        item.append(
          el(
            'div',
            { className: 'row' },
            open,
            button('more', '⋯', () => toggleMenu(m.id), {
              'aria-label': `More actions for ${m.title || 'Untitled'}`,
              'aria-expanded': String(menu === m.id),
            }),
          ),
        );
      }
      if (menu === m.id) {
        item.append(
          el(
            'div',
            { className: 'menu' },
            button(
              '',
              'Rename',
              () => {
                menu = null;
                renaming = m.id;
                draw();
              },
              { 'data-action': 'rename' },
            ),
            button('', 'Duplicate', () => void act(() => deps.sheets.duplicate(m.id)), {
              'data-action': 'duplicate',
            }),
            button(
              'danger',
              'Delete',
              () => {
                menu = null;
                confirm = { kind: 'delete-sheet', id: m.id, title: m.title || 'Untitled' };
                draw();
              },
              { 'data-action': 'delete' },
            ),
          ),
        );
      }
      if (confirm?.kind === 'delete-sheet' && confirm.id === m.id) {
        item.append(confirmBox(`Delete “${confirm.title}”?`, 'Delete', () => deps.sheets.delete(m.id)));
      }
      return item;
    });
  }

  function drawHistory(): Node[] {
    if (!history.length) {
      const text = query.history.trim()
        ? `No history matches “${query.history.trim()}”.`
        : 'No history yet. A line with a result is saved when you press Enter or leave it.';
      return [el('p', { className: 'empty', textContent: text })];
    }
    return groupByDay(history, now()).flatMap((g) => [
      el('h3', { className: 'history-day', textContent: g.day }),
      ...g.items.map((h) => {
        const sheet = allSheets.get(h.sheetId);
        const use = button('use', '', () => insert(h.result), { title: 'Insert result' });
        use.append(
          el(
            'span',
            { className: 'line' },
            el('span', { className: 'expr', textContent: h.expression }),
            el('span', { className: 'result', textContent: h.result }),
          ),
          el('span', {
            className: 'meta',
            textContent: `${sheet ? sheet.title || 'Untitled' : 'Deleted sheet'} · ${clockTime(h.at)}`,
          }),
        );
        const item = el(
          'div',
          { className: 'item history-entry' },
          el(
            'div',
            { className: 'row' },
            use,
            button('more', '⋯', () => toggleMenu(h.id), {
              'aria-label': `More actions for ${h.expression}`,
              'aria-expanded': String(menu === h.id),
            }),
          ),
        );
        if (menu === h.id) {
          item.append(
            el(
              'div',
              { className: 'menu' },
              button(
                '',
                'Insert expression',
                () => {
                  menu = null;
                  draw();
                  insert(h.expression);
                },
                { 'data-action': 'expression' },
              ),
              sheet &&
                button(
                  '',
                  'Open sheet',
                  () => {
                    menu = null;
                    draw();
                    openSheet(h.sheetId);
                  },
                  { 'data-action': 'open' },
                ),
              button('danger', 'Delete', () => void act(() => deps.history.delete(h.id)), {
                'data-action': 'delete',
              }),
            ),
          );
        }
        return item;
      }),
    ]);
  }

  function drawFooter(): Node[] {
    if (tab === 'sheets') {
      return [
        button(
          'new-sheet',
          '+ New sheet',
          () =>
            void act(async () => {
              const m = await deps.sheets.create('');
              openSheet(m.id);
            }),
        ),
      ];
    }
    if (confirm?.kind === 'clear-history') {
      return [confirmBox('Clear all history? This can’t be undone.', 'Clear', () => deps.history.clear())];
    }
    if (!history.length && !query.history.trim()) return [];
    return [
      button('clear-history', 'Clear history', () => {
        menu = null;
        confirm = { kind: 'clear-history' };
        draw();
      }),
    ];
  }

  function confirmBox(question: string, verb: string, job: () => Promise<unknown>) {
    return el(
      'div',
      { className: 'confirm' },
      el('span', { textContent: question }),
      button('danger', verb, () => void act(job), { 'data-action': 'confirm' }),
      button(
        '',
        'Cancel',
        () => {
          confirm = null;
          draw();
        },
        { 'data-action': 'cancel' },
      ),
    );
  }

  function show(t: Tab) {
    if (t !== tab) {
      menu = null;
      renaming = null;
      confirm = null;
    }
    tab = t;
    search.value = query[tab];
    host.hidden = false;
    draw();
    void reload();
  }

  function hide() {
    host.hidden = true;
    menu = null;
    renaming = null;
    confirm = null;
  }

  return {
    show,
    hide,
    refresh() {
      if (!host.hidden) void reload();
    },
    destroy() {
      loadToken++;
      host.removeEventListener('keydown', onKey);
      root.remove();
    },
  };
}

mountPanel satisfies MountPanel;
