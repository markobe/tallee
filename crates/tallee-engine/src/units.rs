//! The unit table. Every unit is a scale factor times a dimension vector, so
//! compound units (GB/s, km/h, $/h, m²) come from multiplying and dividing.

use crate::num::{self, Rat};
use num_traits::{One, Zero};
use std::sync::OnceLock;

/// Dimension slots: length, mass, time, data, temperature, angle, currency.
pub const NDIM: usize = 7;
pub type Dims = [i8; NDIM];
const L: usize = 0;
const M: usize = 1;
const T: usize = 2;
const D: usize = 3;
const K: usize = 4;
const A: usize = 5;
pub const CUR: usize = 6;

#[derive(Debug, Clone)]
pub struct UnitDef {
    /// Shown after the value, e.g. `km`, `mi.`, `°C`.
    pub sym: String,
    /// Accepted spellings matched exactly (symbols; case-sensitive).
    pub exact: Vec<String>,
    /// Accepted spellings matched without case (long names).
    pub names: Vec<String>,
    /// Size in base units (m, g, s, bit, K, rad, USD).
    pub factor: Rat,
    /// Offset for temperature: base = (value + offset) * factor.
    pub offset: Rat,
    pub dims: Dims,
    /// ISO code for currencies.
    pub code: Option<String>,
}

pub struct Table {
    pub units: Vec<UnitDef>,
}

fn d(idx: usize, p: i8) -> Dims {
    let mut x = [0; NDIM];
    x[idx] = p;
    x
}

fn r(s: &str) -> Rat {
    num::parse(s)
}

struct B<'a>(&'a mut Vec<UnitDef>);

impl B<'_> {
    fn add(&mut self, sym: &str, exact: &[&str], names: &[&str], factor: Rat, dims: Dims) -> usize {
        let mut ex: Vec<String> = exact.iter().map(|s| s.to_string()).collect();
        if !ex.iter().any(|e| e == sym) {
            ex.push(sym.to_string());
        }
        self.0.push(UnitDef {
            sym: sym.into(),
            exact: ex,
            names: names.iter().map(|s| s.to_lowercase()).collect(),
            factor,
            offset: Rat::zero(),
            dims,
            code: None,
        });
        self.0.len() - 1
    }
    fn plural(names: &[&str]) -> Vec<String> {
        let mut v = Vec::new();
        for n in names {
            v.push(n.to_string());
            if n.ends_with('y') && !n.ends_with("ay") {
                v.push(format!("{}ies", &n[..n.len() - 1]));
            } else if n.ends_with("ch") || n.ends_with('s') || n.ends_with('x') {
                v.push(format!("{n}es"));
            } else {
                v.push(format!("{n}s"));
            }
        }
        v
    }
    fn addp(
        &mut self,
        sym: &str,
        exact: &[&str],
        names: &[&str],
        factor: Rat,
        dims: Dims,
    ) -> usize {
        let p = Self::plural(names);
        let pr: Vec<&str> = p.iter().map(|s| s.as_str()).collect();
        self.add(sym, exact, &pr, factor, dims)
    }
}

const SI: &[(&str, &str, &str, &str)] = &[
    // symbol prefix, alt symbol prefix, name prefix, factor
    ("P", "", "peta", "1e15"),
    ("T", "", "tera", "1e12"),
    ("G", "", "giga", "1e9"),
    ("M", "", "mega", "1e6"),
    ("k", "", "kilo", "1e3"),
    ("h", "", "hecto", "1e2"),
    ("da", "", "deca", "1e1"),
    ("d", "", "deci", "1e-1"),
    ("c", "", "centi", "1e-2"),
    ("m", "", "milli", "1e-3"),
    ("µ", "u", "micro", "1e-6"),
    ("n", "", "nano", "1e-9"),
    ("p", "", "pico", "1e-12"),
];

