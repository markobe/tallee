//! `tallee`: evaluate one expression and print the result.
//!
//! Arguments match the reference CLI so the side-by-side harness
//! (`tools/harness/numi_diff.py`) can call both the same way:
//!
//! ```text
//! tallee [-p PRECISION] [-l LOCALE] [--decimal ,|.] [--] EXPRESSION
//! ```

use std::process::ExitCode;

use tallee_engine::{DecimalSeparator, Options, evaluate_line};

const USAGE: &str = "usage: tallee [-p PRECISION] [-l LOCALE] [--decimal ,|.] [--] EXPRESSION";

fn parse_args(args: impl IntoIterator<Item = String>) -> Result<(Options, String), String> {
    // The engine never reads the clock; the CLI passes the current time in (UTC).
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64);
    let mut options = Options {
        now,
        ..Options::default()
    };
    let mut expr: Vec<String> = Vec::new();
    let mut args = args.into_iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--" => {
                expr.extend(args.by_ref());
                break;
            }
            "-p" | "--precision" => {
                let v = args.next().ok_or("missing value for -p")?;
                options.precision = v.parse().map_err(|_| format!("bad precision: {v}"))?;
            }
            "-l" | "--locale" => {
                // Accepted for compatibility; locales are not modelled yet.
                args.next().ok_or("missing value for -l")?;
            }
            "--decimal" => {
                options.decimal_separator = match args.next().as_deref() {
                    Some(",") => DecimalSeparator::Comma,
                    Some(".") => DecimalSeparator::Point,
                    other => return Err(format!("bad --decimal value: {other:?}")),
                };
            }
            "-h" | "--help" => return Err(USAGE.to_string()),
            _ => expr.push(arg),
        }
    }
    if expr.is_empty() {
        return Err(USAGE.to_string());
    }
    Ok((options, expr.join(" ")))
}

fn main() -> ExitCode {
    match parse_args(std::env::args().skip(1)) {
        Ok((options, expr)) => {
            // Like the reference CLI, only the first line is evaluated.
            let line = expr.lines().next().unwrap_or("");
            println!("{}", evaluate_line(line, &options).display());
            ExitCode::SUCCESS
        }
        Err(msg) => {
            eprintln!("{msg}");
            ExitCode::from(2)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn reads_expression_after_double_dash() {
        let (_, expr) = parse_args(args(&["--", "-2^2"])).unwrap();
        assert_eq!(expr, "-2^2");
    }

    #[test]
    fn reads_comma_mode_and_precision() {
        let (o, expr) = parse_args(args(&["-p", "4", "--decimal", ",", "--", "1,5 + 1"])).unwrap();
        assert_eq!(o.precision, 4);
        assert_eq!(o.decimal_separator, DecimalSeparator::Comma);
        assert_eq!(expr, "1,5 + 1");
    }

    #[test]
    fn missing_expression_is_an_error() {
        assert!(parse_args(args(&["-p", "2"])).is_err());
    }
}
