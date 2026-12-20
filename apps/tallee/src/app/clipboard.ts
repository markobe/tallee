/** The clipboard's text, for the Paste button (spec: "Results column"). */
export async function readClipboard(): Promise<string> {
  // Inside the app, Android's WebView won't let pages read the clipboard,
  // so ask Tauri's clipboard plugin; a plain browser uses its own API.
  if ('__TAURI_INTERNALS__' in window) {
    const { readText } = await import('@tauri-apps/plugin-clipboard-manager');
    return readText();
  }
  return navigator.clipboard.readText();
}
