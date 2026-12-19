//! Live currency rates for Tallee (spec.md "Currency"). The engine never fetches;
//! the app uses this crate to fetch, merge and cache the table it passes in.

use std::collections::BTreeMap;

pub use tallee_engine::Rates;

/// Crypto codes taken from Coinbase: the ones the engine's unit table knows.
pub const CRYPTO_CODES: [&str; 2] = ["BTC", "ETH"];

/// Why a response could not be used.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RatesError(pub String);

/// ExchangeRate-API's open endpoint: (time of the update, code -> units per USD).
pub fn parse_fiat(_json: &str) -> Result<(i64, BTreeMap<String, String>), RatesError> {
    Err(RatesError("not implemented".into()))
}

/// Coinbase exchange rates for USD: the crypto codes in [`CRYPTO_CODES`].
pub fn parse_crypto(_json: &str) -> Result<BTreeMap<String, String>, RatesError> {
    Err(RatesError("not implemented".into()))
}

/// One table: fiat, with crypto on top, fetched at `as_of`.
pub fn merge(
    fiat: BTreeMap<String, String>,
    _crypto: Option<BTreeMap<String, String>>,
    as_of: i64,
) -> Rates {
    Rates {
        as_of,
        per_usd: fiat,
    }
}

/// Whether to fetch again: no table, or one an hour old or more.
pub fn is_stale(_rates: Option<&Rates>, _now: i64) -> bool {
    false
}

/// The `rates.json` cache file.
pub fn to_cache_json(_rates: &Rates) -> String {
    String::new()
}

pub fn from_cache_json(_json: &str) -> Option<Rates> {
    None
}
