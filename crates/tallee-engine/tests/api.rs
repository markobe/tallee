//! The engine-to-front-end contract, spec.md "Engine API" (API version 1).

use std::collections::BTreeMap;

use tallee_engine::{
    API_VERSION, DecimalSeparator, EvalError, LineKind, Options, Rates, SpanKind, ValueKind,
    evaluate_line, evaluate_sheet,
};

fn spans(line: &str) -> Vec<(String, SpanKind)> {
    let r = evaluate_line(line, &Options::default());
    let units: Vec<u16> = line.encode_utf16().collect();
    r.spans
        .iter()
        .map(|s| {
            let text = String::from_utf16(&units[s.start as usize..s.end as usize]).unwrap();
            (text, s.kind)
        })
        .collect()
}

fn pairs(v: &[(&str, SpanKind)]) -> Vec<(String, SpanKind)> {
    v.iter().map(|(t, k)| (t.to_string(), *k)).collect()
}

#[test]
fn api_version_is_two() {
    assert_eq!(API_VERSION, 2);
}

#[test]
fn line_kinds() {
    let r = evaluate_sheet("# Head\n// note\n\n2 + 2\n1/0\n(2", &Options::default());
    let kinds: Vec<LineKind> = r.iter().map(|l| l.kind).collect();
    assert_eq!(
        kinds,
        [
            LineKind::Header,
            LineKind::Comment,
            LineKind::Empty,
            LineKind::Value,
            LineKind::Error,
            LineKind::Error
        ]
    );
    assert_eq!(r[3].display, "4");
    assert_eq!(r[4].display, "");
    assert_eq!(r[4].display(), "error");
    assert_eq!(r[4].error, Some(EvalError::Math));
    assert_eq!(r[5].error, Some(EvalError::Syntax));
    assert_eq!(r[3].error, None);
}

#[test]
fn raw_values() {
    let v = evaluate_line("1/4 + 1000", &Options::default())
        .value
        .unwrap();
    assert_eq!(v.kind, ValueKind::Number);
    assert_eq!(v.number.as_deref(), Some("1000.25"));
    assert_eq!(v.unit, None);

    let v = evaluate_line("60 mph in km/h", &Options::default())
        .value
        .unwrap();
    assert_eq!(v.unit.as_deref(), Some("km/h"));
    assert_eq!(v.number.as_deref(), Some("96.56064"));

    let v = evaluate_line("€3", &Options::default()).value.unwrap();
    assert_eq!(v.unit.as_deref(), Some("€"));

    let v = evaluate_line("5%", &Options::default()).value.unwrap();
    assert_eq!(v.kind, ValueKind::Percent);
    assert_eq!(v.number.as_deref(), Some("5"));

    let v = evaluate_line("fromunix(86400)", &Options::default())
        .value
        .unwrap();
    assert_eq!(v.kind, ValueKind::DateTime);
    assert_eq!(v.unix, Some(86400));

    assert_eq!(evaluate_line("1/0", &Options::default()).value, None);
}

#[test]
fn raw_value_of_a_repeating_decimal_is_long() {
    let v = evaluate_line("1/3", &Options::default()).value.unwrap();
    assert_eq!(v.number.as_deref(), Some("0.33333333333333333333"));
}

#[test]
fn spans_colour_the_parts_of_a_line() {
    use SpanKind::*;
    assert_eq!(
        spans("Rent: $800 + 5% in EUR // note"),
        pairs(&[
            ("Rent:", Label),
            ("$", Currency),
            ("800", Number),
            ("+", Operator),
            ("5", Number),
            ("%", Operator),
            ("in", Operator),
            ("EUR", Currency),
            ("// note", Comment),
        ])
    );
    assert_eq!(
        spans("sqrt 16 plus pi times 2 km"),
        pairs(&[
            ("sqrt", Function),
            ("16", Number),
            ("plus", Operator),
            ("pi", Constant),
            ("times", Operator),
            ("2", Number),
            ("km", Unit),
        ])
    );
    assert_eq!(spans("# Groceries"), pairs(&[("# Groceries", Header)]));
    assert_eq!(
        spans("prev \"note\" foo"),
        pairs(&[("prev", Keyword), ("\"note\"", Quoted), ("foo", Unknown)])
    );
}

#[test]
fn spans_use_utf16_offsets() {
    // '€' and '°' are one UTF-16 unit; '𝑥' would be two
    use SpanKind::*;
    assert_eq!(spans("€12"), pairs(&[("€", Currency), ("12", Number)]));
    let r = evaluate_line("𝑥 1 + 1", &Options::default());
    let one = r.spans.iter().find(|s| s.kind == Number).unwrap();
    assert_eq!((one.start, one.end), (3, 4));
}

#[test]
fn variables_are_coloured_in_sheets() {
    let r = evaluate_sheet("rent = 800\nrent * 2", &Options::default());
    let kinds: Vec<SpanKind> = r[1].spans.iter().map(|s| s.kind).collect();
    assert_eq!(
        kinds,
        [SpanKind::Variable, SpanKind::Operator, SpanKind::Number]
    );
    assert_eq!(r[0].spans[0].kind, SpanKind::Variable);
}

#[test]
fn thousands_grouping_is_a_display_option() {
    let mut o = Options {
        group_thousands: true,
        ..Options::default()
    };
    assert_eq!(evaluate_line("1234567.891", &o).display, "1,234,567.89");
    assert_eq!(evaluate_line("1.5M", &o).display, "1,500,000");
    assert_eq!(evaluate_line("$1234", &o).display, "$1,234");
    assert_eq!(evaluate_line("999", &o).display, "999");
    assert_eq!(evaluate_line("4096 in hex", &o).display, "0x1000");
    o.decimal_separator = DecimalSeparator::Comma;
    assert_eq!(evaluate_line("1234567,891", &o).display, "1.234.567,89");
    assert_eq!(
        evaluate_line("1234567.891", &Options::default()).display,
        "1234567.89"
    );
}

#[test]
fn rates_table_is_passed_in() {
    let mut per_usd = BTreeMap::new();
    per_usd.insert("EUR".to_string(), "0.5".to_string());
    let o = Options {
        rates: Some(Rates {
            as_of: 1_766_000_000,
            per_usd,
        }),
        ..Options::default()
    };
    assert_eq!(evaluate_line("$10 in EUR", &o).display, "€ 5");
    assert_eq!(evaluate_line("€10 in USD", &o).display, "$20");
    // a code missing from the table falls back to the built-in snapshot
    assert!(evaluate_line("$10 in GBP", &o).display.starts_with("£ 7.8"));
}

#[test]
fn money_divided_by_money_is_a_ratio() {
    let mut per_usd = BTreeMap::new();
    per_usd.insert("EUR".to_string(), "0.9".to_string());
    let o = Options {
        rates: Some(Rates {
            as_of: 1_766_000_000,
            per_usd,
        }),
        ..Options::default()
    };
    assert_eq!(evaluate_line("$10 / $2", &o).display, "5");
    assert_eq!(evaluate_line("10 EUR / 5 EUR", &o).display, "2");
    // 6 USD is 5.4 EUR, and 0.895 / 5.4 = 0.1657…
    assert_eq!(evaluate_line("€ 0.895 EUR ÷ 6 USD", &o).display, "0.17");
    assert_eq!(evaluate_line("$9 / €9", &o).display, "0.9");
    assert_eq!(evaluate_line("$10 / 2", &o).display, "$5");
    assert_eq!(evaluate_line("$100 / 4 h", &o).display, "$25/h");
}
