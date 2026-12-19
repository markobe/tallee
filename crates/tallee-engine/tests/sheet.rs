//! Sheet context from `spec/spec.md` ("Sheet context (multi-line)"): variables,
//! `prev`, `sum`/`total` and `average`/`avg` across lines.

use tallee_engine::{LineKind, Options, evaluate_sheet};

fn results(sheet: &str) -> Vec<String> {
    evaluate_sheet(sheet, &Options::default())
        .iter()
        .map(|r| r.display().to_string())
        .collect()
}

#[test]
fn mac_checked_sheet() {
    let sheet = "v = $20\nv2 = 5%\nv times 7 - v2\nprev - 5%\nsum";
    assert_eq!(results(sheet), ["$20", "5 %", "$133", "$126.35", "$280.35"]);
}

#[test]
fn variables_carry_to_later_lines() {
    assert_eq!(results("x = 5\nx * 2\nx + x"), ["5", "10", "10"]);
    assert_eq!(results("rent = $800\nrent / 2"), ["$800", "$400"]);
}

#[test]
fn unknown_variable_is_an_error() {
    assert_eq!(results("y + 1"), ["error"]);
}

#[test]
fn prev_is_the_line_above() {
    assert_eq!(results("10\nprev * 2\nprev + 1"), ["10", "20", "21"]);
    assert_eq!(results("prev"), ["error"]);
}

#[test]
fn sum_and_average_stop_at_an_empty_line() {
    let sheet = "100\n\n10\n20\n30\nsum\naverage";
    assert_eq!(results(sheet), ["100", "", "10", "20", "30", "60", "20"]);
    assert_eq!(results("2\n4\ntotal\navg"), ["2", "4", "6", "3"]);
}

#[test]
fn headers_and_comments_do_not_count() {
    let sheet = "# Groceries\n$3\n// on sale\n$4\nsum";
    let r = evaluate_sheet(sheet, &Options::default());
    assert_eq!(r[0].kind, LineKind::Header);
    assert_eq!(r[2].kind, LineKind::Comment);
    assert_eq!(r[4].display(), "$7");
}

#[test]
fn css_units_read_em_and_ppi_variables() {
    assert_eq!(results("em = 20 px\n2 em in px"), ["20 px", "40 px"]);
    assert_eq!(results("ppi = 72\n1 inch in px"), ["72", "72 px"]);
}

#[test]
fn bandwidth_from_a_clock_rate() {
    // Marko's sheet from the phone, 2026-12-19
    let sheet = "d = 64B\nT = 1 ÷ 1GHz\nbw = d ÷ T";
    assert_eq!(results(sheet), ["64 B", "1 ns", "64 GB/s"]);
}
