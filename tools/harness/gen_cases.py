#!/usr/bin/env python3
"""Generate the Numi test corpus with an independent reference answer per case.

Writes generated.jsonl: one case per line
  {category, input, ref: [value_str, unit] | null, tags: [...]}
ref is computed here from public definitions (unit factors, percent formulas,
plain maths); null means "no independent reference, trust numi-cli".
Deterministic: fixed random seed.
"""
import json, math, random, sys
from decimal import Decimal as D, getcontext, ROUND_HALF_UP
getcontext().prec = 60
R = random.Random(20261217)
OUT = []

def add(cat, inp, ref=None, unit="", tags=()):
    OUT.append({"category": cat, "input": inp,
                "ref": None if ref is None else [str(ref), unit], "tags": list(tags)})

def num_str(d):
    s = format(d, "f")
    return s

VALUES = [D("1"), D("2.5"), D("3"), D("10"), D("12"), D("100"), D("0.5"), D("1234.5"), D("7"), D("42"), D("0.25"), D("60")]

# ---------------- arithmetic: random expressions with a reference evaluator
def rnd_num():
    k = R.random()
    if k < 0.55: return D(R.randint(0, 999))
    if k < 0.85: return D(R.randint(0, 9999)) / D(10) ** R.randint(1, 3)
    return D(R.randint(1, 20))

def gen_expr(depth):
    """returns (string, value) honouring numi-cli precedence; avoids div by 0."""
    if depth == 0 or R.random() < 0.3:
        n = rnd_num()
        return num_str(n), n
    op = R.choice(["+", "-", "*", "/", "+", "-", "*"])
    ls, lv = gen_expr(depth - 1)
    rs, rv = gen_expr(depth - 1)
    if op == "/" and rv == 0:
        rs, rv = "4", D(4)
    paren = R.random() < 0.5
    s = f"({ls} {op} {rs})" if paren else None
    v = {"+": lv + rv, "-": lv - rv, "*": lv * rv, "/": (lv / rv) if rv else D(0)}[op]
    if paren:
        return s, v
    # wrap in parens anyway when mixing so string semantics == tree semantics
    return f"({ls} {op} {rs})", v

for _ in range(450):
    s, v = gen_expr(R.randint(1, 3))
    if s.startswith("(") and s.endswith(")") and R.random() < 0.7:
        # drop the outermost parens: same value
        depth = 0; ok = True
        for i, ch in enumerate(s):
            depth += ch == "("; depth -= ch == ")"
            if depth == 0 and i < len(s) - 1: ok = False; break
        if ok: s = s[1:-1]
    add("arith-random", s, v)

# precedence without parens (numi-cli rules: * / before + -)
for _ in range(120):
    a, b, c = (D(R.randint(1, 50)) for _ in range(3))
    op1, op2 = R.choice("+-*/"), R.choice("+-*/")
    def ap(x, o, y): return {"+": x + y, "-": x - y, "*": x * y, "/": x / y}[o]
    hi = lambda o: o in "*/"
    if hi(op2) and not hi(op1): v = ap(a, op1, ap(b, op2, c))
    else: v = ap(ap(a, op1, b), op2, c)
    add("arith-precedence", f"{a} {op1} {b} {op2} {c}", v)

for _ in range(60):
    b, e = R.randint(1, 12), R.randint(0, 6)
    add("arith-power", f"{b}^{e}", D(b) ** e)
for _ in range(40):
    a, b = R.randint(-50, 200), R.randint(1, 13)
    # numi-cli: result has the sign of the dividend (truncated mod)
    v = D(a) % D(b)
    add("arith-mod", f"{a} mod {b}", v)

WORD_OPS = [("plus", "+"), ("and", "+"), ("with", "+"), ("minus", "-"), ("subtract", "-"),
            ("without", "-"), ("times", "*"), ("multiplied by", "*"), ("mul", "*"), ("x", "*"),
            ("divide by", "/"), ("divide", "/")]
