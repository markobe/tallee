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
    let sheet = "# Groceries\n$3\n# on sale\n$4 # bread\nsum";
    let r = evaluate_sheet(sheet, &Options::default());
    assert_eq!(r[0].kind, LineKind::Header);
    assert_eq!(r[2].kind, LineKind::Header);
    assert_eq!(r[3].display(), "$4");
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

#[test]
fn variables_can_take_a_unit_name() {
    // Marko's sheet from the phone, 2026-12-19
    let sheet = "d = 64\ng = 32\nK = 256\n16 × K\nC = 16 × 32 × K";
    assert_eq!(results(sheet), ["64", "32", "256", "4096", "131072"]);
    // after a number the name is still the unit
    assert_eq!(results("K = 2\n300 K in °C\nK * 3"), ["2", "26.85 °C", "6"]);
    assert_eq!(results("B = 4\n8 b in B\nB + 1"), ["4", "1 B", "5"]);
    assert_eq!(results("m = 5\n2 m\nm * 2"), ["5", "2 m", "10"]);
    // lowercase k is also the thousands scale; C is also coulomb/celsius
    assert_eq!(
        results("k = 256\n16 × k\nC = 16 × 32 × k\nF = 2\nL = 3\nF × L"),
        ["256", "4096", "131072", "2", "3", "6"]
    );
}
