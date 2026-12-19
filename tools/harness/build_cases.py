#!/usr/bin/env python3
"""Run generated cases through numi-cli, check each answer against the independent
reference, and write cases TSV lines. Where numi-cli disagrees with the reference,
the reference (formatted Numi-style) becomes spec_expected and the case is tagged cli-bug.

usage: build_cases.py NUMI_CLI generated.jsonl > generated.tsv   (summary on stderr)
"""
import json, re, subprocess, sys, collections
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal as D, ROUND_HALF_UP, InvalidOperation

NUM = re.compile(r"^(-?\d+(?:\.\d+)?)(?:\s*(.*))?$")

def run(cli, expr):
    try:
        p = subprocess.run([cli, "--", expr], capture_output=True, text=True, timeout=20, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return "<timeout>"
    if "panicked" in p.stderr: return "<panic>"
    return p.stdout.strip() or "error"

def parse(out):
    s = out.strip()
    unit_pre = ""
    for pre in ("$", "£", "€ ", "¥ ", "₽ "):
        if s.startswith(pre):
            unit_pre, s = pre.strip(), s[len(pre):]
            break
    m = NUM.match(s)
    if not m: return None
    try: v = D(m.group(1))
    except InvalidOperation: return None
    return v, unit_pre or (m.group(2) or "").strip()

def q2(v): return v.quantize(D("0.01"), ROUND_HALF_UP)

def fmt(v, unit):
    s = format(q2(v), "f")
    if "." in s: s = s.rstrip("0").rstrip(".")
    if s == "-0": s = "0"
    if unit == "": return s
    if unit in ("$", "£"): return ("-" + unit + s[1:]) if s.startswith("-") else unit + s
    if unit in ("€", "¥", "₽"): return f"{unit} {s}"
    return f"{s} {unit}"

def main():
    cli, src = sys.argv[1], sys.argv[2]
    cases = [json.loads(l) for l in open(src, encoding="utf-8")]
    with ThreadPoolExecutor(16) as ex:
        outs = list(ex.map(lambda c: run(cli, c["input"]), cases))
    stats = collections.Counter(); per = collections.defaultdict(collections.Counter)
    cur = None
    for c, out in zip(cases, outs):
        tags = list(c["tags"]); spec = ""
        if "expect-error" in tags:
            ok = out == "error"
            spec = "" if ok else "error"
            tags.remove("expect-error")
        elif c["ref"] is None:
            ok = True
        else:
            ru = c["ref"][1]
            if ru == "base":
                ok = out == c["ref"][0]
                spec = "" if ok else c["ref"][0]
            else:
                rv = D(c["ref"][0])
                p = parse(out)
                ok = p is not None and p[1] == ru and abs(p[0] - rv) <= D("0.005000001")
                spec = "" if ok else fmt(rv, ru)
        if not ok: tags.append("cli-bug")
        stats["agree" if ok else "cli-bug"] += 1
        per[c["category"]]["agree" if ok else "cli-bug"] += 1
        if c["category"] != cur:
            print(f"\n# --- {c['category']} (generated) ---"); cur = c["category"]
        print("\t".join([c["category"], c["input"], spec, ",".join(tags)]).rstrip("\t"))
    print(f"agree {stats['agree']}  cli-bug {stats['cli-bug']}", file=sys.stderr)
    for k, v in per.items(): print(f"  {k:<20} agree {v['agree']:>4}  cli-bug {v['cli-bug']:>4}", file=sys.stderr)
    with open("/tmp/cli_outputs.json", "w") as f:
        json.dump([[c["input"], c["ref"], o] for c, o in zip(cases, outs)], f, ensure_ascii=False)

main()
