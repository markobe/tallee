//! Spec-case runner: evaluates every case in `spec/cases/golden.tsv`.
//!
//! It works as a ratchet. `spec/cases/passing.txt` lists the cases that must pass;
//! the run fails if any of them fails (a regression). Cases that pass but are not
//! listed are reported as newly passing. To record them:
//!
//! ```text
//! TALLEE_BLESS=1 cargo test -p tallee-engine --test spec_cases
//! ```
//!
//! Bless never removes a case that is failing; fix the regression instead. Cases no
//! longer in golden.tsv are dropped. Other switches:
//!
//! - `TALLEE_SPEC_STRICT=1`: fail on any failing case, listed or not.
//! - `TALLEE_SPEC_FILTER=text`: only cases whose category or input contains `text`.
//! - `TALLEE_SPEC_SHOW=n`: print up to `n` failures (default 20).
//!
//! Comparison follows `tools/harness/numi_diff.py`: trailing zeros after the decimal
//! separator are ignored, and `volatile` cases (clock, live rates) compare by shape,
//! with every run of digits treated as equal.

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::process::ExitCode;

use tallee_engine::{DecimalSeparator, Options, evaluate_line};

struct Case {
    mode: String,
    category: String,
    input: String,
    expected: String,
    tags: Vec<String>,
}

impl Case {
    fn key(&self) -> String {
        format!("{}\t{}", self.mode, self.input)
    }

    fn separator(&self) -> char {
        if self.mode == "point" { '.' } else { ',' }
    }
}

fn cases_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../spec/cases")
}

fn load_golden() -> Vec<Case> {
    let path = cases_dir().join("golden.tsv");
    let text =
        fs::read_to_string(&path).unwrap_or_else(|e| panic!("cannot read {}: {e}", path.display()));
    text.lines()
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| {
            let f: Vec<&str> = l.split('\t').collect();
            assert!(f.len() >= 4, "bad golden row: {l:?}");
            Case {
                mode: f[0].to_string(),
                category: f[1].to_string(),
                input: f[2].to_string(),
                expected: f[3].to_string(),
                tags: f
                    .get(4)
                    .map(|t| {
                        t.split(',')
                            .filter(|s| !s.is_empty())
                            .map(String::from)
                            .collect()
                    })
                    .unwrap_or_default(),
            }
        })
        .collect()
}

fn load_passing() -> Vec<String> {
    let path = cases_dir().join("passing.txt");
    fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(String::from)
        .collect()
}

/// `20.50 km` -> `20.5 km`, `3.00` -> `3`; only digits on both sides of `sep` count.
fn strip_zeros(s: &str, sep: char) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if c == sep
            && i > 0
            && chars[i - 1].is_ascii_digit()
            && chars.get(i + 1).is_some_and(|d| d.is_ascii_digit())
        {
            let start = i + 1;
            let mut end = start;
            while end < chars.len() && chars[end].is_ascii_digit() {
                end += 1;
            }
            let frac: String = chars[start..end].iter().collect();
            let frac = frac.trim_end_matches('0');
            if !frac.is_empty() {
                out.push(sep);
                out.push_str(frac);
            }
            i = end;
        } else {
            out.push(c);
            i += 1;
        }
    }
    out
}

/// Every run of digits becomes `N`.
fn shape(s: &str) -> String {
    let mut out = String::new();
    let mut in_digits = false;
    for c in s.chars() {
        if c.is_ascii_digit() {
            if !in_digits {
                out.push('N');
            }
            in_digits = true;
        } else {
            out.push(c);
            in_digits = false;
        }
    }
    out
}

fn matches(case: &Case, got: &str) -> bool {
    let sep = case.separator();
    let (g, w) = (strip_zeros(got, sep), strip_zeros(&case.expected, sep));
    if case.tags.iter().any(|t| t == "volatile") {
        shape(&g) == shape(&w)
    } else {
        g == w
    }
}

fn env_flag(name: &str) -> bool {
    std::env::var(name).is_ok_and(|v| !v.is_empty() && v != "0")
}

