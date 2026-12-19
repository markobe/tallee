//! Exact rational numbers and decimal formatting.

use num_bigint::{BigInt, Sign};
use num_integer::Integer;
use num_rational::BigRational;
use num_traits::{One, Signed, ToPrimitive, Zero};

pub type Rat = BigRational;

pub fn int(n: i64) -> Rat {
    Rat::from_integer(BigInt::from(n))
}

pub fn pow10(n: u32) -> BigInt {
    num_traits::pow(BigInt::from(10), n as usize)
}

/// Parse a plain decimal like `12.5`, `-3`, `1/12`, `0.3048*3`, `1e-3`.
pub fn parse(s: &str) -> Rat {
    if let Some((a, b)) = s.split_once('*') {
        return parse(a) * parse(b);
    }
    if let Some((a, b)) = s.split_once('/') {
        return parse(a) / parse(b);
    }
    let (mant, exp) = match s.find(['e', 'E']) {
        Some(i) => (&s[..i], s[i + 1..].parse::<i32>().unwrap()),
        None => (s, 0),
    };
    let neg = mant.starts_with('-');
    let mant = mant.trim_start_matches('-');
    let (ip, fp) = mant.split_once('.').unwrap_or((mant, ""));
    let digits: BigInt = format!("{ip}{fp}").parse().unwrap_or_default();
    let mut r = Rat::new(digits, pow10(fp.len() as u32));
    r = scale10(&r, exp);
    if neg { -r } else { r }
}

/// Parse a decimal string from outside (a rates table); `None` if malformed.
pub fn try_parse(s: &str) -> Option<Rat> {
    let t = s.trim();
    let ok = !t.is_empty()
        && t.chars().all(|c| c.is_ascii_digit() || c == '.')
        && t.chars().filter(|c| *c == '.').count() <= 1
        && t.chars().any(|c| c.is_ascii_digit());
    ok.then(|| parse(t))
}

pub fn scale10(r: &Rat, exp: i32) -> Rat {
    if exp >= 0 {
        r * Rat::from_integer(pow10(exp as u32))
    } else {
        r / Rat::from_integer(pow10((-exp) as u32))
    }
}

pub fn to_f64(r: &Rat) -> f64 {
    r.to_f64().unwrap_or(f64::NAN)
}

/// Convert an f64 to a rational via its shortest round-trip decimal form,
/// rounded to 15 significant digits so binary noise does not leak into results.
pub fn from_f64(x: f64) -> Option<Rat> {
    if !x.is_finite() {
        return None;
    }
    if x == 0.0 {
        return Some(Rat::zero());
    }
    let s = format!("{:.14e}", x);
    Some(parse(&s))
}

/// Round half away from zero to `dp` decimal places; returns the scaled integer.
pub fn round_scaled(r: &Rat, dp: u32) -> BigInt {
    let scaled = r * Rat::from_integer(pow10(dp));
    let (q, rem) = scaled.numer().div_rem(scaled.denom());
    // rem has the sign of numer; compare 2*|rem| with denom
    let twice = rem.abs() * 2;
    if twice >= *scaled.denom() {
        if scaled.numer().sign() == Sign::Minus {
            q - 1
        } else {
            q + 1
        }
    } else {
        q
    }
}

/// Fixed-point string with at most `dp` decimals, trailing zeros dropped.
pub fn fixed(r: &Rat, dp: u32, dec: char) -> String {
    let n = round_scaled(r, dp);
    let neg = n.sign() == Sign::Minus;
    let digits = n.abs().to_string();
    let dpu = dp as usize;
    let (ip, fp) = if digits.len() > dpu {
        let (a, b) = digits.split_at(digits.len() - dpu);
        (a.to_string(), b.to_string())
    } else {
        ("0".to_string(), format!("{:0>width$}", digits, width = dpu))
    };
    let fp = fp.trim_end_matches('0');
    let mut s = String::new();
    if neg && !(ip == "0" && fp.is_empty()) {
        s.push('-');
    }
    s.push_str(&ip);
    if !fp.is_empty() {
        s.push(dec);
        s.push_str(fp);
    }
    s
}

