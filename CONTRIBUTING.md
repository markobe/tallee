# Contributing to Tallee

Tallee is built with **spec-driven** and **test-driven** development. The spec says what the app does; tests pin the spec down; code only follows tests.

## The loop: spec, then a failing test, then code

1. **Spec.** Find the behavior in [`spec/spec.md`](spec/spec.md). If it isn't there, or is wrong, change the spec first, in its own PR or as the first commit of your PR, using the spec-change template. Add or fix the matching cases in `spec/cases/cases_*.tsv`.
2. **Failing test.** Write a test that fails for the right reason: a spec case, a unit test next to the code, or both. Commit it before the fix, so the history shows red then green.
3. **Code.** Write the smallest change that makes the test pass, then tidy up with the tests green.
4. **Ratchet.** Record newly passing spec cases (below), so they can never silently break again.

A PR that changes behavior without a spec reference and a test is not merged. Refactors with no behavior change need only green CI.

## Where behavior is written down

| File | Role |
| --- | --- |
| `spec/spec.md` | The spec, in prose. Source of truth for intent. |
| `spec/cases/cases_core.tsv` | Hand-written cases from the docs and Mac checks |
| `spec/cases/cases_generated.tsv` | Generated cases (`tools/harness/gen_cases.py`, fixed seed) |
| `spec/cases/cases_comma.tsv` | Cases written in decimal-comma mode |
| `spec/cases/cases_compound.tsv` | Data ladder, rates, Hz and compound units (our additions) |
| `spec/cases/golden.tsv` | **Generated.** Every case with its expected answer frozen, plus comma variants. CI reads this. |
| `spec/cases/passing.txt` | The ratchet: cases that must pass |

Case files are TSV: `category <TAB> input <TAB> spec_expected <TAB> tags`. A blank `spec_expected` means "whatever the reference CLI (numi-cli 0.18) says". Tags:

- `cli-bug`: the reference CLI is wrong here; `spec_expected` wins.
- `addition`: behavior Tallee adds beyond the original app.
- `volatile`: depends on the clock or live rates; only the shape is compared (digits ignored).
- `comma`: written in decimal-comma mode.

### Changing cases

After editing any `cases_*.tsv`, regenerate the golden file. This needs the Linux reference CLI, which only a maintainer machine or a Claude session has:

```sh
curl -sSL -o /tmp/numi.tgz https://files.numi.app/cli/latest/numi-cli-x86_64-unknown-linux-gnu.tar.gz
mkdir -p /tmp/numi && tar xzf /tmp/numi.tgz -C /tmp/numi
python3 -I tools/harness/resolve_golden.py /tmp/numi/numi-cli spec/cases/cases_*.tsv > spec/cases/golden.tsv
```

Commit the case files and `golden.tsv` together. CI checks that `golden.tsv` has a row for every case.

### Clean-room rule

Tallee's engine is written only from public documentation and observed input/output behavior. Do **not** decompile, disassemble or otherwise inspect Numi binaries (its EULA forbids it), and do not copy code or assets from it. Running the reference CLI on inputs and recording its outputs is fine.

## The spec-case ratchet

`cargo test` runs `crates/tallee-engine/tests/spec_cases.rs`, which evaluates every row of `golden.tsv` and prints a table by category.

- A case listed in `passing.txt` that fails is a **regression**: CI fails.
- A case that passes but isn't listed is **newly passing**. Record it:

  ```sh
  TALLEE_BLESS=1 cargo test -p tallee-engine --test spec_cases
  ```

  and commit the updated `passing.txt` with your change. Bless refuses to run while there are regressions.
- `TALLEE_SPEC_FILTER=units-data` narrows the run to a category or input; `TALLEE_SPEC_SHOW=100` prints more failures; `TALLEE_SPEC_STRICT=1` fails on any failing case (for when the engine is complete).

Comparison ignores trailing zeros after the decimal separator (`20.50` matches `20.5`).

## Side-by-side harness

`tools/harness/numi_diff.py` runs the reference CLI and `tallee` on the same cases and shows every difference. Use it locally when you want to see live reference output:

```sh
cargo build --release -p tallee-cli
python3 -I tools/harness/numi_diff.py --oracle /tmp/numi/numi-cli \
  --candidate target/release/tallee spec/cases/cases_*.tsv --comma
```

## Code style

- `cargo fmt --all` and `cargo clippy --all-targets -- -D warnings` must be clean. CI enforces both.
- The engine crate stays pure: no I/O, no clock, no network. Time, rates and settings are passed in.
- Exact decimal arithmetic, not floats, for user-visible numbers.
- Keep the decimal separator a setting everywhere; never assume `.`.

## Branches, commits and PRs

- **One PR per change.** Branch from `main`, one topic per branch.
- **Red, then green, in the history.** A behavior change has the failing test as its own commit first, then the commit that makes it pass. Commit messages: imperative summary under 72 characters (`Add data unit ladder up to PiB`), body says why. Reference the spec section when behavior changes.
- **Bigger changes** can land in steps: first a PR that adds the new spec cases to `spec/cases/` (they fail, and stay out of `passing.txt`, so the ratchet expects them to fail), then PRs that make them pass and bless them into `passing.txt`.
- Open a PR with the template filled in.
- **Merge gate.** Merge only when every check on the PR's head is green and the latest commit on `main` is green too. Workflows run only for the paths they test: CI for the root Rust workspace and spec cases, App for `apps/**` and the crates it links, Android on PRs only when the Rust side, the Android activity, npm dependencies or the Tauri config change (on `main` it builds every app change, for the release). Nothing merges on a red or running check. Branch protection isn't available on this private repo's plan, so whoever merges checks this by hand.
- **Rebase-merge, never squash.** Every commit of the PR lands on `main` as it is, so `main` keeps the red-then-green history. Before merging, tidy the branch so each commit is one meaningful step (fold review fixups into the commit they fix). Use "Rebase and merge".
- Spec changes that alter behavior Marko decided on need his OK in the PR or the project thread.