fn main() -> ExitCode {
    // `cargo test -- --list` and friends: this target has no libtest harness.
    if std::env::args().any(|a| a == "--list") {
        println!("spec_cases: test");
        return ExitCode::SUCCESS;
    }
    let bless = env_flag("TALLEE_BLESS");
    let strict = env_flag("TALLEE_SPEC_STRICT");
    let filter = std::env::var("TALLEE_SPEC_FILTER").unwrap_or_default();
    let show: usize = std::env::var("TALLEE_SPEC_SHOW")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(20);

    let golden = load_golden();
    let listed = load_passing();
    let listed_set: HashSet<&str> = listed.iter().map(String::as_str).collect();
    let golden_keys: HashSet<String> = golden.iter().map(Case::key).collect();

    let mut stats: BTreeMap<String, (usize, usize)> = BTreeMap::new();
    let mut passing_now: Vec<String> = Vec::new();
    let mut regressions: Vec<String> = Vec::new();
    let mut failures: Vec<String> = Vec::new();
    let mut newly_passing = 0usize;

    for case in &golden {
        if !filter.is_empty() && !case.category.contains(&filter) && !case.input.contains(&filter) {
            continue;
        }
        let options = Options {
            decimal_separator: if case.mode == "point" {
                DecimalSeparator::Point
            } else {
                DecimalSeparator::Comma
            },
            // the harness pins the clock (spec: "Determinism"): 2026-01-15 12:00 UTC
            now: 1_768_478_400,
            ..Options::default()
        };
        let got = evaluate_line(&case.input, &options);
        let got = got.display();
        let ok = matches(case, got);
        let key = case.key();
        let label = if case.mode == "point" {
            case.category.clone()
        } else {
            format!("{} [{}]", case.category, case.mode)
        };
        let s = stats.entry(label.clone()).or_default();
        if ok {
            s.0 += 1;
            if !listed_set.contains(key.as_str()) {
                newly_passing += 1;
            }
            passing_now.push(key);
        } else {
            s.1 += 1;
            let line = format!(
                "[{label}] {:?}: got {got:?}, want {:?}",
                case.input, case.expected
            );
            if listed_set.contains(key.as_str()) {
                regressions.push(line);
            } else {
                failures.push(line);
            }
        }
    }

    println!("\n{:<34} {:>5} {:>5}", "category", "pass", "fail");
    let (mut tp, mut tf) = (0, 0);
    for (k, (p, f)) in &stats {
        println!("{k:<34} {p:>5} {f:>5}");
        tp += p;
        tf += f;
    }
    println!("{:<34} {tp:>5} {tf:>5}", "TOTAL");

    let stale: Vec<&String> = listed
        .iter()
        .filter(|k| !golden_keys.contains(*k))
        .collect();
    println!(
        "\nratchet: {} listed, {newly_passing} newly passing, {} regressions, {} stale",
        listed.len(),
        regressions.len(),
        stale.len()
    );

    if strict && !failures.is_empty() {
        println!("\nfailing cases (strict mode):");
        for f in failures.iter().take(show) {
            println!("  FAIL {f}");
        }
    }

    if !regressions.is_empty() {
        println!("\nREGRESSIONS (listed in spec/cases/passing.txt, now failing):");
        for r in regressions.iter().take(show) {
            println!("  FAIL {r}");
        }
        if regressions.len() > show {
            println!("  ... {} more", regressions.len() - show);
        }
        return ExitCode::FAILURE;
    }

    if bless && filter.is_empty() {
        let mut body = String::from(
            "# Spec cases that must pass (mode<TAB>input). Updated by\n\
             # TALLEE_BLESS=1 cargo test -p tallee-engine --test spec_cases\n",
        );
        for k in &passing_now {
            body.push_str(k);
            body.push('\n');
        }
        fs::write(cases_dir().join("passing.txt"), body).expect("write passing.txt");
        println!(
            "blessed: spec/cases/passing.txt now lists {} cases",
            passing_now.len()
        );
    } else if bless {
        println!("not blessing: TALLEE_SPEC_FILTER is set");
    } else if newly_passing > 0 {
        println!("run with TALLEE_BLESS=1 to add the newly passing cases to the ratchet");
    }

    if !stale.is_empty() && !bless {
        println!(
            "stale entries in passing.txt (no longer in golden.tsv); run with TALLEE_BLESS=1:"
        );
        for s in stale.iter().take(show) {
            println!("  {s}");
        }
        return ExitCode::FAILURE;
    }

    if strict && !failures.is_empty() {
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
