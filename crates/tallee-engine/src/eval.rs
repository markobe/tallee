//! Evaluates expression trees to values, and formats values for display.

use crate::num::{self, Rat};
use crate::parser::{Expr, PctOp, Target, zone};
use crate::units::{CUR, UnitExpr, is_dimensionless, table};
use num_bigint::BigInt;
use num_traits::{One, Signed, ToPrimitive, Zero};
use std::cell::RefCell;
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq)]
pub struct Q {
    pub v: Rat,
    pub u: UnitExpr,
    pub base: Option<u32>,
    /// 0 plain, 1 e-notation, 2 e-notation only for results that round to zero.
    pub sci: u8,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Val {
    Q(Q),
    Pct(Rat),
    /// Days since 1970-01-01.
    Date(i64),
    /// Seconds since the epoch, shown in the given offset (minutes); the flag
    /// says whether seconds are shown.
    DateTime(i64, i64, bool),
    /// Clock time: minutes after midnight UTC, shown in the given offset (minutes);
    /// the flag says whether the input named its zone (only then can it convert).
    Clock(i64, i64, bool),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EvalErr;

type R<T> = Result<T, EvalErr>;

pub struct Env<'a> {
    pub vars: &'a HashMap<String, Val>,
    pub prev: Option<&'a Val>,
    pub block: &'a [Val],
    /// Unix seconds and local offset in minutes.
    pub now: i64,
    pub local_offset: i64,
}

pub fn plain(v: Rat) -> Val {
    Val::Q(Q {
        v,
        u: UnitExpr::none(),
        base: None,
        sci: 0,
    })
}

fn q_of(v: Rat, u: UnitExpr) -> Q {
    Q {
        v,
        u,
        base: None,
        sci: 0,
    }
}

thread_local! {
    /// CSS settings for the sheet being evaluated: (pixels per inch, em in px).
    /// `ppi` and `em` are ordinary variables that the px and em units read.
    static CSS: RefCell<(Rat, Rat)> = RefCell::new((num::int(96), num::int(16)));
}

/// Reset the CSS settings (start of a sheet), or set them after `ppi =` / `em =`.
pub fn set_css(ppi: Option<Rat>, em_px: Option<Rat>) {
    CSS.with(|c| {
        let mut c = c.borrow_mut();
        if ppi.is_none() && em_px.is_none() {
            *c = (num::int(96), num::int(16));
        }
        if let Some(p) = ppi {
            c.0 = p;
        }
        if let Some(e) = em_px {
            c.1 = e;
        }
    });
}

thread_local! {
    /// Currency factors (USD per unit) from the rates table passed in, by unit index.
    static RATES: RefCell<HashMap<usize, Rat>> = RefCell::new(HashMap::new());
}

/// Install a rates table (ISO code to units per USD); codes it lacks keep the
/// built-in snapshot. `None` clears it.
pub fn set_rates(per_usd: Option<&std::collections::BTreeMap<String, String>>) {
    RATES.with(|r| {
        let mut r = r.borrow_mut();
        r.clear();
        let t = table();
        for (code, rate) in per_usd.into_iter().flatten() {
            let Some(u) = t.by_code(code) else { continue };
            let Some(x) = num::try_parse(rate) else {
                continue;
            };
            if x.is_positive() {
                r.insert(u, x.recip());
            }
        }
    });
}

/// Size of a unit in base units. px and em follow the sheet's ppi and em;
/// currencies follow the rates table.
fn cur_factor(u: usize) -> Rat {
    let def = &table().units[u];
    if def.code.is_some() {
        if let Some(f) = RATES.with(|r| r.borrow().get(&u).cloned()) {
            return f;
        }
    }
    match def.sym.as_str() {
        "px" | "em" => CSS.with(|c| {
            let (ppi, em) = &*c.borrow();
            let px = num::parse("0.0254") / ppi;
            if def.sym == "px" { px } else { px * em }
        }),
        _ => def.factor.clone(),
    }
}

/// The value of an `em =` assignment in pixels: a length converts, a plain number is px.
pub fn em_in_px(v: &Val) -> Option<Rat> {
    let Val::Q(q) = v else { return None };
    if q.u.is_none() {
        return Some(q.v.clone());
    }
    let px = UnitExpr::one(table().by_sym("px")?);
    convert(&q.v, &q.u, &px).ok()
}

/// Convert `v` in unit `from` to unit `to`; units must have the same dimensions.
pub fn convert(v: &Rat, from: &UnitExpr, to: &UnitExpr) -> R<Rat> {
    if from == to {
        return Ok(v.clone());
    }
    if from.dims() != to.dims() {
        return Err(EvalErr);
    }
    if let (Some(a), Some(b)) = (from.temperature(), to.temperature()) {
        let t = table();
        let ua = &t.units[a];
        let ub = &t.units[b];
        let kelvin = (v + &ua.offset) * &ua.factor;
        return Ok(kelvin / &ub.factor - &ub.offset);
    }
    let f = from.factor(&cur_factor) / to.factor(&cur_factor);
    Ok(v * f)
}

/// Simplify units after a multiplication or division: cancel units of the same
/// dimension, show 1/time as Hz and 1/Hz as seconds.
fn normalize(mut q: Q) -> Q {
    let t = table();
    // merge terms whose units share a single-dimension vector (GB and MB)
    loop {
        let mut changed = false;
        let terms = q.u.0.clone();
        'outer: for i in 0..terms.len() {
            for j in (i + 1)..terms.len() {
                let (a, pa) = terms[i];
                let (b, pb) = terms[j];
                let two_currencies = t.units[a].code.is_some() && t.units[b].code.is_some();
                if t.units[a].dims == t.units[b].dims
                    && t.units[a].offset.is_zero()
                    && !two_currencies
                {
                    // convert b^pb into a^pb
                    let f = num::powi(&(cur_factor(b) / cur_factor(a)), pb as i64).unwrap();
                    q.v *= f;
                    let mut v = terms.clone();
                    v.remove(j);
                    v[i] = (a, pa + pb);
                    v.retain(|(_, p)| *p != 0);
                    q.u = UnitExpr(v);
                    changed = true;
                    break 'outer;
                }
            }
        }
        if !changed {
            break;
        }
    }
    // compound units that no longer read naturally collapse to one unit:
    // dimensionless -> plain number; one base dimension -> a term with those
    // dimensions, or the base unit of that dimension (GiB/Mbps -> s, L/cm² -> m)
    if q.u.0.len() >= 2 {
        let dims = q.u.dims();
        if is_dimensionless(&dims) && !is_exchange_rate(&q.u) {
            q.v = &q.v * q.u.factor(&cur_factor);
            q.u = UnitExpr::none();
        } else if dims.iter().filter(|x| **x != 0).count() == 1
            && dims.contains(&1)
            && q.u.0.iter().any(|(u, _)| {
                t.units[*u].dims.iter().filter(|x| **x != 0).count() > 1
                    || t.units[*u].dims.iter().any(|x| *x > 1)
            })
        {
            let k = dims.iter().position(|x| *x == 1).unwrap();
            let base = BASE_SYMS[k];
            if let Some(bu) = t.by_sym(base) {
                q.v = &q.v * q.u.factor(&cur_factor) / &t.units[bu].factor;
                q.u = UnitExpr::one(bu);
            }
        }
    }
    // 1/time -> Hz, 1/Hz -> s, keeping an SI prefix (1/GHz = 1 ns, 1/ms = 1 kHz)
    if let [(u, -1)] = q.u.0.as_slice() {
        let def = &t.units[*u];
        let mut tdim = [0i8; crate::units::NDIM];
        tdim[2] = 1;
        let mut fdim = [0i8; crate::units::NDIM];
        fdim[2] = -1;
        let pairs = INVERSE_PREFIXED.iter();
        let target = if def.dims == tdim {
            pairs
                .clone()
                .find(|(a, _)| *a == def.sym)
                .map(|(_, b)| *b)
                .or(Some("Hz"))
        } else if def.dims == fdim {
            pairs
                .clone()
                .find(|(_, b)| *b == def.sym)
                .map(|(a, _)| *a)
                .or(Some("s"))
        } else {
            None
        };
        if let Some(tu) = target.and_then(|s| t.by_sym(s)) {
            q.v = &q.v / &def.factor / &t.units[tu].factor;
            q.u = UnitExpr::one(tu);
        }
    }
    move_time_prefix_to_data(&mut q);
    q
}