for w, o in WORD_OPS:
    for _ in range(9):
        a, b = D(R.randint(1, 500)), D(R.randint(1, 40))
        v = {"+": a + b, "-": a - b, "*": a * b, "/": a / b}[o]
        add("word-operators", f"{a} {w} {b}", v)

for _ in range(80):
    a, b = R.randint(0, 255), R.randint(0, 255)
    o = R.choice(["&", "|", "xor", "<<", ">>"])
    if o in ("<<", ">>"): b = R.randint(0, 8)
    v = {"&": a & b, "|": a | b, "xor": a ^ b, "<<": a << b, ">>": a >> b}[o]
    add("bitwise", f"{a} {o} {b}", D(v))

# ---------------- numerals
for _ in range(160):
    n = R.randint(0, 100000)
    k = R.randint(0, 5)
    if k == 0: add("numerals", f"{n} in hex", hex(n), "base")
    elif k == 1: add("numerals", f"{n} in binary", "0b" + format(n, "b"), "base")
    elif k == 2: add("numerals", f"{n} in octal", "0o" + format(n, "o"), "base")
    elif k == 3:
        m = R.randint(0, 99)  # the result takes the base of the last operand with one
        add("numerals", hex(n) + f" + {m}", hex(n + m), "base")
    elif k == 4: add("numerals", f"0b{n:b} in hex" if n < 4096 else f"0o{n:o} in hex",
                     hex(n), "base")
    else: add("numerals", f"0x{n:x} in binary" if n < 4096 else f"0x{n:x} in octal",
              ("0b" + format(n, "b")) if n < 4096 else ("0o" + format(n, "o")), "base")

# ---------------- scales
for _ in range(70):
    n = D(R.choice([1, 2, 3, 5, 12, 250])) * (D(R.randint(1, 9)) / 2)
    s, mult = R.choice([("k", 1000), (" thousand", 1000), ("M", 10**6), (" million", 10**6), (" billion", 10**9)])
    cur = R.choice(["", "$", " EUR"])
    inp = (f"${n}{s}" if cur == "$" else f"{n}{s}{cur}")
    add("scales", inp, n * mult, {"": "", "$": "$", " EUR": "€"}[cur])

# ---------------- percentages
CUR = [("", ""), ("$", "$"), (" EUR", "€")]
def money(v, c): return f"${v}" if c == "$" else f"{v}{c}"
for _ in range(17):
    x = D(R.choice([5, 10, 12.5, 15, 20, 25, 33, 50, 75, 110]))
    y = D(R.randint(1, 900))
    y2 = D(R.randint(1, 900))
    c, u = R.choice(CUR)
    h = x / 100
    add("percent", f"{x}% of {money(y, c)}", h * y, u)
    add("percent", f"{x}% on {money(y, c)}", y * (1 + h), u)
    add("percent", f"{x}% off {money(y, c)}", y * (1 - h), u)
    add("percent", f"{money(y, c)} + {x}%", y * (1 + h), u)
    add("percent", f"{money(y, c)} - {x}%", y * (1 - h), u)
    add("percent", f"{money(y, c)} as a % of {money(y2, c)}", y / y2 * 100, "%")
    add("percent", f"{money(y, c)} as a % on {money(y2, c)}", (y - y2) / y2 * 100, "%")
    add("percent", f"{money(y2, c)} as a % off {money(y, c)}", (y - y2) / y * 100, "%")
    add("percent", f"{x}% of what is {money(y, c)}", y / h, u)
    add("percent", f"{x}% on what is {money(y, c)}", y / (1 + h), u)
    add("percent", f"{x}% off what is {money(y, c)}", y / (1 - h) if h != 1 else None, u)
    add("percent", f"{y} * {x}%", y * h, "")

