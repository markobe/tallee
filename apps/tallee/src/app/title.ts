/** The sheet title for the top bar: its first line without the `#` header mark. */
export function displayTitle(title: string): string {
  return title.replace(/^#+\s*/, '').trim() || 'Tallee';
}

// Placeholder so the failing test compiles; the real one comes with the fix.
export const showTitle = (_el: { textContent: string | null }) => (_meta: { title: string }) => {};
