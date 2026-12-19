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

use std::collections::{BTreeMap, HashMap};
use std::fmt;

use eval::{Env, Fmt, Val};

/// Which character separates the integer and fractional parts of a number.
///
/// A user setting from day one (spec: "Decimal separator"), not tied to a locale.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "lowercase"))]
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

/// The version of the engine-to-front-end contract in spec.md "Engine API".
pub const API_VERSION: u32 = 1;

/// Settings that change how a line is read and how its result is shown.
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase", default))]
pub struct Options {
    pub decimal_separator: DecimalSeparator,
    /// Decimal places shown in results.
    pub precision: u32,
    /// Group thousands in results: `1,234,567.89` (`.` in comma mode).
    pub group_thousands: bool,
    /// The current time as Unix seconds. The engine never reads the clock itself.
    pub now: i64,
    /// The local time zone's offset from UTC, in minutes.
    pub utc_offset_minutes: i64,
    /// Currency rates; `None` uses the built-in snapshot.
    pub rates: Option<Rates>,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            decimal_separator: DecimalSeparator::Point,
            precision: 2,
            group_thousands: false,
            now: 0,
            utc_offset_minutes: 0,
            rates: None,
        }
    }
}

/// A currency rates table, fetched and cached by the app.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub struct Rates {
    /// Unix seconds when the rates were fetched.
    pub as_of: i64,
    /// ISO code to units per 1 USD, as a decimal string (`"EUR"` to `"0.9359"`).
    pub per_usd: BTreeMap<String, String>,
}

/// Why a line has no value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "lowercase"))]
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

/// What kind of line this is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "lowercase"))]
pub enum LineKind {
    /// Blank line: no result shown; ends a block for `sum`.
    Empty,
    /// A `#` header line.
    Header,
    /// A `//` comment line.
    Comment,
    /// A line with a value.
    Value,
    /// A line that could not be evaluated; the app shows nothing.
    Error,
}

/// What kind of value a line produced.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "lowercase"))]
pub enum ValueKind {
    Number,
    Percent,
    Date,
    DateTime,
    Time,
}

/// The raw result of a line, for copying, history and the app's own formatting.
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub struct Value {
    pub kind: ValueKind,
    /// Exact decimal with `.` as the mark and no grouping (`"1234.5"`); repeating
    /// decimals are cut at 20 places.
    pub number: Option<String>,
    /// Display symbol of the unit (`"km/h"`, `"€"`, `"°C"`); `None` for plain numbers.
    pub unit: Option<String>,
    /// For dates and times: the instant as Unix seconds (a date is its midnight UTC).
    pub unix: Option<i64>,
}

/// What a stretch of the line's text is, for syntax colouring.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "lowercase"))]
pub enum SpanKind {
    Number,
    Unit,
    Currency,
    Operator,
    Keyword,
    Function,
    Constant,
    Variable,
    Label,
    Comment,
    Header,
    Quoted,
    Unknown,
}

/// A coloured stretch of a line, in UTF-16 code units from the start of the line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Span {
    pub start: u32,
    pub end: u32,
    pub kind: SpanKind,
}

/// The result of one line of a sheet.
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "camelCase"))]
pub struct LineResult {
    pub kind: LineKind,
    /// What the results column shows; empty unless `kind` is `Value`.
    pub display: String,
    /// Set only when `kind` is `Error`.
    pub error: Option<EvalError>,
    /// The raw value, when `kind` is `Value`.
    pub value: Option<Value>,
    /// Syntax colouring for the line's text.
    pub spans: Vec<Span>,
}

impl LineResult {
    fn of_kind(kind: LineKind) -> Self {
        LineResult {
            kind,
            display: String::new(),
            error: None,
            value: None,
            spans: Vec::new(),
        }
    }

    fn error(e: EvalError) -> Self {
        LineResult {
            error: Some(e),
            ..Self::of_kind(LineKind::Error)
        }
    }

    /// The text shown in the results column, matching the reference CLI's output
    /// (`error` for a line with no value).
    pub fn display(&self) -> &str {
        match self.kind {
            LineKind::Error => "error",
            _ => &self.display,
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
            return LineResult::of_kind(LineKind::Empty);
        }
        Prepared::Header => return LineResult::of_kind(LineKind::Header),
        Prepared::Comment => return LineResult::of_kind(LineKind::Comment),
        Prepared::Expr(s) => s,
    };
    let Ok(toks) = lexer::lex(&src, options.decimal_separator.mark()) else {
        return LineResult::error(EvalError::Syntax);
    };
    if toks.is_empty() {
        return LineResult::of_kind(LineKind::Empty);
    }
    let vars = &sheet.vars;
    let has_var = |n: &str| vars.contains_key(n);
    let mut p = parser::Parser::new(&toks, &has_var);
    let Ok(expr) = p.parse_line() else {
        return LineResult::error(EvalError::Syntax);
    };
    let env = Env {
        vars: &sheet.vars,
        prev: sheet.prev.as_ref(),
        block: &sheet.block,
        now: options.now,
        local_offset: options.utc_offset_minutes,
    };
    let Ok(val) = eval::eval(&expr, &env) else {
        return LineResult::error(EvalError::Math);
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
    LineResult {
        display: shown,
        ..LineResult::of_kind(LineKind::Value)
    }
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
        assert_eq!(
            evaluate_line("   ", &Options::default()).kind,
            LineKind::Empty
        );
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
            evaluate_line("1/0", &Options::default()).error,
            Some(EvalError::Math)
        );
        assert_eq!(
            evaluate_line("(2+3", &Options::default()).error,
            Some(EvalError::Syntax)
        );
    }

    #[test]
    fn labels_are_dropped_but_clock_times_are_not() {
        assert!(matches!(prepare("Rent: 5"), Prepared::Expr(s) if s.trim() == "5"));
        assert!(matches!(prepare("2:30 pm"), Prepared::Expr(s) if s == "2:30 pm"));
    }
}
