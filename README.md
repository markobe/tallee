# Tallee

Tallee is a notepad calculator. You type plain text, one calculation per line, and each line's answer appears beside it:

```text
rent = $1,450                         $1,450
rent / 3                              $483.33
5 GB in MB                            5,000 MB
60 km/h * 2.5 h                       150 km
20% of 340                            68
```

It understands units (including compound units like GB/s or $/h), currencies, percentages, number bases, dates and variables, and lets you choose a decimal point or a decimal comma.

Tallee is inspired by [Numi](https://numi.app). It is an independent project, not affiliated with or endorsed by Numi or its authors, and it shares no code with it. The engine is written from scratch, clean-room, from Numi's public documentation and observed behavior only.

> **Status:** early. The repository holds the spec, the test corpus and the project skeleton. The engine is being built test first; nothing calculates yet.

## Platforms

One codebase for every platform: a Rust engine with a [Tauri 2](https://v2.tauri.app/) app and a [CodeMirror 6](https://codemirror.net/) editor. Android and Windows come first, macOS and iOS later.

## Repository layout

| Path | What's there |
| --- | --- |
| [`spec/spec.md`](spec/spec.md) | The spec: what Tallee does, line by line. Start here. |
| [`spec/cases/`](spec/cases/) | About 6,000 spec cases (input, expected result) that CI runs against the engine |
| [`crates/tallee-engine`](crates/tallee-engine) | The engine: a pure Rust library, no I/O |
| [`crates/tallee-cli`](crates/tallee-cli) | `tallee`, a one-line test CLI used by the harness |
| [`apps/`](apps/) | The Tauri 2 app (not started yet) |
| [`tools/harness/`](tools/harness/) | Python scripts that generate cases and compare engines side by side |

## Building and testing

You need stable Rust (the toolchain file installs rustfmt and clippy).

```sh
cargo build
cargo test                                         # unit tests plus the spec-case run
cargo run -p tallee-cli -- -- "2 + 2"              # evaluate one line
cargo run -p tallee-cli -- --decimal , -- "1,5 + 1"
```

The spec-case run prints a pass/fail table by category. See [CONTRIBUTING.md](CONTRIBUTING.md) for how the ratchet works.

## How we work

Spec first, then a failing test, then code. Every behavior change starts as a change to [`spec/spec.md`](spec/spec.md) and its cases, then a test that fails, then the code that makes it pass. Details in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 Marko Bezulj. "Numi" is a name of its respective owner and is used here only to credit the inspiration.
