import { EditorView } from '@codemirror/view';

/** The sheet's look. Colours come from the CSS variables in src/app/theme.css. */
export const sheetTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: 'var(--text)',
      backgroundColor: 'var(--bg-sheet)',
      fontSize: 'var(--sheet-size)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--font-sheet)',
      lineHeight: 'var(--sheet-line)',
    },
    // The results column is the content's right padding, with its own background.
    '.cm-content': {
      padding: '16px var(--results-width) 16px 0',
      caretColor: 'var(--accent)',
      backgroundImage:
        'linear-gradient(to left, var(--bg-results) var(--results-width), var(--line) var(--results-width), var(--line) calc(var(--results-width) + 1px), transparent calc(var(--results-width) + 1px))',
    },
    '.cm-line': { padding: '0 16px 0 24px' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(242, 166, 90, 0.22)',
    },
    '.cm-activeLine': { backgroundColor: 'transparent' },

    '.cm-tl-result': {
      float: 'right',
      width: 'var(--results-width)',
      marginRight: 'calc(-1 * var(--results-width) - 16px)',
      padding: '0 24px 0 12px',
      border: 'none',
      background: 'transparent',
      color: 'var(--result)',
      font: 'inherit',
      fontWeight: '700',
      textAlign: 'right',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      cursor: 'copy',
      // Results are never part of a text selection (spec: "Copy lines").
      userSelect: 'none',
      WebkitUserSelect: 'none',
    },
    '.cm-tl-result:hover': { color: 'var(--accent)' },

    // Copy lines: a tick at the start of each line while picking.
    '.cm-tl-pick': {
      display: 'inline-block',
      width: '1.1em',
      height: '1.1em',
      marginRight: '0.5em',
      verticalAlign: '-0.15em',
      border: '2px solid var(--muted, #8a8f98)',
      borderRadius: '4px',
      boxSizing: 'border-box',
      cursor: 'pointer',
      userSelect: 'none',
      WebkitUserSelect: 'none',
    },
    // While picking, ticked lines are highlighted whole (into the results
    // column, via the shadow) and the partial text highlight is hidden.
    '.cm-tl-picked-line': {
      backgroundColor: 'rgba(242, 166, 90, 0.16)',
      boxShadow: 'calc(var(--results-width) + 16px) 0 0 0 rgba(242, 166, 90, 0.16)',
    },
    '&.cm-tl-picking ::selection, &.cm-tl-picking .cm-selectionBackground': {
      backgroundColor: 'transparent !important',
    },
    '.cm-tl-pick.cm-tl-picked': {
      borderColor: 'var(--accent)',
      background: 'var(--accent)',
      boxShadow: 'inset 0 0 0 2px var(--bg, #14161B)',
    },
    '.cm-tl-result.cm-tl-copied': { color: 'var(--text)' },

    '.cm-tl-header-line': { fontFamily: 'var(--font-ui)', fontWeight: '600', color: 'var(--text)' },
    '.cm-tl-comment-line, .cm-tl-comment, .cm-tl-quoted': { color: 'var(--text-faint)' },
    '.cm-tl-number': { color: 'var(--syn-number)' },
    '.cm-tl-unit, .cm-tl-currency': { color: 'var(--syn-unit)' },
    '.cm-tl-keyword, .cm-tl-function, .cm-tl-constant': { color: 'var(--syn-keyword)' },
    '.cm-tl-operator': { color: 'var(--text-dim)' },
    '.cm-tl-variable': { color: 'var(--accent)' },
    '.cm-tl-label': { color: 'var(--text-dim)' },
    '.cm-tl-unknown': { color: 'var(--text-faint)' },
  },
  { dark: true },
);
