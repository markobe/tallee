// Track 1. The window layout: top bar, side panel | sheet + results,
// phone keyboard, status bar. Each track mounts into its own region only.

export interface ShellRegions {
  topbar: HTMLElement;
  panel: HTMLElement;
  sheet: HTMLElement;
  keyboard: HTMLElement;
  status: HTMLElement;
}

export function createShell(root: HTMLElement): ShellRegions {
  root.className = 'shell';
  root.innerHTML = `
    <header class="shell-topbar" data-region="topbar"></header>
    <aside class="shell-panel" data-region="panel" aria-label="Sheets and history"></aside>
    <main class="shell-sheet" data-region="sheet" aria-label="Sheet"></main>
    <div class="shell-keyboard" data-region="keyboard"></div>
    <footer class="shell-status" data-region="status"></footer>`;
  const region = (name: string) => root.querySelector<HTMLElement>(`[data-region="${name}"]`)!;
  return {
    topbar: region('topbar'),
    panel: region('panel'),
    sheet: region('sheet'),
    keyboard: region('keyboard'),
    status: region('status'),
  };
}