/// Times with an SI prefix and the frequency that is their inverse.
const INVERSE_PREFIXED: [(&str, &str); 4] =
    [("s", "Hz"), ("ms", "kHz"), ("µs", "MHz"), ("ns", "GHz")];

/// Data over ms, µs or ns, or data times a frequency, is shown per second with
/// the time's prefix moved onto the data unit: 64 B / 1 ns = 64 GB/s.
fn move_time_prefix_to_data(q: &mut Q) {
    let t = table();
    let [(a, pa), (b, pb)] = q.u.0.as_slice() else {
        return;
    };
    let is_data = |u: usize| t.units[u].dims == [0, 0, 0, 1, 0, 0, 0];
    let (data, other, p) = if is_data(*a) && *pa == 1 {
        (*a, *b, *pb)
    } else if is_data(*b) && *pb == 1 {
        (*b, *a, *pa)
    } else {
        return;
    };
    let osym = t.units[other].sym.as_str();
    let shift: i32 = match (osym, p) {
        ("ms", -1) | ("kHz", 1) => 3,
        ("µs", -1) | ("MHz", 1) => 6,
        ("ns", -1) | ("GHz", 1) => 9,
        ("THz", 1) => 12,
        ("Hz", 1) => 0,
        _ => return,
    };
    let Some(sec) = t.by_sym("s") else { return };
    let dsym = t.units[data].sym.clone();
    let (prefix, letter) = dsym.split_at(dsym.len() - 1);
    if letter != "b" && letter != "B" {
        return;
    }
    const DEC: [&str; 7] = ["", "k", "M", "G", "T", "P", "E"];
    const BIN: [&str; 7] = ["", "Ki", "Mi", "Gi", "Ti", "Pi", "Ei"];
    let mut v = q.v.clone();
    let unit = if let Some(i) = DEC
        .iter()
        .position(|x| *x == prefix || (prefix == "K" && *x == "k"))
    {
        // decimal: move the prefix up by the shift, as far as the ladder goes
        let mut i = i + (shift / 3) as usize;
        while i >= DEC.len() {
            v *= num::int(1000);
            i -= 1;
        }
        t.by_sym(&format!("{}{letter}", DEC[i]))
    } else if let Some(mut i) = BIN.iter().position(|x| *x == prefix) {
        // binary: per second in the same unit, then up while the number reaches 1024
        v *= num_traits::pow(num::int(10), shift as usize);
        let k = num::int(1024);
        while i + 1 < BIN.len() && v.abs() >= k {
            v /= k.clone();
            i += 1;
        }
        t.by_sym(&format!("{}{letter}", BIN[i]))
    } else {
        None
    };
    if let Some(du) = unit {
        q.v = v;
        q.u = UnitExpr(vec![(du, 1), (sec, -1)]);
    }
}