fn build() -> Table {
    let mut v = Vec::new();
    let mut b = B(&mut v);
    // --- length (base: metre)
    b.addp("m", &[], &["meter", "metre"], Rat::one(), d(L, 1));
    for (sp, alt, np, f) in SI {
        let sym = format!("{sp}m");
        if sym == "Pm" || sym == "Tm" || sym == "Gm" || sym == "Mm" || sym == "hm" || sym == "dam" {
            continue;
        }
        let mut ex = vec![];
        if !alt.is_empty() {
            ex.push(format!("{alt}m"));
        }
        let names = [format!("{np}meter"), format!("{np}metre")];
        let exr: Vec<&str> = ex.iter().map(|s| s.as_str()).collect();
        let nr: Vec<&str> = names.iter().map(|s| s.as_str()).collect();
        b.addp(&sym, &exr, &nr, r(f), d(L, 1));
    }
    let inch = r("0.0254");
    b.addp(
        "″",
        &["in.", "\""],
        &["inch", "inche"],
        inch.clone(),
        d(L, 1),
    );
    b.addp("ft", &["′", "'"], &["foot", "feet"], r("0.3048"), d(L, 1));
    b.addp("yd", &[], &["yard"], r("0.9144"), d(L, 1));
    b.addp("mi.", &["mi"], &["mile"], r("1609.344"), d(L, 1));
    b.addp("mil", &[], &["mil", "thou"], r("0.0000254"), d(L, 1));
    b.addp("pt", &[], &["point"], inch.clone() / num::int(72), d(L, 1));
    b.addp("line", &[], &["line"], inch.clone() / num::int(12), d(L, 1));
    b.addp("hand", &[], &["hand"], r("0.1016"), d(L, 1));
    b.addp("rod", &[], &["rod"], r("5.0292"), d(L, 1));
    b.addp("chain", &[], &["chain"], r("20.1168"), d(L, 1));
    b.addp("furlong", &[], &["furlong"], r("201.168"), d(L, 1));
    b.addp("cable", &[], &["cable"], r("185.3184"), d(L, 1));
    b.addp("n.m.", &["nmi"], &["nautical mile"], r("1853.184"), d(L, 1));
    b.addp("league", &[], &["league"], r("4828.032"), d(L, 1));
    b.addp("px", &[], &["pixel"], inch.clone() / num::int(96), d(L, 1));
    b.addp("em", &[], &["em"], inch.clone() / num::int(6), d(L, 1));
    // --- area
    b.addp("ha", &[], &["hectare"], r("10000"), d(L, 2));
    b.addp("a", &[], &["are"], r("100"), d(L, 2));
    b.addp("acre", &["ac"], &["acre"], r("4046.8564224"), d(L, 2));
    // --- volume (base m³)
    b.addp("L", &["l"], &["liter", "litre"], r("0.001"), d(L, 3));
    for (sp, _alt, np, f) in SI {
        let sym = match *sp {
            "m" => "ml",
            "c" => "cL",
            "d" => "dL",
            "k" => "kL",
            "h" => "hL",
            "µ" => "µL",
            _ => continue,
        };
        let lower = sym.to_lowercase();
        let up = format!("{sp}L");
        let names = [format!("{np}liter"), format!("{np}litre")];
        let nr: Vec<&str> = names.iter().map(|s| s.as_str()).collect();
        b.addp(sym, &[&lower, &up], &nr, r(f) * r("0.001"), d(L, 3));
    }
    b.addp(
        "tsp.",
        &["tsp"],
        &["teaspoon"],
        r("0.00000492892159375"),
        d(L, 3),
    );
    b.addp(
        "tbsp.",
        &["tbsp"],
        &["tablespoon"],
        r("0.00001478676478125"),
        d(L, 3),
    );
    b.addp("cup", &[], &["cup"], r("0.0002365882365"), d(L, 3));
    b.addp("pint", &["pt."], &["pint"], r("0.000473176473"), d(L, 3));
    b.addp("qt.", &["qt"], &["quart"], r("0.000946352946"), d(L, 3));
    b.addp("gal.", &["gal"], &["gallon"], r("0.003785411784"), d(L, 3));
    // --- mass (base gram)
    b.addp("g", &[], &["gram", "gramme"], Rat::one(), d(M, 1));
    for (sp, alt, np, f) in SI {
        if !matches!(*sp, "k" | "m" | "µ" | "n" | "c" | "d") {
            continue;
        }
        let sym = format!("{sp}g");
        let mut ex = vec![];
        if !alt.is_empty() {
            ex.push(format!("{alt}g"));
        }
        let names = [format!("{np}gram"), format!("{np}gramme")];
        let exr: Vec<&str> = ex.iter().map(|s| s.as_str()).collect();
        let nr: Vec<&str> = names.iter().map(|s| s.as_str()).collect();
        b.addp(&sym, &exr, &nr, r(f), d(M, 1));
    }
    b.addp(
        "t",
        &[],
        &["tonne", "ton", "metric ton"],
        r("1000000"),
        d(M, 1),
    );
    b.addp("ct", &[], &["carat"], r("0.2"), d(M, 1));
    b.addp("centner", &[], &["centner"], r("100000"), d(M, 1));
    b.addp("lb", &["lbs"], &["pound"], r("453.59237"), d(M, 1));
    b.addp("st", &[], &["stone"], r("6350.29318"), d(M, 1));
    b.addp("oz", &[], &["ounce"], r("28.349523125"), d(M, 1));
    // --- time (base second)
    b.addp("s", &["sec"], &["second", "sec"], Rat::one(), d(T, 1));
    b.addp("ms", &[], &["millisecond"], r("0.001"), d(T, 1));
    b.addp("µs", &["us"], &["microsecond"], r("0.000001"), d(T, 1));
    b.addp("ns", &[], &["nanosecond"], r("0.000000001"), d(T, 1));
    b.addp("min", &["mins"], &["minute"], r("60"), d(T, 1));
    b.addp("h", &["hr", "hrs"], &["hour"], r("3600"), d(T, 1));
    b.addp("day", &[], &["day"], r("86400"), d(T, 1));
    b.addp("w", &["wk", "wks"], &["week"], r("604800"), d(T, 1));
    b.addp("mon.", &["mon"], &["month"], r("2628000"), d(T, 1));
    b.addp("yr", &["yrs"], &["year"], r("31536000"), d(T, 1));
    // --- frequency
    b.add("Hz", &[], &["hertz"], Rat::one(), d(T, -1));
    b.add("kHz", &[], &["kilohertz"], r("1e3"), d(T, -1));
    b.add("MHz", &[], &["megahertz"], r("1e6"), d(T, -1));
    b.add("GHz", &[], &["gigahertz"], r("1e9"), d(T, -1));
    b.add("THz", &[], &["terahertz"], r("1e12"), d(T, -1));
    b.add("rpm", &[], &["rpm"], r("1/60"), d(T, -1));
    // --- data (base bit)
    b.addp("b", &[], &["bit"], Rat::one(), d(D, 1));
    b.addp("B", &[], &["byte"], r("8"), d(D, 1));
    let dec = [
        ("k", "kilo", "1e3"),
        ("M", "mega", "1e6"),
        ("G", "giga", "1e9"),
        ("T", "tera", "1e12"),
        ("P", "peta", "1e15"),
        ("E", "exa", "1e18"),
    ];
    for (p, np, f) in dec {
        let ex_b: Vec<String> = if p == "k" { vec!["Kb".into()] } else { vec![] };
        let exr: Vec<&str> = ex_b.iter().map(|s| s.as_str()).collect();
        b.addp(
            &format!("{p}b"),
            &exr,
            &[&format!("{np}bit")],
            r(f),
            d(D, 1),
        );
        let ex_b: Vec<String> = if p == "k" { vec!["KB".into()] } else { vec![] };
        let exr: Vec<&str> = ex_b.iter().map(|s| s.as_str()).collect();
        b.addp(
            &format!("{p}B"),
            &exr,
            &[&format!("{np}byte")],
            r(f) * r("8"),
            d(D, 1),
        );
    }
    let bin = [
        ("Ki", "kibi", 1u32),
        ("Mi", "mebi", 2),
        ("Gi", "gibi", 3),
        ("Ti", "tebi", 4),
        ("Pi", "pebi", 5),
        ("Ei", "exbi", 6),
    ];
    for (p, np, e) in bin {
        let f = Rat::from_integer(num_traits::pow(num_bigint::BigInt::from(1024), e as usize));
        b.addp(
            &format!("{p}b"),
            &[],
            &[&format!("{np}bit")],
            f.clone(),
            d(D, 1),
        );
        b.addp(
            &format!("{p}B"),
            &[],
            &[&format!("{np}byte")],
            f * r("8"),
            d(D, 1),
        );
    }
    let mut rate = d(D, 1);
    rate[T] = -1;
    b.add("kbps", &["Kbps"], &[], r("1e3"), rate);
    b.add("Mbps", &[], &[], r("1e6"), rate);
    b.add("Gbps", &[], &[], r("1e9"), rate);
    b.add("Tbps", &[], &[], r("1e12"), rate);
    // --- speed
    let mut speed = d(L, 1);
    speed[T] = -1;
    b.add("mph", &[], &["miles per hour"], r("1609.344/3600"), speed);
    b.addp("kn", &["kt"], &["knot"], r("1852/3600"), speed);
    // --- temperature (base kelvin)
    b.add("K", &[], &["kelvin", "kelvins"], Rat::one(), d(K, 1));
    let c = b.add(
        "°C",
        &["C", "℃"],
        &["celsius", "degrees celsius"],
        Rat::one(),
        d(K, 1),
    );
    v_offset(&mut b, c, r("273.15"));
    let f = b.add(
        "°F",
        &["F", "℉"],
        &["fahrenheit", "degrees fahrenheit"],
        r("5/9"),
        d(K, 1),
    );
    v_offset(&mut b, f, r("459.67"));
    // --- angle (base radian)
    b.addp("rad", &[], &["radian"], Rat::one(), d(A, 1));
    b.addp(
        "°",
        &["deg"],
        &["degree"],
        pi_rat() / num::int(180),
        d(A, 1),
    );
    // --- currencies
    for (code, sym_before, sym_after, exact, names, usd_rate) in CURRENCIES {
        let mut ex: Vec<String> = exact.iter().map(|s| s.to_string()).collect();
        ex.push(code.to_string());
        let mut nm: Vec<String> = names.iter().map(|s| s.to_string()).collect();
        nm.push(code.to_lowercase());
        let sym = format!("{sym_before}|{sym_after}");
        v.push(UnitDef {
            sym,
            exact: ex,
            names: nm,
            factor: r("1") / r(usd_rate),
            offset: Rat::zero(),
            dims: d(CUR, 1),
            code: Some(code.to_string()),
        });
    }
    Table { units: v }
}