# ---------------- functions (float reference, fine at 2 decimals)
def f2d(x): return D(repr(x))
FUN = [("sqrt", math.sqrt, lambda: R.randint(0, 2000)), ("cbrt", lambda v: math.copysign(abs(v) ** (1/3), v), lambda: R.randint(0, 3000)),
       ("abs", abs, lambda: R.randint(-500, 500)), ("ln", math.log, lambda: R.randint(1, 1000)),
       ("round", None, lambda: R.randint(0, 9999) / 100), ("ceil", math.ceil, lambda: R.randint(0, 9999) / 100),
       ("floor", math.floor, lambda: R.randint(0, 9999) / 100),
       # Mac Numi: plain numbers in trig are degrees (sin 30 = 0.5)
       ("sin", lambda d: round(math.sin(math.radians(d)), 12), lambda: R.randint(0, 360)),
       ("cos", lambda d: round(math.cos(math.radians(d)), 12), lambda: R.randint(0, 360)),
       ("tan", lambda d: round(math.tan(math.radians(d)), 12), lambda: R.choice([d for d in range(0, 360) if d % 90 != 0 or d % 180 == 0])), ("sinh", math.sinh, lambda: R.randint(0, 500) / 100),
       ("cosh", math.cosh, lambda: R.randint(0, 500) / 100), ("tanh", math.tanh, lambda: R.randint(0, 500) / 100),
       ("fact", math.factorial, lambda: R.randint(0, 15)), ("log", math.log10, lambda: R.randint(1, 100000))]
for name, fn, argf in FUN:
    for i in range(13):
        a = argf()
        if name == "round":
            v = D(str(a)).quantize(D(1), ROUND_HALF_UP)
        else:
            v = f2d(fn(a))
        inp = f"{name}({a})" if i % 2 else f"{name} {a}"
        add("functions", inp, v)
for _ in range(12):
    deg = R.choice([0, 15, 30, 45, 60, 90, 120, 180, 270])
    fn = R.choice([("sin", math.sin), ("cos", math.cos), ("tan", math.tan)])
    if fn[0] == "tan" and deg in (90, 270): deg = 45
    add("functions-degrees", f"{fn[0]} {deg}°", f2d(round(fn[1](math.radians(deg)), 12)))
for _ in range(10):
    n, x = R.randint(2, 5), R.randint(1, 5000)
    add("functions", f"root {n} ({x})", f2d(x ** (1 / n)))
    add("functions", f"log {n} ({x})", f2d(math.log(x, n)))

# ---------------- units
def table(rows): return [(sp, sym, D(f)) for sp, sym, f in rows]
LEN = table([("m", "m", "1"), ("meters", "m", "1"), ("km", "km", "1000"), ("cm", "cm", "0.01"), ("mm", "mm", "0.001"),
             ("micrometer", "µm", "0.000001"), ("nm", "nm", "1e-9"), ("inch", "″", "0.0254"), ("inches", "″", "0.0254"),
             ("ft", "ft", "0.3048"), ("feet", "ft", "0.3048"), ("yards", "yd", "0.9144"), ("miles", "mi.", "1609.344"),
             ("nautical mile", "n.m.", "1853.184"), ("league", "league", "4828.032"), ("furlong", "furlong", "201.168"),
             ("chain", "chain", "20.1168"), ("cable", "cable", "185.3184"), ("rod", "rod", "5.0292"),
             ("hand", "hand", "0.1016"), ("mil", "mil", "0.0000254"), ("point", "pt", "0.000352777777777777777777777778")])
AREA = table([("sqm", "m²", "1"), ("sq km", "km²", "1000000"), ("sq ft", "ft²", "0.09290304"), ("square feet", "ft²", "0.09290304"),
              ("sq cm", "cm²", "0.0001"), ("hectare", "ha", "10000"), ("are", "a", "100"), ("acres", "acre", "4046.8564224"),
              ("sq in", "″²", "0.00064516")])
