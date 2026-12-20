//! Examples from `spec/spec.md`, one assertion each, so a failure names the rule
//! it breaks. The full case corpus runs in `spec_cases.rs`.

use tallee_engine::{DecimalSeparator, LineKind, Options, evaluate_line};

fn point() -> Options {
    Options::default()
}

fn comma() -> Options {
    Options {
        decimal_separator: DecimalSeparator::Comma,
        ..Options::default()
    }
}

#[track_caller]
fn check(input: &str, want: &str) {
    assert_eq!(
        evaluate_line(input, &point()).display(),
        want,
        "input: {input:?}"
    );
}

#[track_caller]
fn check_comma(input: &str, want: &str) {
    assert_eq!(
        evaluate_line(input, &comma()).display(),
        want,
        "input: {input:?}"
    );
}

#[test]
fn arithmetic_is_exact_decimal() {
    check("0.1 + 0.2", "0.3");
    check("2^64", "18446744073709551616");
    check("1/3", "0.33");
    check("10 / 4", "2.5");
}

#[test]
fn precedence_follows_the_reference() {
    check("2 + 3 * 4", "14");
    check("(2 + 3) * 4", "20");
    check("-2^2", "4");
    check("2 ^ 3 ^ 2", "64");
}

#[test]
fn implicit_multiplication_with_parentheses() {
    check("6 (3)", "18");
    check("2(3+1)", "8");
    check("(2)(3)", "6");
    check("2 pi", "2");
}

#[test]
fn word_operators() {
    check("3 plus 4", "7");
    check("10 without 3", "7");
    check("3 multiplied by 4", "12");
    check("12 divide by 4", "3");
    check("8 times 9", "72");
    check("-10 mod 3", "-1");
}

#[test]
fn bitwise_and_shifts() {
    check("12 & 10", "8");
    check("12 | 3", "15");
    check("12 xor 10", "6");
    check("1 << 4", "16");
    check("256 >> 2", "64");
}

#[test]
fn number_input_forms() {
    check("1,000 + 1", "1001");
    check("5 300", "5300");
    check("0x1F", "0x1f");
    check("1e3", "1e3");
    check("1.5e-3 * 2", "3E-3");
}

#[test]
fn rounding_and_trailing_zeros() {
    check("0.005", "0.01");
    check("2.5 + 2.5", "5");
    check("sqrt 16", "4");
    check("(376 / 225) / 524", "0");
}

#[test]
fn bases_take_the_last_operand_with_one() {
    check("255 in hex", "0xff");
    check("10 in bin", "0b1010");
    check("255 in oct", "0o377");
    check("0xff + 1", "0x100");
    check("0b1010 + 0x10", "0x1a");
    check("0x10 + 0b1010", "0b11010");
}

#[test]
fn scientific_output() {
    check("1234567 in sci", "1.234567e6");
    check("5 300 in sci", "5.3e3");
}

#[test]
fn scales() {
    check("$2k", "$2000");
    check("2M eur", "€ 2000000");
    check("3 billion", "3000000000");
}

#[test]
fn percentages() {
    check("10% of 200", "20");
    check("5% on $30", "$31.5");
    check("6% off 40 EUR", "€ 37.6");
    check("$10 - 40%", "$6");
    check("100 + 10%", "110");
    check("100 * 10%", "10");
    check("$50 as a % of $100", "50 %");
    check("$70 as a % on $20", "250 %");
    check("$20 as a % off $70", "71.43 %");
    check("5% of what is 6 EUR", "€ 120");
    check("5% on what is 6 EUR", "€ 5.71");
    check("5% off what is 6 EUR", "€ 6.32");
    check("10% + 5%", "10.5 %");
}

#[test]
fn functions() {
    check("sqrt(16)", "4");
    check("root 3 (27)", "3");
    check("root 2 (8)", "2.83");
    check("log 100", "2");
    check("log 2 (8)", "3");
    check("round 3.5", "4");
    check("fact 5", "120");
    check("5!", "120");
}

#[test]
fn trig_takes_degrees() {
    check("sin 30", "0.5");
    check("sin 30°", "0.5");
    check("sin(pi/2)", "0.03");
    check("arcsin 0.5", "30 °");
    check("arctan 1", "45 °");
    assert_eq!(evaluate_line("arcsin 30", &point()).display(), "error");
}