/// One currency per another (EUR/USD): kept as a rate, not cancelled.
fn is_exchange_rate(u: &UnitExpr) -> bool {
    let t = table();
    matches!(u.0.as_slice(), [(a, 1), (b, -1)] | [(b, -1), (a, 1)]
        if t.units[*a].code.is_some() && t.units[*b].code.is_some())
}

/// `EUR/USD` for an exchange rate, else None.
fn exchange_rate_codes(u: &UnitExpr) -> Option<String> {
    if !is_exchange_rate(u) {
        return None;
    }
    let t = table();
    let code = |p| {
        u.0.iter()
            .find(|(_, x)| *x == p)
            .and_then(|(i, _)| t.units[*i].code.clone())
    };
    Some(format!("{}/{}", code(1)?, code(-1)?))
}

/// Base unit symbol per dimension slot, for collapsing compound units.
const BASE_SYMS: [&str; crate::units::NDIM] = ["m", "g", "s", "b", "K", "rad", "USD"];

/// Compound units divide by time (rates), or by a currency's own amount; any other
/// denominator (GB/kg) has no meaning here.
fn check_compound(q: &Q) -> R<()> {
    let t = table();
    let has_cur_num =
        q.u.0
            .iter()
            .any(|(u, p)| *p > 0 && t.units[*u].code.is_some());
    for (u, p) in &q.u.0 {
        let d = t.units[*u].dims;
        if *p < 0 && d != [0, 0, 1, 0, 0, 0, 0] && !has_cur_num && !(q.u.0.len() == 1) {
            return Err(EvalErr);
        }
    }
    Ok(())
}

fn hint(a: &Q, b: &Q) -> (Option<u32>, u8) {
    (b.base.or(a.base), a.sci.max(b.sci))
}

fn add_q(a: &Q, b: &Q, sign: i32) -> R<Q> {
    let (base, sci) = hint(a, b);
    let (av, u) = if a.u.is_none() {
        (a.v.clone(), b.u.clone())
    } else if b.u.is_none() {
        (a.v.clone(), a.u.clone())
    } else {
        (convert(&a.v, &a.u, &b.u)?, b.u.clone())
    };
    let v = if sign > 0 { av + &b.v } else { av - &b.v };
    Ok(Q { v, u, base, sci })
}

fn as_int(r: &Rat) -> R<BigInt> {
    num::to_bigint(r).ok_or(EvalErr)
}

fn pct_frac(p: &Rat) -> Rat {
    p / num::int(100)
}