VOL = table([("L", "L", "1"), ("liters", "L", "1"), ("mL", "ml", "0.001"), ("ml", "ml", "0.001"), ("cu m", "m³", "1000"), ("cu cm", "cm³", "0.001"),
             ("cu ft", "ft³", "28.316846592"), ("cubic inches", "″³", "0.016387064"), ("gallons", "gal.", "3.785411784"),
             ("pints", "pint", "0.473176473"), ("quart", "qt.", "0.946352946"), ("cups", "cup", "0.2365882365"),
             ("tsp", "tsp.", "0.00492892159375"), ("tbsp", "tbsp.", "0.01478676478125"), ("dl", "dL", "0.1"), ("cl", "cL", "0.01")])
MASS = table([("g", "g", "1"), ("grams", "g", "1"), ("kg", "kg", "1000"), ("mg", "mg", "0.001"), ("tonne", "t", "1000000"),
              ("carat", "ct", "0.2"), ("centner", "centner", "100000"), ("pounds", "lb", "453.59237"), ("lb", "lb", "453.59237"),
              ("oz", "oz", "28.349523125"), ("stone", "st", "6350.29318"), ("lbs", "lb", "453.59237")])
DATA = table([("b", "b", "1"), ("bits", "b", "1"), ("B", "B", "8"), ("bytes", "B", "8"), ("kB", "kB", "8000"), ("MB", "MB", "8000000"),
              ("GB", "GB", "8000000000"), ("TB", "TB", "8000000000000"), ("Mb", "Mb", "1000000"), ("Gb", "Gb", "1000000000"),
              ("KiB", "KiB", "8192"), ("MiB", "MiB", "8388608"), ("GiB", "GiB", "8589934592"), ("TiB", "TiB", "8796093022208")])
TIME = table([("s", "s", "1"), ("seconds", "s", "1"), ("ms", "ms", "0.001"), ("min", "min", "60"), ("minutes", "min", "60"),
              ("h", "h", "3600"), ("hours", "h", "3600"), ("days", "day", "86400"), ("weeks", "w", "604800"),
              ("months", "mon.", "2628000"), ("years", "yr", "31536000"), ("wk", "w", "604800")])
ANG = table([("rad", "rad", "1"), ("radians", "rad", "1"), ("degrees", "°", str(D(math.pi) / 180)), ("deg", "°", str(D(math.pi) / 180))])
SPEED = table([("km/h", "km/h", str(D(1) / D("3.6"))), ("mph", "mph", "0.44704"), ("m/s", "m/s", "1"), ("knots", "kn", str(D(1852) / 3600)),
               ("kph", "km/h", str(D(1) / D("3.6")))])
CSS = table([("px", "px", str(D("0.0254") / 96)), ("pt", "pt", str(D("0.0254") / 72)), ("em", "em", str(D("0.0254") / 6)),
             ("inch", "″", "0.0254"), ("cm", "cm", "0.01"), ("mm", "mm", "0.001")])

def conv_cases(cat, tab, n, add_n):
    pairs = [(a, b) for a in tab for b in tab if a[1] != b[1]]
    R.shuffle(pairs)
    for a, b in pairs[:n]:
        v = R.choice(VALUES)
        add(cat, f"{v} {a[0]} in {b[0]}", v * a[2] / b[2], b[1])
    for a, b in pairs[n:n + add_n]:
        v, w = R.choice(VALUES), R.choice(VALUES)
        add(cat, f"{v} {a[0]} + {w} {b[0]}", (v * a[2] + w * b[2]) / b[2], b[1])
    for a in tab:
        v = R.choice(VALUES)
        add(cat, f"{v} {a[0]}", v, a[1])

conv_cases("units-length", LEN, 230, 40)
conv_cases("units-area", AREA, 60, 10)
conv_cases("units-volume", VOL, 120, 20)
conv_cases("units-mass", MASS, 90, 20)
conv_cases("units-data", DATA, 90, 15)
conv_cases("units-time", TIME, 80, 20)
conv_cases("units-angle", ANG, 4, 2)
conv_cases("units-speed", SPEED, 16, 4)
conv_cases("units-css", CSS, 25, 5)

