//! Tallee's calculation engine.
//!
//! A pure library with no I/O: the app shells and the test CLI hand it text and
//! options, and get one result per line back. The behavior it must have is written
//! down in `spec/spec.md` and pinned by the cases in `spec/cases/`.

mod eval;
mod lexer;
mod num;
mod parser;
mod units;

use std::collections::HashMap;
use std::fmt;

use eval::{Env, Fmt, Val};

/// Which character separates the integer and fractional parts of a number.
///
/// A user setting from day one (spec: "Decimal separator"), not tied to a locale.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum DecimalSeparator {
    /// `1.5`, with `,` as the thousands separator.
    #[default]
    Point,
    /// `1,5`, with `.` as the thousands separator.
    Comma,
}

impl DecimalSeparator {
    fn mark(self) -> char {
        match self {
            DecimalSeparator::Point => '.',
            DecimalSeparator::Comma => ',',
        }
    }
}

/// Settings that change how a line is read and how its result is shown.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Options {
    pub decimal_separator: DecimalSeparator,
    /// Decimal places shown in results.
    pub precision: u32,
    /// The current time as Unix seconds. The engine never reads the clock itself.
    pub now: i64,
    /// The local time zone's offset from UTC, in minutes.
    pub utc_offset_minutes: i64,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            decimal_separator: DecimalSeparator::Point,
            precision: 2,
            now: 0,
            utc_offset_minutes: 0,
        }
    }
}

/// Why a line has no value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EvalError {
    /// The line could not be read as an expression.
    Syntax,
    /// The expression is well formed but has no value (division by zero,
    /// incompatible units, unknown variable, and so on).
    Math,
}

impl fmt::Display for EvalError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            EvalError::Syntax => f.write_str("cannot read this line"),
            EvalError::Math => f.write_str("no value"),
        }
    }
}

impl std::error::Error for EvalError {}

/// The result of one line of a sheet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LineResult {
    /// Blank line: no result shown.
    Empty,
    /// A `#` header line.
    Header,
    /// A `//` comment line.
    Comment,
    /// A value, already formatted for display (for example `2500.5 km`).
    Value(String),
    /// The line could not be evaluated.
    Error(EvalError),
}

impl LineResult {
    /// The text shown in the results column, matching the reference CLI's output
    /// (`error` for a line with no value).
    pub fn display(&self) -> &str {
        match self {
            LineResult::Empty | LineResult::Header | LineResult::Comment => "",
            LineResult::Value(s) => s,
            LineResult::Error(_) => "error",
        }
    }
}

enum Prepared {
    Empty,
    Header,
    Comment,
    Expr(String),
}

/// Drop headers, comments, quoted text and labels (spec: "Line types").
fn prepare(text: &str) -> Prepared {
    let t = text.trim();
    if t.is_empty() {
        return Prepared::Empty;
    }
    if t.starts_with('#') {
        return Prepared::Header;
    }
    if t.starts_with("//") {
        return Prepared::Comment;
    }
    let mut s = String::new();
    let mut in_quote = false;
    for c in t.chars() {
        if c == '"' || c == '“' || c == '”' {
            in_quote = !in_quote;
            continue;
        }
        if !in_quote {
            s.push(c);
        }
    }
    if let Some(i) = s.find("//") {
        s.truncate(i);
    }
    // label: text before a ':' that is not followed by a digit (2:30 is a time)
    let chars: Vec<char> = s.chars().collect();
    if let Some(i) = chars.iter().position(|c| *c == ':') {
        let next_digit = chars.get(i + 1).is_some_and(|c| c.is_ascii_digit());
        if !next_digit {
            s = chars[i + 1..].iter().collect();
        }
    }
    Prepared::Expr(s)
}

struct Sheet {
    vars: HashMap<String, Val>,
    prev: Option<Val>,
    block: Vec<Val>,
}

fn eval_one(text: &str, options: &Options, sheet: &mut Sheet) -> LineResult {
    let src = match prepare(text) {
        Prepared::Empty => {
            sheet.block.clear();
            return LineResult::Empty;
        }
        Prepared::Header => return LineResult::Header,
        Prepared::Comment => return LineResult::Comment,
        Prepared::Expr(s) => s,
    };
    let Ok(toks) = lexer::lex(&src, options.decimal_separator.mark()) else {
        return LineResult::Error(EvalError::Syntax);
    };
    if toks.is_empty() {
        return LineResult::Empty;
    }
    let vars = &sheet.vars;
    let has_var = |n: &str| vars.contains_key(n);
    let mut p = parser::Parser::new(&toks, &has_var);
    let Ok(expr) = p.parse_line() else {
        return LineResult::Error(EvalError::Syntax);
    };
    let env = Env {
        vars: &sheet.vars,
        prev: sheet.prev.as_ref(),
        block: &sheet.block,
        now: options.now,
        local_offset: options.utc_offset_minutes,
    };
    let Ok(val) = eval::eval(&expr, &env) else {
        return LineResult::Error(EvalError::Math);
    };
    if let parser::Expr::Assign(name, _) = &expr {
        match name.as_str() {
            "ppi" => {
                if let Val::Q(q) = &val {
                    eval::set_css(Some(q.v.clone()), None);
                }
            }
            "em" => eval::set_css(None, eval::em_in_px(&val)),
            _ => {}
        }
        sheet.vars.insert(name.clone(), val.clone());
    }
    let f = Fmt {
        precision: options.precision,
        dec: options.decimal_separator.mark(),
    };
    let shown = eval::format(&val, &f);
    sheet.prev = Some(val.clone());
    // aggregate lines don't feed later sums (spec: "Sheet context")
    let aggregate = matches!(
        expr,
        parser::Expr::Keyword("sum" | "total" | "average" | "avg")
    );
    if !aggregate {
        sheet.block.push(val);
    }
    LineResult::Value(shown)
}

/// Evaluate a single line on its own, with no sheet context.
pub fn evaluate_line(text: &str, options: &Options) -> LineResult {
    eval::set_css(None, None);
    let mut sheet = Sheet {
        vars: HashMap::new(),
        prev: None,
        block: Vec::new(),
    };
    eval_one(text, options, &mut sheet)
}

/// Evaluate a whole sheet, one result per line. Later lines see variables,
/// `prev` and `sum` from the lines above (spec: "Sheet context").
pub fn evaluate_sheet(text: &str, options: &Options) -> Vec<LineResult> {
    eval::set_css(None, None);
    let mut sheet = Sheet {
        vars: HashMap::new(),
        prev: None,
        block: Vec::new(),
    };
    text.lines()
        .map(|l| eval_one(l, options, &mut sheet))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blank_line_is_empty() {
        assert_eq!(evaluate_line("   ", &Options::default()), LineResult::Empty);
    }

    #[test]
    fn default_options_use_decimal_point() {
        assert_eq!(
            Options::default().decimal_separator,
            DecimalSeparator::Point
        );
    }

    #[test]
    fn errors_display_as_error() {
        assert_eq!(evaluate_line("1/0", &Options::default()).display(), "error");
        assert_eq!(
            evaluate_line("1/0", &Options::default()),
            LineResult::Error(EvalError::Math)
        );
        assert_eq!(
            evaluate_line("(2+3", &Options::default()),
            LineResult::Error(EvalError::Syntax)
        );
    }

    #[test]
    fn labels_are_dropped_but_clock_times_are_not() {
        assert!(matches!(prepare("Rent: 5"), Prepared::Expr(s) if s.trim() == "5"));
        assert!(matches!(prepare("2:30 pm"), Prepared::Expr(s) if s == "2:30 pm"));
    }
}