pub fn binop(op: &str, a: Val, b: Val) -> R<Val> {
    use Val::*;
    match (op, a, b) {
        ("+", Q(a), Q(b)) => Ok(Q(add_q(&a, &b, 1)?)),
        ("-", Q(a), Q(b)) => Ok(Q(add_q(&a, &b, -1)?)),
        ("+", Q(a), Pct(p)) => Ok(Q(self::Q {
            v: &a.v * (Rat::one() + pct_frac(&p)),
            ..a
        })),
        ("-", Q(a), Pct(p)) => Ok(Q(self::Q {
            v: &a.v * (Rat::one() - pct_frac(&p)),
            ..a
        })),
        ("+", Pct(a), Pct(b)) => Ok(Pct(&a * (Rat::one() + pct_frac(&b)))),
        ("-", Pct(a), Pct(b)) => Ok(Pct(&a * (Rat::one() - pct_frac(&b)))),
        ("*", Q(a), Pct(p)) | ("*", Pct(p), Q(a)) => Ok(Q(self::Q {
            v: &a.v * pct_frac(&p),
            ..a
        })),
        ("/", Q(a), Pct(p)) => {
            if p.is_zero() {
                return Err(EvalErr);
            }
            Ok(Q(self::Q {
                v: &a.v / pct_frac(&p),
                ..a
            }))
        }
        ("*", Pct(a), Pct(b)) => Ok(Pct(&a * pct_frac(&b))),
        ("/", Pct(a), Q(b)) if b.u.is_none() => {
            if b.v.is_zero() {
                return Err(EvalErr);
            }
            Ok(Pct(&a / &b.v))
        }
        ("*", Q(a), Q(b)) => {
            let (base, sci) = hint(&a, &b);
            let u = a.u.mul(&b.u, 1);
            Ok(Q(normalize(self::Q {
                v: &a.v * &b.v,
                u,
                base,
                sci,
            })))
        }
        ("/", Q(a), Q(b)) => {
            if b.v.is_zero() {
                return Err(EvalErr);
            }
            let (base, sci) = hint(&a, &b);
            // money / money (like GB / MB) cancels to a plain ratio in normalize()
            let u = a.u.mul(&b.u, -1);
            let q = normalize(self::Q {
                v: &a.v / &b.v,
                u,
                base,
                sci,
            });
            check_compound(&q)?;
            Ok(Q(q))
        }
        // floor division and Python-style modulo (spec: "Additions")
        (op @ ("div" | "pymod"), Q(a), Q(b)) => {
            let (base, sci) = hint(&a, &b);
            let (bv, keep) = if b.u.is_none() {
                (b.v.clone(), a.u.clone())
            } else if a.u.dims() == b.u.dims() {
                (convert(&b.v, &b.u, &a.u)?, a.u.clone())
            } else {
                return Err(EvalErr);
            };
            if bv.is_zero() {
                return Err(EvalErr);
            }
            let fl = (&a.v / &bv).floor();
            let (v, u) = if op == "div" {
                let u = if b.u.is_none() {
                    keep
                } else {
                    UnitExpr::none()
                };
                (fl, u)
            } else {
                (&a.v - fl * &bv, keep)
            };
            Ok(Q(self::Q { v, u, base, sci }))
        }
        ("mod", Q(a), Q(b)) => {
            if !b.u.is_none() || b.v.is_zero() {
                return Err(EvalErr);
            }
            let (base, sci) = hint(&a, &b);
            // truncated remainder: sign follows the dividend
            let qt = (&a.v / &b.v).trunc();
            Ok(Q(self::Q {
                v: &a.v - qt * &b.v,
                u: a.u.clone(),
                base,
                sci,
            }))
        }
        ("^", Q(a), Q(b)) => {
            if !b.u.is_none() {
                return Err(EvalErr);
            }
            let (base, sci) = hint(&a, &b);
            if b.v.is_integer() {
                let n = b.v.to_integer().to_i64().ok_or(EvalErr)?;
                let v = num::powi(&a.v, n).ok_or(EvalErr)?;
                let u = a.u.pow(n as i32);
                return Ok(Q(self::Q { v, u, base, sci }));
            }
            if !a.u.is_none() {
                return Err(EvalErr);
            }
            let x = num::to_f64(&a.v).powf(num::to_f64(&b.v));
            Ok(Q(self::Q {
                v: num::from_f64(x).ok_or(EvalErr)?,
                u: UnitExpr::none(),
                base,
                sci,
            }))
        }
        (op @ ("&" | "|" | "xor" | "<<" | ">>"), Q(a), Q(b)) => {
            if !a.u.is_none() || !b.u.is_none() {
                return Err(EvalErr);
            }
            let (base, sci) = hint(&a, &b);
            let x = as_int(&a.v)?;
            let y = as_int(&b.v)?;
            let r = match op {
                "&" => x & y,
                "|" => x | y,
                "xor" => x ^ y,
                "<<" => x << y.to_usize().ok_or(EvalErr)?,
                _ => x >> y.to_usize().ok_or(EvalErr)?,
            };
            Ok(Q(self::Q {
                v: Rat::from_integer(r),
                u: UnitExpr::none(),
                base,
                sci,
            }))
        }
        // dates
        (op @ ("+" | "-"), Date(d), Q(q)) => {
            let secs = duration_secs(&q)?;
            let days = (secs / num::int(86400))
                .round()
                .to_integer()
                .to_i64()
                .ok_or(EvalErr)?;
            Ok(Date(if op == "+" { d + days } else { d - days }))
        }
        ("+", Q(q), Date(d)) => binop("+", Date(d), Q(q)),
        (op @ ("+" | "-"), DateTime(t, z, sec), Q(q)) => {
            let secs = duration_secs(&q)?
                .round()
                .to_integer()
                .to_i64()
                .ok_or(EvalErr)?;
            Ok(DateTime(
                if op == "+" { t + secs } else { t - secs },
                z,
                sec,
            ))
        }
        // wall-clock difference in hours (spec: Dates and time)
        ("-", DateTime(t1, o1, _), DateTime(t2, o2, _)) => {
            let secs = (t1 + o1 * 60) - (t2 + o2 * 60);
            Ok(Q(q_of(
                Rat::new(secs.into(), 3600.into()),
                UnitExpr::one(table().by_sym("h").unwrap()),
            )))
        }
        ("-", Date(a), Date(b)) => Ok(Q(q_of(
            num::int(a - b),
            UnitExpr::one(table().by_sym("day").unwrap()),
        ))),
        _ => Err(EvalErr),
    }
}

fn duration_secs(q: &Q) -> R<Rat> {
    let s = UnitExpr::one(table().by_sym("s").unwrap());
    convert(&q.v, &q.u, &s)
}

fn f64_fn(x: &Rat, f: fn(f64) -> f64) -> R<Rat> {
    let y = f(num::to_f64(x));
    num::from_f64(y).ok_or(EvalErr)
}

