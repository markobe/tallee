/** The sheet title for the top bar: its first line without the `#` header mark. */
export function displayTitle(title: string): string {
  return title.replace(/^#+\s*/, '').trim() || 'Tallee';
}

/** Shows a sheet's title (from an open or an autosave) in the top bar element. */
export const showTitle =
  (el: { textContent: string | null }) =>
  (meta: { title: string }): void => {
    el.textContent = displayTitle(meta.title);
  };
