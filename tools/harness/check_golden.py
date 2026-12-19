#!/usr/bin/env python3
"""Check that spec/cases/golden.tsv matches the case files, without numi-cli.

Fails if a case has no golden row, a golden row has no case, or a case's
spec_expected (when set) differs from the golden answer. Run in CI so a case edit
without a regenerated golden.tsv is caught.

usage: python3 -I tools/harness/check_golden.py spec/cases/golden.tsv spec/cases/cases_*.tsv
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from numi_diff import load, to_comma  # noqa: E402


def main():
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    golden_path, paths = sys.argv[1], sys.argv[2:]
    golden = {}
    for ln in open(golden_path, encoding="utf-8"):
        ln = ln.rstrip("\n")
        if not ln or ln.startswith("#"):
            continue
        mode, _cat, inp, want, *_ = ln.split("\t") + [""]
        golden[(mode, inp)] = want

    want_keys, errors = {}, []
    for c in (c for p in paths for c in load(p)):
        if "comma" in c["tags"]:
            want_keys.setdefault(("comma-native", c["input"]), c["spec"])
            continue
        want_keys.setdefault(("point", c["input"]), c["spec"])
        if "," not in c["input"]:
            spec = to_comma(c["spec"]) if c["spec"] is not None else None
            want_keys.setdefault(("comma", to_comma(c["input"])), spec)

    for key, spec in want_keys.items():
        if key not in golden:
            errors.append(f"missing from golden.tsv: {key}")
        elif spec is not None and golden[key] != spec:
            errors.append(f"stale answer for {key}: golden {golden[key]!r}, case file {spec!r}")
    for key in golden.keys() - want_keys.keys():
        errors.append(f"golden.tsv row has no case: {key}")

    for e in errors[:50]:
        print(e)
    if errors:
        print(f"\n{len(errors)} problems. Regenerate with tools/harness/resolve_golden.py (see CONTRIBUTING.md).")
        sys.exit(1)
    print(f"golden.tsv OK: {len(golden)} rows match {len(paths)} case files")


if __name__ == "__main__":
    main()