fn deg_arg(q: &Q) -> R<f64> {
    let t = table();
    let deg = UnitExpr::one(t.by_sym("°").unwrap());
    if q.u.is_none() {
        return Ok(num::to_f64(&q.v));
    }
    Ok(num::to_f64(&convert(&q.v, &q.u, &deg)?))
}

fn call(name: &str, args: Vec<Val>) -> R<Val> {
    let qs: Vec<Q> = args
        .into_iter()
        .map(|a| match a {
            Val::Q(q) => Ok(q),
            Val::Pct(p) => Ok(q_of(p / num::int(100), UnitExpr::none())),
            _ => Err(EvalErr),
        })
        .collect::<R<_>>()?;
    let x = qs.first().ok_or(EvalErr)?.clone();
    let plain_only = |q: &Q| if q.u.is_none() { Ok(()) } else { Err(EvalErr) };
    let deg = || UnitExpr::one(table().by_sym("°").unwrap());
    let r: Q = match name {
        "sqrt" => {
            plain_only(&x)?;
            if x.v.is_negative() {
                return Err(EvalErr);
            }
            q_of(
                exact_root(&x.v, 2).map_or_else(|| f64_fn(&x.v, f64::sqrt), Ok)?,
                UnitExpr::none(),
            )
        }
        "cbrt" => {
            plain_only(&x)?;
            q_of(
                exact_root(&x.v, 3).map_or_else(|| f64_fn(&x.v, f64::cbrt), Ok)?,
                UnitExpr::none(),
            )
        }
        "root" => {
            let (n, v) = if qs.len() == 2 {
                (qs[0].v.clone(), qs[1].v.clone())
            } else {
                return Err(EvalErr);
            };
            let ni = n.to_integer().to_u32().ok_or(EvalErr)?;
            let r = match exact_root(&v, ni) {
                Some(r) => r,
                None => {
                    num::from_f64(num::to_f64(&v).powf(1.0 / num::to_f64(&n))).ok_or(EvalErr)?
                }
            };
            q_of(r, UnitExpr::none())
        }
        "ln" => {
            if !x.v.is_positive() {
                return Err(EvalErr);
            }
            q_of(f64_fn(&x.v, f64::ln)?, UnitExpr::none())
        }
        "log" => {
            let (b, v) = if qs.len() == 2 {
                (num::to_f64(&qs[0].v), qs[1].v.clone())
            } else {
                (10.0, x.v.clone())
            };
            if !v.is_positive() {
                return Err(EvalErr);
            }
            if b == 10.0 {
                if let Some(e) = exact_log10(&v) {
                    return Ok(plain(num::int(e)));
                }
            }
            q_of(
                num::from_f64(num::to_f64(&v).ln() / b.ln()).ok_or(EvalErr)?,
                UnitExpr::none(),
            )
        }
        "round" => Q {
            v: round_half_up(&x.v),
            ..x
        },
        "ceil" => Q {
            v: Rat::from_integer(x.v.ceil().to_integer()),
            ..x
        },
        "floor" => Q {
            v: Rat::from_integer(x.v.floor().to_integer()),
            ..x
        },
        "abs" => Q { v: x.v.abs(), ..x },
        "fact" | "factorial" => {
            plain_only(&x)?;
            let n = as_int(&x.v)?;
            if n.is_negative() || n > BigInt::from(5000) {
                return Err(EvalErr);
            }
            let n = n.to_u64().unwrap();
            let mut acc = BigInt::one();
            for i in 2..=n {
                acc *= i;
            }
            q_of(Rat::from_integer(acc), UnitExpr::none())
        }
        "sin" | "cos" | "tan" => {
            let d = deg_arg(&x)?;
            let v = trig_deg(name, d).ok_or(EvalErr)?;
            q_of(v, UnitExpr::none())
        }
        "arcsin" | "arccos" | "arctan" | "asin" | "acos" | "atan" => {
            plain_only(&x)?;
            let f = num::to_f64(&x.v);
            let r = match name {
                "arcsin" | "asin" => f.asin(),
                "arccos" | "acos" => f.acos(),
                _ => f.atan(),
            };
            if r.is_nan() {
                return Err(EvalErr);
            }
            q_of(num::from_f64(r.to_degrees()).ok_or(EvalErr)?, deg())
        }
        "sinh" | "cosh" | "tanh" => {
            plain_only(&x)?;
            let f = num::to_f64(&x.v);
            let r = match name {
                "sinh" => f.sinh(),
                "cosh" => f.cosh(),
                _ => f.tanh(),
            };
            q_of(num::from_f64(r).ok_or(EvalErr)?, UnitExpr::none())
        }
        "fromunix" => {
            plain_only(&x)?;
            let s = x.v.round().to_integer().to_i64().ok_or(EvalErr)?;
            return Ok(Val::DateTime(s, 0, false));
        }
        _ => return Err(EvalErr),
    };
    Ok(Val::Q(r))
}

