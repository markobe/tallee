## What and why

<!-- One or two sentences. Link the issue if there is one: Closes #… -->

## Spec

<!-- Which section of spec/spec.md does this implement or change? Link it. -->
- Spec section:
- [ ] Spec unchanged (refactor, tooling or docs only)
- [ ] Spec changed in this PR (spec/spec.md and spec/cases/*.tsv updated, golden.tsv regenerated)

## Tests (red, then green)

<!-- Which tests failed before this change and pass after it? -->
- [ ] A failing test was added before the code (spec case and/or unit test)
- [ ] Newly passing spec cases blessed into `spec/cases/passing.txt`
- Spec cases passing: before → after

## Checklist

- [ ] `cargo fmt --all` and `cargo clippy --all-targets -- -D warnings` are clean
- [ ] `cargo test` passes locally
- [ ] Clean-room: nothing here comes from inspecting Numi binaries