TEMPS = [("C", "°C"), ("celsius", "°C"), ("F", "°F"), ("fahrenheit", "°F"), ("K", "K"), ("kelvin", "K")]
def to_k(v, s): return {"°C": v + D("273.15"), "°F": (v - 32) * 5 / 9 + D("273.15"), "K": v}[s]
def from_k(k, s): return {"°C": k - D("273.15"), "°F": (k - D("273.15")) * 9 / 5 + 32, "K": k}[s]
for _ in range(50):
    a, b = R.sample(TEMPS, 2)
    if a[1] == b[1]: continue
    v = D(R.choice([-40, 0, 20, 37, 100, 300, 451, 72]))
    add("units-temperature", f"{v} {a[0]} in {b[0]}", from_k(to_k(v, a[1]), b[1]), b[1])

# ---------------- currency (built-in rates; no independent reference)
CURS = ["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "RUB", "RSD", "AUD", "CNY", "BTC", "$", "€", "£", "dollars", "euro"]
for _ in range(150):
    a, b = R.sample(CURS, 2)
    v = R.choice(VALUES)
    if R.random() < 0.7:
        inp = (f"{a}{v}" if a in "$€£" else f"{v} {a}") + f" in {b}"
    else:
        inp = (f"{a}{v}" if a in "$€£" else f"{v} {a}") + " + " + (f"{b}{v}" if b in "$€£" else f"{v} {b}")
    add("currency", inp, None, tags=["volatile"])

# ---------------- dates (clock-dependent)
for _ in range(50):
    n = R.randint(1, 400)
    u = R.choice(["days", "weeks", "day", "week"])
    base = R.choice(["today", "tomorrow", "yesterday"])
    add("datetime", f"{base} {R.choice(['+', '-'])} {n} {u}", None, tags=["volatile"])
for z in ["PST", "New York", "London", "Tokyo", "Belgrade", "UTC"]:
    add("datetime", f"{z} time", None, tags=["volatile"])
    add("datetime", f"time in {z}", None, tags=["volatile"])

# ---------------- labels, comments, inline comments
for _ in range(70):
    a, b = D(R.randint(1, 300)), D(R.randint(1, 300))
    k = R.randint(0, 3)
    if k == 0: add("format", f"Item {R.randint(1,9)}: {a} + {b}", a + b)
    elif k == 1: add("format", f"{a} + {b} \"for the rent\"", a + b)
    elif k == 2: add("format", f"Total cost: ${a} + ${b}", a + b, "$")
    else: add("format", f"{a} * {b} // note", a * b)

# ---------------- variables and constants (single-line)
for _ in range(40):
    name = R.choice(["x", "rent", "v2", "total_cost", "a"])
    a = D(R.randint(1, 900))
    add("variables", f"{name} = {a}", a)
for _ in range(20):
    k = D(R.randint(1, 9))
    add("constants", f"pi * {k}", D(math.pi) * k)
    add("constants", f"e * {k}", D(math.e) * k)

# ---------------- errors and junk
JUNK = ["hello", "foo bar", "(2 + 3", "2 + (3", "* 3", "1/0", "0/0", "5 / 0", "abc + 1", "))", "in", "of",
        "+", "=", "2 in", "$", "€", "cm", "kg in", "1 kg in m", "1 m in kg", "5 USD in kg", "3 h in m", "today in kg"]
for j in JUNK:
    add("errors", j, None, tags=["expect-error"])

with open(sys.argv[1] if len(sys.argv) > 1 else "generated.jsonl", "w", encoding="utf-8") as f:
    for c in OUT:
        if c["ref"] is not None and c["ref"][0] == "None": c["ref"] = None
        f.write(json.dumps(c, ensure_ascii=False) + "\n")
print(len(OUT), "cases", file=sys.stderr)
