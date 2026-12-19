//! The engine commands from spec/spec.md, "Engine API" -> "Tauri commands".
//! The engine's own types serialize to the contract's JSON (its `serde`
//! feature), so `src/engine-bridge/types.ts` reads them as they are.

use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tallee_engine::{self as engine, LineResult, Options};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    pub api_version: u32,
    pub engine_version: String,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[allow(dead_code)] // Live and Cache arrive with the rates cache
pub enum RatesSource {
    Live,
    Cache,
    Builtin,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RatesStatus {
    pub as_of: Option<i64>,
    pub source: RatesSource,
}

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Evaluate with the clock filled in here: the front end never sends `now`,
/// the time zone or rates (the contract says the Rust side owns them).
pub fn evaluate(text: &str, mut options: Options, now: i64) -> Vec<LineResult> {
    options.now = now;
    // TODO(app): local UTC offset from the device, and the cached rates table.
    options.utc_offset_minutes = 0;
    options.rates = None;
    engine::evaluate_sheet(text, &options)
}

#[tauri::command]
pub fn evaluate_sheet(text: String, options: Options) -> Vec<LineResult> {
    evaluate(&text, options, now_unix())
}

#[tauri::command]
pub fn engine_info() -> EngineInfo {
    EngineInfo {
        api_version: engine::API_VERSION,
        engine_version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

/// Rates fetching and caching come later; until then the built-in table is used.
#[tauri::command]
pub fn rates_status() -> RatesStatus {
    RatesStatus {
        as_of: None,
        source: RatesSource::Builtin,
    }
}

#[tauri::command]
pub fn refresh_rates() -> RatesStatus {
    rates_status()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options(json: &str) -> Options {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn reads_the_front_end_options() {
        let o = options(r#"{"decimalSeparator":"comma","precision":3,"groupThousands":true}"#);
        assert_eq!(o.decimal_separator, engine::DecimalSeparator::Comma);
        assert_eq!(o.precision, 3);
        assert!(o.group_thousands);
    }

    #[test]
    fn results_serialize_to_the_contract() {
        let o = options(r#"{"decimalSeparator":"point","precision":2,"groupThousands":true}"#);
        let r = evaluate("1234 * 2\n\n# h\n2 +* x", o, 0);
        let json = serde_json::to_value(&r).unwrap();
        assert_eq!(json[0]["kind"], "value");
        assert_eq!(json[0]["display"], "2,468");
        assert_eq!(json[0]["error"], serde_json::Value::Null);
        assert_eq!(json[0]["value"]["number"], "2468");
        assert_eq!(json[0]["spans"][0]["kind"], "number");
        assert_eq!(json[1]["kind"], "empty");
        assert_eq!(json[2]["kind"], "header");
        assert_eq!(json[3]["kind"], "error");
        assert_eq!(json[3]["error"], "syntax");
    }

    #[test]
    fn info_reports_the_api_version() {
        assert_eq!(engine_info().api_version, 1);
        let s = serde_json::to_value(rates_status()).unwrap();
        assert_eq!(s["source"], "builtin");
        assert_eq!(s["asOf"], serde_json::Value::Null);
    }
}