fn trig_deg(name: &str, d: f64) -> Option<Rat> {
    // exact values at multiples of 30 and 45 degrees avoid binary noise
    let m = d.rem_euclid(360.0);
    let exact = |v: f64| num::from_f64(v);
    if (m - m.round()).abs() < 1e-12 {
        let k = m.round() as i64;
        let s = match k {
            0 | 180 => Some(0.0),
            90 => Some(1.0),
            270 => Some(-1.0),
            30 | 150 => Some(0.5),
            210 | 330 => Some(-0.5),
            _ => None,
        };
        let c = match k {
            90 | 270 => Some(0.0),
            0 => Some(1.0),
            180 => Some(-1.0),
            60 | 300 => Some(0.5),
            120 | 240 => Some(-0.5),
            _ => None,
        };
        match name {
            "sin" if s.is_some() => return exact(s.unwrap()),
            "cos" if c.is_some() => return exact(c.unwrap()),
            "tan" => {
                if c == Some(0.0) {
                    return None;
                }
                if let (Some(s), Some(c)) = (s, c) {
                    return exact(s / c);
                }
                if k == 45 || k == 225 {
                    return exact(1.0);
                }
                if k == 135 || k == 315 {
                    return exact(-1.0);
                }
            }
            _ => {}
        }
    }
    let r = d.to_radians();
    let v = match name {
        "sin" => r.sin(),
        "cos" => r.cos(),
        _ => r.tan(),
    };
    num::from_f64(v)
}

fn round_half_up(v: &Rat) -> Rat {
    Rat::from_integer(num::round_scaled(v, 0))
}

fn exact_root(v: &Rat, n: u32) -> Option<Rat> {
    if n == 0 {
        return None;
    }
    let neg = v.is_negative();
    if neg && n % 2 == 0 {
        return None;
    }
    let a = v.abs();
    let rn = a.numer().nth_root(n);
    let rd = a.denom().nth_root(n);
    if num_traits::pow(rn.clone(), n as usize) == *a.numer()
        && num_traits::pow(rd.clone(), n as usize) == *a.denom()
    {
        let r = Rat::new(rn, rd);
        return Some(if neg { -r } else { r });
    }
    None
}

fn exact_log10(v: &Rat) -> Option<i64> {
    if v.is_zero() {
        return None;
    }
    let e = num::exponent10(v);
    if num::scale10(&Rat::one(), e) == *v {
        Some(e as i64)
    } else {
        None
    }
}

pub fn eval(e: &Expr, env: &Env) -> R<Val> {
    match e {
        Expr::Num { val, base, sci } => Ok(Val::Q(Q {
            v: val.clone(),
            u: UnitExpr::none(),
            base: *base,
            sci: *sci,
        })),
        Expr::WithUnit(inner, u) => match eval(inner, env)? {
            Val::Q(q) if q.u.is_none() => Ok(Val::Q(Q {
                u: u.clone(),
                base: None,
                ..q
            })),
            Val::Q(q) => Ok(Val::Q(Q {
                v: convert(&q.v, &q.u, u)?,
                u: u.clone(),
                ..q
            })),
            _ => Err(EvalErr),
        },
        Expr::Percent(inner) => match eval(inner, env)? {
            Val::Q(q) if q.u.is_none() => Ok(Val::Pct(q.v)),
            _ => Err(EvalErr),
        },
        Expr::Neg(inner) => match eval(inner, env)? {
            Val::Q(q) => Ok(Val::Q(Q { v: -q.v, ..q })),
            Val::Pct(p) => Ok(Val::Pct(-p)),
            _ => Err(EvalErr),
        },
        Expr::Bin(op, a, b) => {
            let a = eval(a, env)?;
            let b = eval(b, env)?;
            binop(op, a, b)
        }
        Expr::Call(name, args) => {
            let vs = args.iter().map(|a| eval(a, env)).collect::<R<Vec<_>>>()?;
            call(name, vs)
        }
        Expr::Fact(inner) => call("fact", vec![eval(inner, env)?]),
        Expr::Convert(inner, target) => {
            let v = eval(inner, env)?;
            convert_to(v, target, env)
        }
        Expr::PctApply(op, p, x) => {
            let p = match eval(p, env)? {
                Val::Pct(p) => p,
                _ => return Err(EvalErr),
            };
            let x = eval(x, env)?;
            let f = pct_frac(&p);
            match (op, x) {
                (PctOp::Of, Val::Q(q)) => Ok(Val::Q(Q { v: &q.v * f, ..q })),
                (PctOp::On, Val::Q(q)) => Ok(Val::Q(Q {
                    v: &q.v * (Rat::one() + f),
                    ..q
                })),
                (PctOp::Off, Val::Q(q)) => Ok(Val::Q(Q {
                    v: &q.v * (Rat::one() - f),
                    ..q
                })),
                (PctOp::Of, Val::Pct(q)) => Ok(Val::Pct(q * f)),
                _ => Err(EvalErr),
            }
        }
        Expr::AsPct(op, a, b) => {
            let (Val::Q(a), Val::Q(b)) = (eval(a, env)?, eval(b, env)?) else {
                return Err(EvalErr);
            };
            let av = if a.u.is_none() || b.u.is_none() {
                a.v.clone()
            } else {
                convert(&a.v, &a.u, &b.u)?
            };
            if b.v.is_zero() {
                return Err(EvalErr);
            }
            let ratio = &av / &b.v;
            let r = match op {
                PctOp::Of => ratio,
                PctOp::On => ratio - Rat::one(),
                PctOp::Off => Rat::one() - ratio,
            };
            Ok(Val::Pct(r * num::int(100)))
        }
        Expr::PctWhat(op, p, x) => {
            let p = match eval(p, env)? {
                Val::Pct(p) => p,
                _ => return Err(EvalErr),
            };
            let Val::Q(q) = eval(x, env)? else {
                return Err(EvalErr);
            };
            let f = pct_frac(&p);
            let d = match op {
                PctOp::Of => f,
                PctOp::On => Rat::one() + f,
                PctOp::Off => Rat::one() - f,
            };
            if d.is_zero() {
                return Err(EvalErr);
            }
            Ok(Val::Q(Q { v: &q.v / d, ..q }))
        }
        Expr::Var(name) => env.vars.get(name).cloned().ok_or(EvalErr),
        Expr::Assign(_, inner) => eval(inner, env),
        Expr::Const(c) => Ok(plain(match *c {
            "pi" => crate::units::pi_rat(),
            _ => num::parse("2.71828182845904523536028747135266250"),
        })),
        Expr::Keyword(k) => {
            let local = env.now + env.local_offset * 60;
            let today = local.div_euclid(86400);
            match *k {
                "today" => Ok(Val::Date(today)),
                "tomorrow" => Ok(Val::Date(today + 1)),
                "yesterday" => Ok(Val::Date(today - 1)),
                "now" | "time" => Ok(Val::DateTime(env.now, env.local_offset, true)),
                "prev" => env.prev.cloned().ok_or(EvalErr),
                "sum" | "total" => sum_block(env.block),
                "average" | "avg" => {
                    let s = sum_block(env.block)?;
                    let n = env
                        .block
                        .iter()
                        .filter(|v| !matches!(v, Val::Pct(_)))
                        .count();
                    binop("/", s, plain(num::int(n as i64)))
                }
                _ => Err(EvalErr),
            }
        }
        Expr::ZoneTime(z) => Ok(Val::DateTime(
            env.now,
            zone(z).ok_or(EvalErr)?.offset_at(env.now),
            true,
        )),
        Expr::Clock(m, z) => {
            let off = match z {
                Some(z) => zone(z).ok_or(EvalErr)?.offset_at(env.now),
                None => env.local_offset,
            };
            Ok(Val::Clock((m - off).rem_euclid(1440), off, z.is_some()))
        }
    }
}

