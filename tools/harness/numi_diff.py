#!/usr/bin/env python3
"""Differential test harness: run every case through numi-cli (the oracle) and a
candidate engine CLI, then report where the candidate differs from what it should say.

Cases file (TSV, '#' comments, blank lines ignored):
    category <TAB> input [<TAB> spec_expected [<TAB> tags]]
  spec_expected: the spec's answer where numi-cli is wrong (tag cli-bug). Blank = match numi-cli.
  tags (comma list):
    volatile  depends on the clock or live rates: compare the shape only (digits ignored)
    cli-bug   numi-cli disagrees with the spec; spec_expected is the answer
    comma     input is written in decimal-comma mode; needs spec_expected; numi-cli not used

Comparison ignores trailing zeros after the decimal point (20.00 == 20) unless --strict.

Decimal-comma mode (--comma): every point-mode case without a ',' in its input is also
run in comma form: 1.5 becomes 1,5 in the input and the expected answer, and the candidate
gets --comma-flag (default: "--decimal ,"). numi-cli has no such mode, so the expected
answer comes from the point-mode answer.

Usage:
  python3 numi_diff.py --oracle numi-cli --candidate "numi-ours" cases.tsv [--comma]
  python3 numi_diff.py --oracle numi-cli --candidate numi-cli cases.tsv   # sanity: numi-cli vs spec
"""
import argparse, collections, json, re, shlex, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

DEC = re.compile(r"(?<![\w.])(\d+)\.(\d+)(?![\w])")
DEC_ANY = re.compile(r"(\d)\.(\d)")

def run(cmd, expr, extra=()):
    try:
        p = subprocess.run(cmd + list(extra) + ["--", expr], capture_output=True,
                           text=True, timeout=20, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return "<timeout>"
    if "panicked" in p.stderr:
        return "<panic>"
    out = p.stdout.strip()
    return out if out else "error"

def strip_zeros(s, sep="."):
    pat = re.compile(r"(\d+)" + re.escape(sep) + r"(\d+)")
    def f(m):
        frac = m.group(2).rstrip("0")
        return m.group(1) + (sep + frac if frac else "")
    return pat.sub(f, s)

def to_comma(s):
    return DEC_ANY.sub(r"\1,\2", s)

def shape(s):
    return re.sub(r"\d+", "N", s)

def load(path):
    cases = []
    for ln in open(path, encoding="utf-8"):
        ln = ln.rstrip("\n")
        if not ln.strip() or ln.startswith("#"):
            continue
        parts = ln.split("\t") + ["", "", ""]
        cat, expr, spec, tags = parts[:4]
        cases.append(dict(category=cat, input=expr, spec=spec or None,
                          tags=[t for t in tags.split(",") if t]))
    return cases

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cases", nargs="+")
    ap.add_argument("--oracle", required=True)
    ap.add_argument("--candidate")
    ap.add_argument("--precision")
    ap.add_argument("--strict", action="store_true", help="exact string match, trailing zeros count")
    ap.add_argument("--comma", action="store_true", help="also run comma-decimal variants")
    ap.add_argument("--comma-flag", default="--decimal ,")
    ap.add_argument("--only", help="regex on category")
    ap.add_argument("--show", type=int, default=40, help="max failures printed per category")
    ap.add_argument("--json", help="write full results to this file")
    ap.add_argument("-j", type=int, default=16)
    a = ap.parse_args()
    extra = ["-p", a.precision] if a.precision else []
    cflag = shlex.split(a.comma_flag)
    cases = [c for p in a.cases for c in load(p)]
    if a.only:
        cases = [c for c in cases if re.search(a.only, c["category"])]
    oracle = shlex.split(a.oracle)
    cand = shlex.split(a.candidate) if a.candidate else None

    jobs = []  # (case, mode)
    for c in cases:
        if "comma" in c["tags"]:
            jobs.append((c, "comma-native"))
            continue
        jobs.append((c, "point"))
        if a.comma and "," not in c["input"]:
            jobs.append((c, "comma"))

    need_oracle = [c for c in cases if "comma" not in c["tags"]]
    with ThreadPoolExecutor(a.j) as ex:
        omap = dict(zip((c["input"] for c in need_oracle),
                        ex.map(lambda c: run(oracle, c["input"], extra), need_oracle)))
        def cand_run(job):
            c, mode = job
            if cand is None:
                return None
            if mode == "point":
                return run(cand, c["input"], extra)
            if mode == "comma":
                return run(cand, to_comma(c["input"]), extra + cflag)
            return run(cand, c["input"], extra + cflag)
        couts = list(ex.map(cand_run, jobs))

    stats = collections.OrderedDict(); fails = collections.defaultdict(list); results = []
    for (c, mode), got in zip(jobs, couts):
        ov = omap.get(c["input"])
        want = c["spec"] if c["spec"] is not None else ov
        if mode == "comma":
            want = to_comma(want)
        sep = "." if mode == "point" else ","
        g, w = (got, want) if a.strict else (strip_zeros(got or "", sep), strip_zeros(want or "", sep))
        ok = (shape(g) == shape(w)) if "volatile" in c["tags"] else (g == w)
        key = c["category"] + ("" if mode == "point" else " [comma]")
        s = stats.setdefault(key, [0, 0]); s[0 if ok else 1] += 1
        r = dict(c, mode=mode, oracle=ov, candidate=got, expected=want, ok=ok)
        results.append(r)
        if not ok:
            fails[key].append(r)
    for key, rs in fails.items():
        for r in rs[:a.show]:
            src = "spec" if r["spec"] or r["mode"] != "point" else "numi-cli"
            inp = r["input"] if r["mode"] != "comma" else to_comma(r["input"])
            print(f'FAIL [{key}] {inp!r}: got {r["candidate"]!r}, want ({src}) {r["expected"]!r}')
        if len(rs) > a.show:
            print(f"  ... {len(rs) - a.show} more in {key}")
    tp = sum(v[0] for v in stats.values()); tf = sum(v[1] for v in stats.values())
    print(f"\n{'category':<30} pass  fail")
    for k, (p, f) in stats.items():
        print(f"{k:<30} {p:>4}  {f:>4}")
    print(f"{'TOTAL':<30} {tp:>4}  {tf:>4}")
    if a.json:
        json.dump(results, open(a.json, "w"), indent=1, ensure_ascii=False)
    sys.exit(1 if tf else 0)

if __name__ == "__main__":
    main()