#[test]
fn unit_conversions() {
    check("5 km in miles", "3.11 mi.");
    check("1 gallon in liters", "3.79 L");
    check("5 kg in pounds", "11.02 lb");
    check("0 °C in °F", "32 °F");
    check("180° in radians", "3.14 rad");
    check("1 GiB in MiB", "1024 MiB");
    check("12 pt in px", "16 px");
    check("90 minutes in hours", "1.5 h");
    check("1 acre in sqm", "4046.86 m²");
    check("60 mph in km/h", "96.56 km/h");
}

#[test]
fn mixed_units_take_the_last_operand() {
    check("1 m + 10 cm", "110 cm");
    check("1 meter 20 cm", "120 cm");
    check("1 hour 30 minutes", "90 min");
    check("$10 / 2", "$5");
    assert_eq!(evaluate_line("1 m in kg", &point()).display(), "error");
}

#[test]
fn compound_units() {
    check("10 GB / 2 s", "5 GB/s");
    check("100 Mb/s in MB/s", "12.5 MB/s");
    check("100 MB/s * 1 min", "6000 MB");
    check("1 GB / 100 MB/s", "10 s");
    check("1 / 1 ms", "1 kHz");
    check("1 / 50 Hz", "0.02 s");
    check("1 GB / 1 MB", "1000");
    check("2 m * 3 m", "6 m²");
    check("5 GB/s + 500 MB/s", "5500 MB/s");
    check("$25/h * 40 h", "$1000");
    assert_eq!(evaluate_line("1 GB + 1 s", &point()).display(), "error");
}

#[test]
fn currency_display() {
    check("$30", "$30");
    check("€12", "€ 12");
    check("10 roubles", "10 ₽");
}

#[test]
fn dates_from_unix_time() {
    check("fromunix(1446587186)", "2015-11-03 21:46");
}

#[test]
fn errors_and_forgiving_input() {
    check("2+", "2");
    check("2 +", "2");
    check("  2 + 2  ", "4");
    for bad in [
        "1/0", "0/0", "(2+3", "2 + (3", "hello", "abc + 1", "2 in", "$",
    ] {
        assert_eq!(
            evaluate_line(bad, &point()).display(),
            "error",
            "input: {bad:?}"
        );
    }
}

#[test]
fn labels_comments_and_quotes() {
    check("Price: $11 + $34.45", "$45.45");
    check("2 + 2 # comment", "4");
    check("10 # 20", "10");
    check("$275 for the \"Model 227\"", "$275");
    assert_eq!(evaluate_line("# Header", &point()).kind, LineKind::Header);
    // `#` is the only comment mark; `//` is floor division (Marko, 2026-12-20)
    assert_eq!(evaluate_line("// note", &point()).kind, LineKind::Error);
}

#[test]
fn double_slash_is_floor_division() {
    check("7 // 2", "3");
    check("-7 // 2", "-4");
    check("7.5 // 2", "3");
    check("7 m // 2", "3 m");
    check("1 + 7 // 2 * 2", "7");
    check("7 // 2 # half, rounded down", "3");
    assert_eq!(evaluate_line("7 // 0", &point()).display(), "error");
}

#[test]
fn decimal_comma_mode() {
    check_comma("1,5 + 1", "2,5");
    check_comma("1.000,5 + 1", "1001,5");
    check_comma("2,5 km in m", "2500 m");
    check_comma("1/3", "0,33");
    assert_eq!(evaluate_line("1.5 + 1", &comma()).display(), "error");
}

#[test]
fn time_minus_time_is_hours() {
    // pinned clock: places follow daylight saving (London was UTC+1 all of 1970)
    check_at(JAN_15_NOON, "London time - New York time", "5 h");
    check_at(JAN_15_NOON, "Tokyo time - London time", "9 h");
}

#[test]
fn div_is_floor_division() {
    check("7 div 2", "3");
    check("-7 div 2", "-4");
    check("7.5 div 2", "3");
    check("7 m div 2", "3 m");
    check("2 + 7 div 2", "5");
    assert_eq!(evaluate_line("1 div 0", &point()).display(), "error");
}