/// Decimal exponent e such that 10^e <= |r| < 10^(e+1). r must be nonzero.
pub fn exponent10(r: &Rat) -> i32 {
    let a = r.abs();
    let e = (a.numer().bits() as i64 - a.denom().bits() as i64) as f64 * std::f64::consts::LOG10_2;
    let mut e = e.floor() as i32 - 1;
    loop {
        let p = scale10(&Rat::one(), e);
        if p > a {
            e -= 1;
            continue;
        }
        if scale10(&Rat::one(), e + 1) <= a {
            e += 1;
            continue;
        }
        return e;
    }
}

/// Scientific form like `1.234567e6`: mantissa keeps up to `dp` decimals beyond exact digits.
pub fn sci(r: &Rat, dp: u32, dec: char, e_char: char) -> String {
    if r.is_zero() {
        return "0".into();
    }
    let mut e = exponent10(r);
    let mut m = scale10(r, -e);
    // keep exact terminating mantissas up to 15 digits, else round to dp
    let mut digits = dp.max(1);
    for d in dp..=15 {
        let sc = m.clone() * Rat::from_integer(pow10(d));
        if sc.is_integer() {
            digits = d;
            break;
        }
    }
    let mut s = fixed(&m, digits, dec);
    if s.trim_start_matches('-').starts_with("10") && !s.contains(dec)
        || s.trim_start_matches('-').starts_with(&format!("10{dec}"))
    {
        e += 1;
        m = scale10(r, -e);
        s = fixed(&m, digits, dec);
    }
    let _ = &mut e;
    format!("{s}{e_char}{e}")
}

pub fn to_bigint(r: &Rat) -> Option<BigInt> {
    if r.is_integer() {
        Some(r.to_integer())
    } else {
        None
    }
}

/// Integer power; negative exponents give reciprocals.
pub fn powi(base: &Rat, exp: i64) -> Option<Rat> {
    if exp.unsigned_abs() > 100_000 {
        return None;
    }
    if exp < 0 {
        if base.is_zero() {
            return None;
        }
        return Some(num_traits::pow(base.recip(), exp.unsigned_abs() as usize));
    }
    Some(num_traits::pow(base.clone(), exp as usize))
}

pub fn radix(n: &BigInt, base: u32) -> String {
    let prefix = match base {
        16 => "0x",
        8 => "0o",
        2 => "0b",
        _ => "",
    };
    let neg = n.sign() == Sign::Minus;
    format!(
        "{}{}{}",
        if neg { "-" } else { "" },
        prefix,
        n.abs().to_str_radix(base)
    )
}

/// `m × 10ⁿ` with a superscript exponent. `step` is 1 for scientific form
/// (mantissa 1 to under 10) and 3 for engineering form (exponent a multiple of 3).
/// A zero exponent shows the mantissa alone.
pub fn times_pow10(r: &Rat, dp: u32, dec: char, step: i32) -> String {
    if r.is_zero() {
        return "0".into();
    }
    let mut e = exponent10(r).div_euclid(step) * step;
    let mut s = fixed(&scale10(r, -e), dp, dec);
    let int_digits = |s: &str| {
        s.trim_start_matches('-')
            .split(dec)
            .next()
            .map_or(0, |x| x.len())
    };
    if int_digits(&s) as i32 > step {
        e += step;
        s = fixed(&scale10(r, -e), dp, dec);
    }
    if e == 0 {
        return s;
    }
    format!("{s} × 10{}", superscript(e))
}

fn superscript(n: i32) -> String {
    n.to_string()
        .chars()
        .map(|c| match c {
            '-' => '⁻',
            '0' => '⁰',
            '1' => '¹',
            '2' => '²',
            '3' => '³',
            '4' => '⁴',
            '5' => '⁵',
            '6' => '⁶',
            '7' => '⁷',
            '8' => '⁸',
            _ => '⁹',
        })
        .collect()
}
