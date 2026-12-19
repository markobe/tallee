//! spec.md "Currency": parsing both sources, merging, staleness and the cache file.

use tallee_rates::{
    CRYPTO_CODES, from_cache_json, is_stale, merge, parse_crypto, parse_fiat, to_cache_json,
};

const ER_API: &str = r#"{
  "result": "success",
  "provider": "https://www.exchangerate-api.com",
  "time_last_update_unix": 1766102551,
  "base_code": "USD",
  "rates": { "USD": 1, "EUR": 0.935888, "JPY": 161.65, "BTN": 92.4, "XTS": 1.5e-5 }
}"#;

const COINBASE: &str = r#"{
  "data": {
    "currency": "USD",
    "rates": { "EUR": "0.93", "BTC": "0.0000211799", "ETH": "0.00063498", "DOGE": "4.1" }
  }
}"#;

#[test]
fn parses_exchangerate_api() {
    let (as_of, rates) = parse_fiat(ER_API).unwrap();
    assert_eq!(as_of, 1766102551);
    assert_eq!(rates["EUR"], "0.935888");
    assert_eq!(rates["USD"], "1");
    assert_eq!(rates["XTS"], "0.000015");
}

#[test]
fn rejects_a_failed_or_non_usd_response() {
    assert!(parse_fiat(r#"{"result":"error","error-type":"unsupported-code"}"#).is_err());
    assert!(parse_fiat(&ER_API.replace("\"USD\",", "\"EUR\",")).is_err());
    assert!(parse_fiat("not json").is_err());
}

#[test]
fn takes_only_known_crypto_from_coinbase() {
    let rates = parse_crypto(COINBASE).unwrap();
    assert_eq!(CRYPTO_CODES, ["BTC", "ETH"]);
    assert_eq!(rates.len(), 2);
    assert_eq!(rates["BTC"], "0.0000211799");
    assert!(parse_crypto(&COINBASE.replace("\"USD\"", "\"EUR\"")).is_err());
}

#[test]
fn merge_puts_crypto_over_fiat() {
    let (as_of, fiat) = parse_fiat(ER_API).unwrap();
    let crypto = parse_crypto(COINBASE).unwrap();
    let r = merge(fiat, Some(crypto), as_of + 60);
    assert_eq!(r.as_of, as_of + 60);
    assert_eq!(r.per_usd["EUR"], "0.935888");
    assert_eq!(r.per_usd["BTC"], "0.0000211799");
}

#[test]
fn stale_after_an_hour() {
    let (_, fiat) = parse_fiat(ER_API).unwrap();
    let r = merge(fiat, None, 1_000_000);
    assert!(is_stale(None, 1_000_000));
    assert!(!is_stale(Some(&r), 1_000_000 + 3599));
    assert!(is_stale(Some(&r), 1_000_000 + 3600));
}

#[test]
fn cache_file_round_trips() {
    let (as_of, fiat) = parse_fiat(ER_API).unwrap();
    let r = merge(fiat, parse_crypto(COINBASE).ok(), as_of);
    let json = to_cache_json(&r);
    assert!(json.contains("\"asOf\""));
    assert!(json.contains("\"perUsd\""));
    assert_eq!(from_cache_json(&json), Some(r));
    assert_eq!(from_cache_json("{broken"), None);
}

#[test]
fn rates_reach_the_engine() {
    let (as_of, fiat) = parse_fiat(ER_API).unwrap();
    let o = tallee_engine::Options {
        rates: Some(merge(fiat, None, as_of)),
        ..Default::default()
    };
    assert_eq!(
        tallee_engine::evaluate_line("$1000 in EUR", &o).display,
        "€ 935.89"
    );
}