fn v_offset(b: &mut B, idx: usize, off: Rat) {
    b.0[idx].offset = off;
}

pub fn pi_rat() -> Rat {
    r("3.14159265358979323846264338327950288")
}

/// (code, symbol before, symbol after, extra exact spellings, names, units per USD).
/// Units per USD is a built-in snapshot used when no rates table is supplied.
type Cur = (
    &'static str,
    &'static str,
    &'static str,
    &'static [&'static str],
    &'static [&'static str],
    &'static str,
);
pub const CURRENCIES: &[Cur] = &[
    (
        "USD",
        "$",
        "",
        &["$", "US$"],
        &["dollar", "dollars", "usd"],
        "1",
    ),
    ("EUR", "€ ", "", &["€"], &["euro", "euros"], "0.935888152"),
    (
        "GBP",
        "£ ",
        "",
        &["£"],
        &["pound sterling", "pounds sterling", "quid"],
        "0.7828110353",
    ),
    ("JPY", "¥ ", "", &["¥"], &["yen"], "161.6516221693"),
    (
        "CAD",
        "$",
        " CAD",
        &["C$"],
        &["canadian dollar", "canadian dollars"],
        "1.4435648807",
    ),
    (
        "AUD",
        "$",
        " AUD",
        &["A$"],
        &["australian dollar", "australian dollars"],
        "1.5478198957",
    ),
    ("NZD", "$", " NZD", &["NZ$"], &[], "1.8678147501"),
    (
        "CHF",
        "",
        " SFr.",
        &[],
        &["franc", "francs", "swiss franc", "swiss francs"],
        "0.8693574991",
    ),
    (
        "RUB",
        "",
        " ₽",
        &["₽"],
        &["rouble", "roubles", "ruble", "rubles"],
        "83.4458",
    ),
    (
        "BTC",
        "",
        " B⃦",
        &["₿"],
        &["bitcoin", "bitcoins"],
        "0.0000211799",
    ),
    (
        "ETH",
        "",
        " ETH",
        &[],
        &["ether", "ethereum"],
        "0.0006349888",
    ),
    (
        "CNY",
        "",
        " ¥",
        &["RMB"],
        &["yuan", "renminbi"],
        "6.7156526124",
    ),
    ("RSD", "", " RSD", &[], &["dinar", "dinars"], "110.384846"),
    (
        "INR",
        "INR ",
        "",
        &["₹"],
        &["rupee", "rupees"],
        "92.4779159643",
    ),
    ("SEK", "", " kr", &[], &[], "10.54175"),
    ("NOK", "", " kr", &[], &[], "9.994065"),
    ("DKK", "", " kr.", &[], &[], "7.008605"),
    ("PLN", "", " zł", &["zł"], &["zloty"], "4.15299"),
    ("CZK", "", " Kč", &["Kč"], &["koruna"], "22.9561"),
    ("HUF", "", " Ft", &[], &["forint"], "343.3995"),
    (
        "BRL",
        "R$ ",
        "",
        &["R$"],
        &["real", "reais"],
        "5.6857077011",
    ),
    ("MXN", "$ ", "", &[], &["peso", "pesos"], "20.0280068491"),
    ("KRW", "￦ ", "", &["₩", "￦"], &["won"], "1347.4356079705"),
    ("HKD", "HK$ ", "", &["HK$"], &[], "7.835305"),
    ("SGD", "S$ ", "", &["S$"], &[], "1.302925"),
    ("TRY", "₺", "", &["₺"], &["lira"], "51.406775"),
    ("ZAR", "R ", "", &[], &["rand"], "17.75363"),
    ("UAH", "", " UAH", &["₴"], &["hryvnia"], "45.2542"),
];

