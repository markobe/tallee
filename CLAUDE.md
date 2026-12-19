# Notes for Claude sessions working on Tallee

Read [CONTRIBUTING.md](CONTRIBUTING.md) first; it is the process. In short:

- Spec-driven and test-driven: change `spec/spec.md` and `spec/cases/cases_*.tsv` first, then add a failing test, then code. Commit the failing test before the fix.
- After editing case files, regenerate `spec/cases/golden.tsv` with `tools/harness/resolve_golden.py` (download numi-cli as described in CONTRIBUTING.md; run Python with `-I`).
- After making cases pass, run `TALLEE_BLESS=1 cargo test -p tallee-engine --test spec_cases` and commit `spec/cases/passing.txt`.
- Before pushing: `cargo fmt --all`, `cargo clippy --all-targets -- -D warnings`, `cargo test`.
- Clean-room: never decompile, disassemble or inspect Numi binaries. Running the CLI on inputs is fine.
- No Numi branding in the app or README beyond the "inspired by Numi" credit.
- Claude owns PRs, reviews and merging for this repo (delegated by Marko). One PR per change, failing-test commit first. Rebase-merge (never squash) only when the PR head and `main` are both green; there's no branch protection, so check by hand. Behavior changes to decisions Marko made need his OK.
