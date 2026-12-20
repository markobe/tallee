# Tallee

[![CI](https://github.com/markobe/tallee/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/markobe/tallee/actions/workflows/ci.yml)
[![App](https://github.com/markobe/tallee/actions/workflows/app.yml/badge.svg?branch=main)](https://github.com/markobe/tallee/actions/workflows/app.yml)
[![Android](https://github.com/markobe/tallee/actions/workflows/android.yml/badge.svg?branch=main)](https://github.com/markobe/tallee/actions/workflows/android.yml)
[![Latest release](https://img.shields.io/github/v/release/markobe/tallee?label=android)](https://github.com/markobe/tallee/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Tallee is a notepad calculator. You type plain text, one calculation per line, and each line's answer appears beside it:

```text
rent = $1,450                         $1,450
rent / 3                              $483.33
5 GB in MB                            5,000 MB
60 km/h * 2.5 h                       150 km
20% of 340                            68
```

It understands units (including compound units like GB/s or $/h), live currency and crypto rates, percentages, number bases, dates, time zones and variables. You can choose a decimal point or a decimal comma.

Tallee is inspired by [Numi](https://numi.app). It is an independent project, not affiliated with or endorsed by Numi or its authors, and it shares no code with it. Its engine was written from scratch, from public documentation and observed input and output only.

## Status

Early. The Android app is in daily use as a test build. The engine passes the full spec suite of about 6,300 cases. Windows, macOS and iOS builds come from the same code later.

## Install (Android)

Each push to `main` publishes a signed arm64 APK on the [releases page](https://github.com/markobe/tallee/releases). Install it directly, or add this repository to [Obtainium](https://github.com/ImranR98/Obtainium) to get each new build as an update.

## Architecture

| Layer | Part | What it does |
| --- | --- | --- |
| **App** (TypeScript in a Tauri 2 WebView) | Editor | CodeMirror 6 sheet with a result beside each line |
| | Phone keyboard | Number grid plus an ABC layer with unit and variable chips |
| | Sheets and History | Side panel with saved sheets and the last 1,000 calculations |
| | Settings | Decimal point or comma, number format, what `%` means |
| | Engine bridge | Calls the Rust core through Tauri commands |
| **Rust core** (native code in the app) | [`tallee-engine`](crates/tallee-engine) | Parses and evaluates sheets: exact fractions, units, currencies, time zones. Pure library, no I/O. |
| | [`tallee-rates`](crates/tallee-rates) | Fetches currency and crypto rates and caches them for an hour |
| | [`src-tauri`](apps/tallee/src-tauri) | Tauri commands for evaluation and on-device storage (atomic writes) |
| | [`tallee-cli`](crates/tallee-cli) | The engine as a one-line command, used by the test harness |
| **Data and services** | App data folder | Sheets as plain-text files, history and the rates cache |
| | [Exchange Rate API](https://open.er-api.com) | Currency rates, no key needed |
| | [Coinbase](https://api.coinbase.com) | Bitcoin and Ether prices, no key needed |
| **Build and ship** | CI | Format, lint and tests on Linux and Windows, plus every spec case |
| | Android workflow | Builds the APK, signs it and publishes a release |

## Repository layout

| Path | What's there |
| --- | --- |
| [`spec/spec.md`](spec/spec.md) | The spec: what Tallee does, line by line. Start here. |
| [`spec/cases/`](spec/cases/) | The spec cases (input and expected result) that CI runs against the engine |
| [`crates/`](crates/) | The Rust engine, rates and test CLI |
| [`apps/tallee/`](apps/tallee/) | The Tauri 2 app: editor, keyboard, side panel, settings |
| [`tools/harness/`](tools/harness/) | Python scripts that generate cases and compare engines side by side |
| [`tools/brand/`](tools/brand/) | The script that draws every app icon |

## Building and testing

You need stable Rust (the toolchain file installs rustfmt and clippy) and, for the app, Node 22.

```sh
cargo test                                         # engine unit tests plus the spec cases
cargo run -p tallee-cli -- -- "2 + 2"              # evaluate one line
cargo run -p tallee-cli -- --decimal , -- "1,5 + 1"

cd apps/tallee
npm ci
npm test                                           # front-end tests
npm run dev                                        # the UI in a browser, with a mock engine
npm run tauri dev                                  # the desktop app with the real engine
```

See [`apps/tallee/README.md`](apps/tallee/README.md) for the app and the Android build.

## Contributing

Spec first, then a failing test, then code. Every behavior change starts as a change to [`spec/spec.md`](spec/spec.md) and its cases, then a test that fails, then the code that makes it pass. Details are in [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and ideas are welcome as [issues](https://github.com/markobe/tallee/issues).

## License

[MIT](LICENSE). Bundled fonts and dependencies keep their own licenses. "Numi" is a name of its respective owner and is used here only to credit the inspiration.
