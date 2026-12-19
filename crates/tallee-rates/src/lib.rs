//! Live currency rates for Tallee (spec.md "Currency"). The engine never fetches;
//! the app uses this crate to fetch, merge and cache the table it passes in.
//!
//! Parsing, merging and the cache file are plain functions. The HTTP fetch is
//! behind the `fetch` feature.

use std::collections::BTreeMap;
use std::fmt;

use serde_json::Value;
pub use tallee_engine::Rates;

/// Crypto codes taken from Coinbase: the ones the engine's unit table knows.
pub const CRYPTO_CODES: [&str; 2] = ["BTC", "ETH"];

/// Fiat rates: ExchangeRate-API's open endpoint, base USD, no key.
pub const FIAT_URL: &str = "https://open.er-api.com/v6/latest/USD";
/// Crypto rates: Coinbase, base USD, no key.
pub const CRYPTO_URL: &str = "https://api.coinbase.com/v2/exchange-rates?currency=USD";

/// A table older than this (seconds) is fetched again.
pub const MAX_AGE: i64 = 3600;

/// Why a response could not be used.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RatesError(pub String);

impl fmt::Display for RatesError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for RatesError {}

fn err(msg: &str) -> RatesError {
    RatesError(msg.to_string())
}

/// A JSON number or numeric string as a plain decimal string (no exponent), or
/// `None` if it is not a positive number.
fn decimal(v: &Value) -> Option<String> {
    let s = match v {
        Value::Number(n) => n.to_string(),
        Value::String(s) => s.trim().to_string(),
        _ => return None,
    };
    let s = expand_exponent(&s)?;
    let ok = s.chars().all(|c| c.is_ascii_digit() || c == '.')
        && s.chars().filter(|c| *c == '.').count() <= 1
        && s.chars().any(|c| c.is_ascii_digit() && c != '0');
    ok.then_some(s)
}

/// `1.5e-5` -> `0.000015`, `2E3` -> `2000`; plain decimals pass through,
/// with a `.0` ending dropped.
fn expand_exponent(s: &str) -> Option<String> {
    let (mant, exp) = match s.find(['e', 'E']) {
        Some(i) => (&s[..i], s[i + 1..].parse::<i32>().ok()?),
        None => (s, 0),
    };
    let (int, frac) = mant.split_once('.').unwrap_or((mant, ""));
    let digits = format!("{int}{frac}");
    let point = int.len() as i32 + exp;
    let out = if point <= 0 {
        format!("0.{}{}", "0".repeat((-point) as usize), digits)
    } else if point as usize >= digits.len() {
        format!("{digits}{}", "0".repeat(point as usize - digits.len()))
    } else {
        format!(
            "{}.{}",
            &digits[..point as usize],
            &digits[point as usize..]
        )
    };
    let out = if out.contains('.') {
        out.trim_end_matches('0').trim_end_matches('.').to_string()
    } else {
        out
    };
    let out = out.trim_start_matches('0');
    Some(if out.is_empty() || out.starts_with('.') {
        format!("0{out}")
    } else {
        out.to_string()
    })
}

/// ExchangeRate-API's open endpoint: (time of the update, code -> units per USD).
pub fn parse_fiat(json: &str) -> Result<(i64, BTreeMap<String, String>), RatesError> {
    let v: Value = serde_json::from_str(json).map_err(|e| err(&format!("fiat: {e}")))?;
    if v["result"] != "success" {
        return Err(err("fiat: the provider reported an error"));
    }
    if v["base_code"] != "USD" {
        return Err(err("fiat: base is not USD"));
    }
    let as_of = v["time_last_update_unix"]
        .as_i64()
        .ok_or_else(|| err("fiat: no update time"))?;
    let rates = v["rates"]
        .as_object()
        .ok_or_else(|| err("fiat: no rates"))?
        .iter()
        .filter_map(|(code, r)| Some((code.clone(), decimal(r)?)))
        .collect::<BTreeMap<_, _>>();
    if rates.is_empty() {
        return Err(err("fiat: no usable rates"));
    }
    Ok((as_of, rates))
}

/// Coinbase exchange rates for USD: the crypto codes in [`CRYPTO_CODES`].
pub fn parse_crypto(json: &str) -> Result<BTreeMap<String, String>, RatesError> {
    let v: Value = serde_json::from_str(json).map_err(|e| err(&format!("crypto: {e}")))?;
    if v["data"]["currency"] != "USD" {
        return Err(err("crypto: base is not USD"));
    }
    let rates = &v["data"]["rates"];
    let out: BTreeMap<String, String> = CRYPTO_CODES
        .iter()
        .filter_map(|c| Some((c.to_string(), decimal(&rates[*c])?)))
        .collect();
    if out.is_empty() {
        return Err(err("crypto: no usable rates"));
    }
    Ok(out)
}

/// One table: fiat, with crypto on top, fetched at `as_of`.
pub fn merge(
    mut fiat: BTreeMap<String, String>,
    crypto: Option<BTreeMap<String, String>>,
    as_of: i64,
) -> Rates {
    fiat.extend(crypto.unwrap_or_default());
    Rates {
        as_of,
        per_usd: fiat,
    }
}

/// Whether to fetch again: no table, or one [`MAX_AGE`] old or more.
pub fn is_stale(rates: Option<&Rates>, now: i64) -> bool {
    rates.is_none_or(|r| now - r.as_of >= MAX_AGE)
}

/// The `rates.json` cache file: `{ "asOf": ..., "perUsd": { ... } }`.
pub fn to_cache_json(rates: &Rates) -> String {
    serde_json::to_string_pretty(rates).expect("a rates table always serializes")
}

/// Read `rates.json`; `None` if it is missing pieces or not JSON.
pub fn from_cache_json(json: &str) -> Option<Rates> {
    serde_json::from_str(json).ok()
}

/// Fetch both sources now. Fiat must succeed; crypto is added when it does.
/// `as_of` is `now`, the time of the fetch.
#[cfg(feature = "fetch")]
pub fn fetch(now: i64) -> Result<Rates, RatesError> {
    let get = |url: &str| -> Result<String, RatesError> {
        ureq::get(url)
            .call()
            .map_err(|e| err(&format!("{url}: {e}")))?
            .body_mut()
            .read_to_string()
            .map_err(|e| err(&format!("{url}: {e}")))
    };
    let (_, fiat) = parse_fiat(&get(FIAT_URL)?)?;
    let crypto = get(CRYPTO_URL).and_then(|b| parse_crypto(&b)).ok();
    Ok(merge(fiat, crypto, now))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expands_exponents() {
        assert_eq!(expand_exponent("1.5e-5").unwrap(), "0.000015");
        assert_eq!(expand_exponent("2E3").unwrap(), "2000");
        assert_eq!(expand_exponent("1.0").unwrap(), "1");
        assert_eq!(expand_exponent("161.65").unwrap(), "161.65");
        assert_eq!(expand_exponent("0.0012").unwrap(), "0.0012");
    }

    #[test]
    fn rejects_non_positive_rates() {
        assert_eq!(decimal(&serde_json::json!(0)), None);
        assert_eq!(decimal(&serde_json::json!(-1)), None);
        assert_eq!(decimal(&serde_json::json!("abc")), None);
    }
}
