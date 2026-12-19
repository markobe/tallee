# Spec-case harness

Compares a candidate engine CLI with numi-cli (Linux, v0.18.0) and the spec's expected answers.

Case files live in `spec/cases/` (TSV: category, input, spec_expected, tags):
- cases_core.tsv: 234 hand-written cases from Numi's docs and Mac checks
- cases_generated.tsv: 2,891 generated cases (gen_cases.py, fixed seed; build_cases.py checks numi-cli against an independent reference)
- cases_comma.tsv: decimal-comma cases (candidate gets `--decimal ,`)
- cases_compound.tsv: data ladder, rates (GB/s), Hz and compound units (our additions)

Tags: cli-bug (numi-cli wrong, spec_expected wins), addition (beyond the Mac app), volatile (clock/rates: shape only), comma.

Run from the repo root:
    python3 -I tools/harness/numi_diff.py --oracle /path/numi-cli --candidate target/release/tallee spec/cases/cases_*.tsv --comma
Sanity check: numi-cli as candidate fails exactly the cli-bug cases (548 at last run).
Regenerate: python3 -I gen_cases.py /tmp/generated.jsonl && python3 -I build_cases.py /path/numi-cli /tmp/generated.jsonl > generated.tsv
Get numi-cli: https://files.numi.app/cli/latest/numi-cli-x86_64-unknown-linux-gnu.tar.gz (redirects to files.nikalaeu.com).
Freeze expected answers for CI (writes spec/cases/golden.tsv; rerun after any case change):
    python3 -I tools/harness/resolve_golden.py /path/numi-cli spec/cases/cases_*.tsv > spec/cases/golden.tsv
Check golden.tsv covers every case (no numi-cli needed; CI runs this):
    python3 -I tools/harness/check_golden.py spec/cases/golden.tsv spec/cases/cases_*.tsv