fn sum_block(block: &[Val]) -> R<Val> {
    let mut it = block.iter();
    let mut acc = it.next().cloned().ok_or(EvalErr)?;
    for v in it {
        acc = binop("+", acc, v.clone())?;
    }
    Ok(acc)
}

fn convert_to(v: Val, target: &Target, env: &Env) -> R<Val> {
    match (v, target) {
        (Val::Q(q), Target::Unit(u)) => {
            if q.u.is_none() {
                // a plain number takes the unit
                return Ok(Val::Q(Q {
                    u: u.clone(),
                    base: None,
                    sci: 0,
                    ..q
                }));
            }
            Ok(Val::Q(Q {
                v: convert(&q.v, &q.u, u)?,
                u: u.clone(),
                base: None,
                sci: 0,
            }))
        }
        (Val::Q(q), Target::Base(b)) => {
            if !q.v.is_integer() {
                return Err(EvalErr);
            }
            Ok(Val::Q(Q {
                base: Some(*b),
                sci: 0,
                ..q
            }))
        }
        (Val::Q(q), Target::Sci) => Ok(Val::Q(Q {
            sci: 3,
            base: None,
            ..q
        })),
        (Val::Q(q), Target::Decimal) => Ok(Val::Q(Q {
            sci: 0,
            base: None,
            ..q
        })),
        (Val::Q(q), Target::Percent) if q.u.is_none() => Ok(Val::Pct(q.v * num::int(100))),
        (Val::Pct(p), Target::Percent) => Ok(Val::Pct(p)),
        (Val::DateTime(t, _, sec), Target::Zone(z)) => {
            Ok(Val::DateTime(t, zone(z).ok_or(EvalErr)?.offset_at(t), sec))
        }
        (Val::Clock(m, _, true), Target::Zone(z)) => {
            let _ = env;
            Ok(Val::Clock(
                m,
                zone(z).ok_or(EvalErr)?.offset_at(env.now),
                true,
            ))
        }
        _ => Err(EvalErr),
    }
}

// ---------- formatting ----------

pub struct Fmt {
    pub precision: u32,
    pub dec: char,
    /// Thousands separator for display, if grouping is on.
    pub group: Option<char>,
    /// Scientific or engineering display instead of plain decimals.
    pub number_format: crate::NumberFormat,
}

