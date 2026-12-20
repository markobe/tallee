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

## Android builds and phone updates

`.github/workflows/android.yml` builds an arm64 APK on pull requests that touch the Rust side, `android/`, npm dependencies or the Tauri config, and on every push to `main` that changes the app. Front-end-only PRs skip it; the App workflow's web job runs the same `tsc` and `vite build`. On `main` it also signs the APK and publishes it as a GitHub release tagged `android-v0.1.<build>`; the build number is the Android `versionCode`, so each build installs over the last. The Android project (`src-tauri/gen/android`) is generated in CI and not committed yet.

On the phone, [Obtainium](https://github.com/ImranR98/Obtainium) tracks this repo's releases and offers each new build. One-time setup:

1. **Signing key** (on a Mac or Linux machine; keep the `.p12` and its password safe, because an update must be signed with the same key):

   ```sh
   openssl req -x509 -newkey rsa:4096 -nodes -keyout tallee-key.pem -out tallee-cert.pem -days 10000 -subj "/CN=Tallee"
   openssl pkcs12 -export -inkey tallee-key.pem -in tallee-cert.pem -name tallee -out tallee-release.p12 \
     -certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg sha1
   base64 -i tallee-release.p12 | pbcopy   # macOS; on Linux: base64 -w0 tallee-release.p12
   rm tallee-key.pem tallee-cert.pem
   ```

2. **Repository secrets** (Settings → Secrets and variables → Actions): `ANDROID_KEYSTORE_BASE64` (the base64 text) and `ANDROID_KEYSTORE_PASSWORD`.
3. **Obtainium**: the repo is private, so create a fine-grained GitHub token with read-only Contents access to this repo only, paste it in Obtainium's settings under GitHub, then add the app with the repo URL.