fn modulo() -> Options {
    Options {
        percent_meaning: tallee_engine::PercentMeaning::Modulo,
        ..Options::default()
    }
}

#[test]
fn percent_as_modulo_is_a_setting() {
    let m = |s: &str| evaluate_line(s, &modulo()).display().to_string();
    assert_eq!(m("10 % 3"), "1");
    assert_eq!(m("-7 % 3"), "2");
    assert_eq!(m("7 % -3"), "-2");
    assert_eq!(m("2 + 10 % 4"), "4");
    assert_eq!(m("10 % (2 + 1)"), "1");
    // a percentage where no value follows, or a percent word does
    assert_eq!(m("10%"), "10 %");
    assert_eq!(m("5% of 20"), "1");
    assert_eq!(m("$10 - 40%"), "$6");
    assert_eq!(m("100 + 10%"), "110");
    // mod keeps the reference behavior
    assert_eq!(m("-10 mod 3"), "-1");
    // with the default, % stays a percentage (the 3 is trailing junk)
    check("10 % 3", "10 %");
}

fn at(now: i64) -> Options {
    Options {
        now,
        ..Options::default()
    }
}

const JULY_1_NOON: i64 = 1_782_907_200; // 2026-07-01 12:00 UTC
const JAN_15_NOON: i64 = 1_768_478_400; // 2026-01-15 12:00 UTC

#[track_caller]
fn check_at(now: i64, input: &str, want: &str) {
    assert_eq!(
        evaluate_line(input, &at(now)).display(),
        want,
        "input: {input:?}"
    );
}

#[test]
fn places_follow_daylight_saving() {
    check_at(JULY_1_NOON, "London time", "2026-07-01 13:00:00");
    check_at(JULY_1_NOON, "New York time", "2026-07-01 08:00:00");
    check_at(JULY_1_NOON, "time in Belgrade", "2026-07-01 14:00:00");
    check_at(JAN_15_NOON, "London time", "2026-01-15 12:00:00");
    check_at(JAN_15_NOON, "New York time", "2026-01-15 07:00:00");
    check_at(JAN_15_NOON, "Sydney time", "2026-01-15 23:00:00");
    check_at(JULY_1_NOON, "Sydney time", "2026-07-01 22:00:00");
    check_at(JULY_1_NOON, "London time - New York time", "5 h");
}

#[test]
fn abbreviations_are_fixed_offsets() {
    check_at(JULY_1_NOON, "PST time", "2026-07-01 04:00:00");
    check_at(JULY_1_NOON, "PDT time", "2026-07-01 05:00:00");
    check_at(JULY_1_NOON, "CET time", "2026-07-01 13:00:00");
}

#[test]
fn clock_times_between_places_use_todays_offsets() {
    check_at(JULY_1_NOON, "2:30 pm New York in Berlin", "20:30");
    check_at(JAN_15_NOON, "2:30 pm New York in Berlin", "20:30");
    check_at(JULY_1_NOON, "2:30 pm London in New York", "09:30");
    check_at(JULY_1_NOON, "2:30 pm HKT in Berlin", "08:30");
}

#[test]
fn inverting_a_prefixed_unit_keeps_the_prefix() {
    check("1 / 1 GHz", "1 ns");
    check("1 ÷ 1GHz", "1 ns");
    check("2 / 1 kHz", "2 ms");
    check("1 / 4 MHz", "0.25 µs");
    check("1 / 1 rpm", "60 s");
    check("1 / 1 µs", "1 MHz");
    check("1 / 1 ns", "1 GHz");
    check("60 / 1 min", "1 Hz");
}

#[test]
fn time_prefixes_move_onto_data_rates() {
    check("64 B / 1 ns", "64 GB/s");
    check("64 B * 1 GHz", "64 GB/s");
    check("1 GHz * 64 B", "64 GB/s");
    check("64 B * 1 Hz", "64 B/s");
    check("100 MB / 1 ms", "100 GB/s");
    check("8 b * 2 GHz", "16 Gb/s");
    check("1 GiB / 1 ms", "1000 GiB/s");
    check("64 KiB / 1 µs", "61.04 GiB/s");
    check("1 GB / 1 ns", "1 EB/s");
    check("1 TB / 1 ns", "1000 EB/s");
    check("1 GHz * 1 ns", "1");
}
