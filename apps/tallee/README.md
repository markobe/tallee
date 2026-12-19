# Tallee app

Tauri 2 + Vite + TypeScript. The Rust side (`src-tauri/`) links `tallee-engine` and exposes the Tauri commands from [spec/spec.md, "Engine API"](../../spec/spec.md#engine-api). The front end talks to it only through `src/engine-bridge`.

## Run

```sh
npm ci
npm run dev        # the UI in a browser, with the mock engine
npm test           # Vitest
npm run tauri dev  # the desktop app with the real engine (needs the Tauri system libraries)
```

`src-tauri/` is its own Cargo workspace, so the engine's CI doesn't need the webview libraries. Check it with `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test` inside `src-tauri/` (after `npx vite build`, since the app embeds `dist/`).

## Who owns what

The front end is built in three parallel tracks. Each track changes only its own folders and uses the others through the interfaces below. Changing a shared interface is its own small PR.

| Folder | Owner | What it holds |
| --- | --- | --- |
| `src/app/` | Track 1: shell and editor | Window layout (`createShell`: regions panel, sheet, keyboard, status), theme |
| `src/editor/` | Track 1 | CodeMirror 6 sheet, results column, **`EditorCommands`** and its reference `TextEditorCommands` |
| `src/engine-bridge/` | Track 1 | **`EngineBridge`** and the contract types, `TauriEngineBridge`, `MockEngineBridge` |
| `src/settings/` | Track 1 | **`Settings`**, `loadSettings`, `saveSettings`, `engineOptions` |
| `src-tauri/` | Track 1 (Track 3 adds storage commands in their own module) | Rust shell and Tauri commands |
| `src/keyboard/` | Track 2: phone keyboard B | Number layer, ABC layer, chip rows, left/right-hand flip. Implements **`MountKeyboard`**; edits the sheet only through `EditorCommands`. |
| `src/panel/` | Track 3: side panel | Sheets and History tabs and on-device storage. Implements **`MountPanel`**, **`SheetStore`** and **`HistoryStore`** (the in-memory ones in `memory-stores.ts` are the reference). |

The tests next to each interface are the reference behaviour: a new implementation (the CodeMirror editor, an on-device store) must pass the same tests.