pub fn format(v: &Val, f: &Fmt) -> String {
    match v {
        Val::Q(q) => format_q(q, f),
        Val::Pct(p) => match pow10_step(f) {
            Some(step) => format!("{} %", num::times_pow10(p, f.precision, f.dec, step)),
            None => format!("{} %", grouped(num::fixed(p, f.precision, f.dec), f)),
        },
        Val::Date(d) => format_date(*d),
        Val::DateTime(t, off, sec) => {
            let local = t + off * 60;
            let d = local.div_euclid(86400);
            let s = local.rem_euclid(86400);
            if *sec {
                format!(
                    "{} {:02}:{:02}:{:02}",
                    format_date(d),
                    s / 3600,
                    (s / 60) % 60,
                    s % 60
                )
            } else {
                format!("{} {:02}:{:02}", format_date(d), s / 3600, (s / 60) % 60)
            }
        }
        Val::Clock(m, off, _) => {
            let l = (m + off).rem_euclid(1440);
            format!("{:02}:{:02}", l / 60, l % 60)
        }
    }
}

fn pow10_step(f: &Fmt) -> Option<i32> {
    match f.number_format {
        crate::NumberFormat::Auto => None,
        crate::NumberFormat::Scientific => Some(1),
        crate::NumberFormat::Engineering => Some(3),
    }
}

fn format_number(q: &Q, f: &Fmt) -> String {
    if let Some(b) = q.base {
        if q.v.is_integer() && b != 10 {
            return num::radix(&q.v.to_integer(), b);
        }
    }
    // `in sci` (3) keeps e-notation whatever the number format
    if q.sci == 3 {
        return num::sci(&q.v, f.precision, f.dec, 'e');
    }
    if let Some(step) = pow10_step(f) {
        return num::times_pow10(&q.v, f.precision, f.dec, step);
    }
    if q.sci == 1 {
        return num::sci(&q.v, f.precision, f.dec, 'e');
    }
    if q.sci == 2
        && q.u.is_none()
        && !q.v.is_zero()
        && num::round_scaled(&q.v, f.precision).is_zero()
    {
        return num::sci(&q.v, f.precision, f.dec, 'E');
    }
    grouped(num::fixed(&q.v, f.precision, f.dec), f)
}

/// Insert the thousands separator into the integer part of a fixed-point string.
fn grouped(s: String, f: &Fmt) -> String {
    let Some(g) = f.group else { return s };
    let (sign, rest) = match s.strip_prefix('-') {
        Some(r) => ("-", r),
        None => ("", s.as_str()),
    };
    let (int, frac) = match rest.find(f.dec) {
        Some(i) => (&rest[..i], &rest[i..]),
        None => (rest, ""),
    };
    let mut out = String::new();
    for (k, c) in int.chars().enumerate() {
        if k > 0 && (int.len() - k) % 3 == 0 {
            out.push(g);
        }
        out.push(c);
    }
    format!("{sign}{out}{frac}")
}

fn format_q(q: &Q, f: &Fmt) -> String {
    let n = format_number(q, f);
    if q.u.is_none() {
        return n;
    }
    if let Some(c) = q.u.currency() {
        let def = &table().units[c];
        let (before, after) = def.sym.split_once('|').unwrap();
        if let Some(rest) = n.strip_prefix('-') {
            return format!("-{before}{rest}{after}");
        }
        return format!("{before}{n}{after}");
    }
    // exchange rates show ISO codes: 1 EUR/USD
    if let Some(codes) = exchange_rate_codes(&q.u) {
        return format!("{n} {codes}");
    }
    // currency rates like $/h: symbol before the number
    if let Some((cu, 1)) = q.u.0.first().copied() {
        let def = &table().units[cu];
        if def.dims[CUR] == 1 && def.code.as_deref() == Some("USD") {
            let rest: UnitExpr = UnitExpr(q.u.0[1..].to_vec());
            return format!("${n}{}", rest.display().trim_start_matches('1'));
        }
        if def.dims[CUR] == 1 && def.code.as_deref() == Some("EUR") && q.u.0.len() > 1 {
            let rest: UnitExpr = UnitExpr(q.u.0[1..].to_vec());
            return format!("€ {n}{}", rest.display().trim_start_matches('1'));
        }
    }
    format!("{n} {}", q.u.display())
}

/// Civil date from days since 1970-01-01 (proleptic Gregorian).
pub fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

fn format_date(days: i64) -> String {
    let (y, m, d) = civil(days);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Kinds of raw value, mirrored by the public `ValueKind`.
pub enum RawKind {
    Number,
    Percent,
    Date,
    DateTime,
    Time,
}

/// The raw parts of a value: kind, exact number, unit symbol, instant.
pub fn raw(v: &Val, now: i64) -> (RawKind, Option<String>, Option<String>, Option<i64>) {
    let exact = |r: &Rat| num::fixed(r, 20, '.');
    match v {
        Val::Q(q) => {
            let unit = if q.u.is_none() {
                None
            } else {
                Some(exchange_rate_codes(&q.u).unwrap_or_else(|| q.u.display()))
            };
            (RawKind::Number, Some(exact(&q.v)), unit, None)
        }
        Val::Pct(p) => (RawKind::Percent, Some(exact(p)), None, None),
        Val::Date(d) => (RawKind::Date, None, None, Some(d * 86400)),
        Val::DateTime(t, _, _) => (RawKind::DateTime, None, None, Some(*t)),
        Val::Clock(m, _, _) => {
            let midnight = now.div_euclid(86400) * 86400;
            (RawKind::Time, None, None, Some(midnight + m * 60))
        }
    }
}
