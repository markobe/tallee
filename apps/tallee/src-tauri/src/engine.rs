//! The engine commands from spec/spec.md, "Engine API" -> "Tauri commands".
//! The engine's own types serialize to the contract's JSON (its `serde`
//! feature), so `src/engine-bridge/types.ts` reads them as they are.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use tallee_engine::{self as engine, LineResult, Options, Rates};
use tauri::{AppHandle, Manager, State};

use crate::storage::Storage;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    pub api_version: u32,
    pub engine_version: String,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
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

/// The rates table the engine gets, and where it came from (spec: "Currency").
pub struct RatesState {
    inner: Mutex<(Option<Rates>, RatesSource)>,
    fetching: AtomicBool,
}

/// The cache file in the app's data folder.
pub const RATES_FILE: &str = "rates.json";

impl RatesState {
    /// Start from the cache file if there is a usable one.
    pub fn load(storage: &Storage) -> Self {
        let cached = storage
            .read(RATES_FILE)
            .ok()
            .flatten()
            .and_then(|json| tallee_rates::from_cache_json(&json));
        let source = if cached.is_some() {
            RatesSource::Cache
        } else {
            RatesSource::Builtin
        };
        Self {
            inner: Mutex::new((cached, source)),
            fetching: AtomicBool::new(false),
        }
    }

    fn rates(&self) -> Option<Rates> {
        self.inner.lock().map(|g| g.0.clone()).unwrap_or(None)
    }

    pub fn status(&self) -> RatesStatus {
        let g = self.inner.lock().expect("rates lock");
        RatesStatus {
            as_of: g.0.as_ref().map(|r| r.as_of),
            source: g.1,
        }
    }

    fn set_live(&self, rates: Rates) {
        if let Ok(mut g) = self.inner.lock() {
            *g = (Some(rates), RatesSource::Live);
        }
    }

    fn is_stale(&self, now: i64) -> bool {
        tallee_rates::is_stale(self.rates().as_ref(), now)
    }
}

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// The device's offset from UTC at `now`, in minutes (daylight saving included).
pub fn local_offset_minutes(now: i64) -> i64 {
    use chrono::{Local, Offset, TimeZone};
    match Local.timestamp_opt(now, 0) {
        chrono::LocalResult::Single(t) | chrono::LocalResult::Ambiguous(t, _) => {
            i64::from(t.offset().fix().local_minus_utc()) / 60
        }
        chrono::LocalResult::None => 0,
    }
}

/// Evaluate with the clock, time zone and rates filled in here: the front end
/// never sends them (the contract says the Rust side owns them).
pub fn evaluate(
    text: &str,
    mut options: Options,
    now: i64,
    utc_offset_minutes: i64,
    rates: Option<Rates>,
) -> Vec<LineResult> {
    options.now = now;
    options.utc_offset_minutes = utc_offset_minutes;
    options.rates = rates;
    engine::evaluate_sheet(text, &options)
}

#[tauri::command]
pub fn evaluate_sheet(
    text: String,
    options: Options,
    rates: State<'_, RatesState>,
) -> Vec<LineResult> {
    let now = now_unix();
    evaluate(
        &text,
        options,
        now,
        local_offset_minutes(now),
        rates.rates(),
    )
}

#[tauri::command]
pub fn engine_info() -> EngineInfo {
    EngineInfo {
        api_version: engine::API_VERSION,
        engine_version: env!("CARGO_PKG_VERSION").to_string(),
    }
}

/// Fetch now, keep the table and write the cache. A failed fetch keeps the
/// previous table. Runs on a blocking thread; one fetch at a time.
fn fetch_and_store(app: &AppHandle) {
    let state = app.state::<RatesState>();
    if state.fetching.swap(true, Ordering::SeqCst) {
        return;
    }
    if let Ok(rates) = tallee_rates::fetch(now_unix()) {
        let _ = app
            .state::<Storage>()
            .write(RATES_FILE, &tallee_rates::to_cache_json(&rates));
        state.set_live(rates);
    }
    state.fetching.store(false, Ordering::SeqCst);
}

/// Refresh in the background when the table is an hour old or more: at start
/// and whenever the front end asks for the status (on start and foreground).
pub fn refresh_if_stale(app: &AppHandle) {
    if app.state::<RatesState>().is_stale(now_unix()) {
        let app = app.clone();
        tauri::async_runtime::spawn_blocking(move || fetch_and_store(&app));
    }
}

#[tauri::command]
pub fn rates_status(app: AppHandle) -> RatesStatus {
    refresh_if_stale(&app);
    app.state::<RatesState>().status()
}

/// Fetch now, whatever the age, and report the result.
#[tauri::command]
pub async fn refresh_rates(app: AppHandle) -> RatesStatus {
    let handle = app.clone();
    let _ = tauri::async_runtime::spawn_blocking(move || fetch_and_store(&handle)).await;
    app.state::<RatesState>().status()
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
        let r = evaluate("1234 * 2\n\n# h\n2 +* x", o, 0, 0, None);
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
    fn local_time_uses_the_device_offset() {
        // 1970-01-01 00:00 UTC; the device is 90 minutes ahead.
        let utc = evaluate("time", Options::default(), 0, 0, None);
        let local = evaluate("time", Options::default(), 0, 90, None);
        assert!(utc[0].display.contains("00:00"), "{}", utc[0].display);
        assert!(local[0].display.contains("01:30"), "{}", local[0].display);
    }

    #[test]
    fn device_offset_is_whole_minutes_within_a_day() {
        let m = local_offset_minutes(now_unix());
        assert!((-14 * 60..=14 * 60).contains(&m), "{m}");
    }

    #[test]
    fn info_reports_the_api_version() {
        assert_eq!(engine_info().api_version, 4);
    }

    #[test]
    fn rates_come_from_the_cache_file_then_live() {
        let dir = std::env::temp_dir().join(format!("tallee-rates-{}", std::process::id()));
        let storage = Storage::new(&dir);
        let state = RatesState::load(&storage);
        let s = serde_json::to_value(state.status()).unwrap();
        assert_eq!(s["source"], "builtin");
        assert_eq!(s["asOf"], serde_json::Value::Null);
        assert!(state.is_stale(0));

        let mut per_usd = std::collections::BTreeMap::new();
        per_usd.insert("EUR".to_string(), "0.5".to_string());
        let rates = Rates {
            as_of: 1000,
            per_usd,
        };
        storage
            .write(RATES_FILE, &tallee_rates::to_cache_json(&rates))
            .unwrap();
        let state = RatesState::load(&storage);
        assert_eq!(state.status().source, RatesSource::Cache);
        assert_eq!(state.status().as_of, Some(1000));
        assert!(!state.is_stale(1000 + 60));
        let r = evaluate("$10 in EUR", Options::default(), 0, 0, state.rates());
        assert_eq!(r[0].display, "€ 5");

        state.set_live(Rates {
            as_of: 2000,
            ..rates
        });
        assert_eq!(state.status().source, RatesSource::Live);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