pub fn table() -> &'static Table {
    static T: OnceLock<Table> = OnceLock::new();
    T.get_or_init(build)
}

impl Table {
    /// Find a unit by a single spelling: exact symbols first, then names without case.
    pub fn lookup(&self, word: &str) -> Option<usize> {
        if let Some(i) = self
            .units
            .iter()
            .position(|u| u.exact.iter().any(|e| e == word))
        {
            return Some(i);
        }
        let lw = word.to_lowercase();
        if lw.chars().count() < 3 {
            return None;
        }
        self.units.iter().position(|u| u.names.contains(&lw))
    }
    pub fn by_code(&self, code: &str) -> Option<usize> {
        self.units
            .iter()
            .position(|u| u.code.as_deref() == Some(code))
    }
    pub fn by_sym(&self, sym: &str) -> Option<usize> {
        self.units.iter().position(|u| u.sym == sym)
    }
}

/// A product of units with integer powers, e.g. GB·s⁻¹.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct UnitExpr(pub Vec<(usize, i32)>);

impl UnitExpr {
    pub fn none() -> Self {
        UnitExpr(Vec::new())
    }
    pub fn one(u: usize) -> Self {
        UnitExpr(vec![(u, 1)])
    }
    pub fn is_none(&self) -> bool {
        self.0.is_empty()
    }
    pub fn dims(&self) -> [i32; NDIM] {
        let t = table();
        let mut out = [0i32; NDIM];
        for (u, p) in &self.0 {
            for (k, o) in out.iter_mut().enumerate() {
                *o += t.units[*u].dims[k] as i32 * p;
            }
        }
        out
    }
    /// Factor to base units, given currency factors (USD per unit) in `rates`.
    pub fn factor(&self, rates: &dyn Fn(usize) -> Rat) -> Rat {
        let mut f = Rat::one();
        for (u, p) in &self.0 {
            let uf = rates(*u);
            f *= num::powi(&uf, *p as i64).unwrap_or_else(Rat::one);
        }
        f
    }
    /// A single temperature unit to the first power.
    pub fn temperature(&self) -> Option<usize> {
        match self.0.as_slice() {
            [(u, 1)] if table().units[*u].dims[K] == 1 => Some(*u),
            _ => None,
        }
    }
    pub fn currency(&self) -> Option<usize> {
        match self.0.as_slice() {
            [(u, 1)] if table().units[*u].code.is_some() => Some(*u),
            _ => None,
        }
    }
    pub fn mul(&self, other: &UnitExpr, sign: i32) -> UnitExpr {
        let mut v = self.0.clone();
        for (u, p) in &other.0 {
            if let Some(e) = v.iter_mut().find(|(x, _)| x == u) {
                e.1 += p * sign;
            } else {
                v.push((*u, p * sign));
            }
        }
        v.retain(|(_, p)| *p != 0);
        UnitExpr(v)
    }
    pub fn pow(&self, n: i32) -> UnitExpr {
        UnitExpr(self.0.iter().map(|(u, p)| (*u, p * n)).collect())
    }
    pub fn display(&self) -> String {
        let t = table();
        let sup = |p: i32| -> String {
            match p {
                1 => String::new(),
                2 => "²".into(),
                3 => "³".into(),
                n => format!("^{n}"),
            }
        };
        let name = |u: usize| -> String {
            let def = &t.units[u];
            match &def.code {
                Some(c) => {
                    let (b, _) = def.sym.split_once('|').unwrap();
                    let b = b.trim();
                    if b.is_empty() || b == "$" && c != "USD" {
                        c.clone()
                    } else {
                        b.to_string()
                    }
                }
                None => def.sym.clone(),
            }
        };
        let num: Vec<String> = self
            .0
            .iter()
            .filter(|(_, p)| *p > 0)
            .map(|(u, p)| format!("{}{}", name(*u), sup(*p)))
            .collect();
        let den: Vec<String> = self
            .0
            .iter()
            .filter(|(_, p)| *p < 0)
            .map(|(u, p)| format!("{}{}", name(*u), sup(-*p)))
            .collect();
        let mut s = if num.is_empty() {
            if den.is_empty() {
                String::new()
            } else {
                "1".into()
            }
        } else {
            num.join("·")
        };
        for d in den {
            s.push('/');
            s.push_str(&d);
        }
        s
    }
}

pub fn is_dimensionless(d: &[i32; NDIM]) -> bool {
    d.iter().all(|x| *x == 0)
}
