//! Tallee's calculation engine.
//!
//! A pure library with no I/O: the app shells and the test CLI hand it text and
//! options, and get one result per line back. The behavior it must have is written
//! down in `spec/spec.md` and pinned by the cases in `spec/cases/`.

mod eval;
mod lexer;
mod num;
mod parser;
mod spans;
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
pub const API_VERSION: u32 = 4;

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
    /// What `%` means when a value follows it.
    pub percent_meaning: PercentMeaning,
    /// How numbers are shown: as typed, or as powers of ten.
    pub number_format: NumberFormat,
}

/// What `%` means when a value follows it (spec: "Additions").
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "lowercase"))]
pub enum PercentMeaning {
    /// Always a percentage, as in Numi: `10 % 3` is 10% times 3.
    #[default]
    Percent,
    /// Python-style modulo before a value: `10 % 3` is 1.
    Modulo,
}

/// How result numbers are shown (spec: "Number formatting").
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "lowercase"))]
pub enum NumberFormat {
    /// Plain decimals, with units keeping their SI prefixes.
    #[default]
    Auto,
    /// Mantissa from 1 to under 10 times a power of ten: `6.4 × 10¹⁰`.
    Scientific,
    /// Exponents in multiples of 3: `64 × 10⁹`.
    Engineering,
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
            percent_meaning: PercentMeaning::Percent,
            number_format: NumberFormat::Auto,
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
    Header(Vec<(usize, usize, SpanKind)>),
    Comment(Vec<(usize, usize, SpanKind)>),
    /// The expression text, with the same char positions as the line: labels,
    /// quoted text and comments are blanked out. Plus the spans for those parts.
    Expr(String, Vec<(usize, usize, SpanKind)>),
}

/// Find headers, comments, quoted text and labels (spec: "Line types").
fn prepare(text: &str) -> Prepared {
    let cs: Vec<char> = text.chars().collect();
    let first = cs.iter().position(|c| !c.is_whitespace());
    let Some(first) = first else {
        return Prepared::Empty;
    };
    let last = cs.iter().rposition(|c| !c.is_whitespace()).unwrap() + 1;
    let starts = |p: &str| cs[first..].iter().collect::<String>().starts_with(p);
    if starts("#") {
        return Prepared::Header(vec![(first, last, SpanKind::Header)]);
    }
    if starts("//") {
        return Prepared::Comment(vec![(first, last, SpanKind::Comment)]);
    }
    let mut out = cs.clone();
    let mut spans = Vec::new();
    // quoted text
    let mut i = 0;
    let mut end = cs.len();
    while i < end {
        let c = cs[i];
        if c == '"' || c == '“' || c == '”' {
            let close = (i + 1..cs.len()).find(|&k| matches!(cs[k], '"' | '“' | '”'));
            let stop = close.map_or(cs.len(), |k| k + 1);
            for o in out.iter_mut().take(stop).skip(i) {
                *o = ' ';
            }
            spans.push((i, stop.min(last), SpanKind::Quoted));
            i = stop;
            continue;
        }
        if c == '/' && cs.get(i + 1) == Some(&'/') {
            for o in out.iter_mut().skip(i) {
                *o = ' ';
            }
            spans.push((i, last, SpanKind::Comment));
            end = i;
            break;
        }
        i += 1;
    }
    // label: text before a ':' that is not followed by a digit (2:30 is a time)
    if let Some(k) = (0..end).find(|&k| out[k] == ':') {
        if !out.get(k + 1).is_some_and(|c| c.is_ascii_digit()) {
            for o in out.iter_mut().take(k + 1) {
                *o = ' ';
            }
            spans.push((first, k + 1, SpanKind::Label));
        }
    }
    Prepared::Expr(out.into_iter().collect(), spans)
}

struct Sheet {
    vars: HashMap<String, Val>,
    prev: Option<Val>,
    block: Vec<Val>,
}

fn eval_one(text: &str, options: &Options, sheet: &mut Sheet) -> LineResult {
    let (src, mut ranges) = match prepare(text) {
        Prepared::Empty => {
            sheet.block.clear();
            return LineResult::of_kind(LineKind::Empty);
        }
        Prepared::Header(r) => {
            return LineResult {
                spans: spans::to_utf16(text, r),
                ..LineResult::of_kind(LineKind::Header)
            };
        }
        Prepared::Comment(r) => {
            return LineResult {
                spans: spans::to_utf16(text, r),
                ..LineResult::of_kind(LineKind::Comment)
            };
        }
        Prepared::Expr(s, r) => (s, r),
    };
    let with_spans = |r: LineResult, ranges: Vec<(usize, usize, SpanKind)>| LineResult {
        spans: spans::to_utf16(text, ranges),
        ..r
    };
    let Ok(spanned) = lexer::lex_spanned(&src, options.decimal_separator.mark()) else {
        return with_spans(LineResult::error(EvalError::Syntax), ranges);
    };
    let toks: Vec<lexer::Tok> = spanned.iter().map(|(t, _, _)| t.clone()).collect();
    {
        let vars = &sheet.vars;
        let is_var = |n: &str| vars.contains_key(n);
        ranges.extend(spans::classify(&spanned, &is_var));
    }
    if toks.is_empty() {
        return with_spans(LineResult::of_kind(LineKind::Empty), ranges);
    }
    let vars = &sheet.vars;
    let has_var = |n: &str| vars.contains_key(n);
    let mut p = parser::Parser::new(&toks, &has_var)
        .with_modulo(options.percent_meaning == PercentMeaning::Modulo);
    let Ok(expr) = p.parse_line() else {
        return with_spans(LineResult::error(EvalError::Syntax), ranges);
    };
    let env = Env {
        vars: &sheet.vars,
        prev: sheet.prev.as_ref(),
        block: &sheet.block,
        now: options.now,
        local_offset: options.utc_offset_minutes,
    };
    let Ok(val) = eval::eval(&expr, &env) else {
        return with_spans(LineResult::error(EvalError::Math), ranges);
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
    let mark = options.decimal_separator.mark();
    let f = Fmt {
        precision: options.precision,
        dec: mark,
        group: options
            .group_thousands
            .then_some(if mark == '.' { ',' } else { '.' }),
        number_format: options.number_format,
    };
    let shown = eval::format(&val, &f);
    let value = raw_value(&val, options);
    sheet.prev = Some(val.clone());
    // aggregate lines don't feed later sums (spec: "Sheet context")
    let aggregate = matches!(
        expr,
        parser::Expr::Keyword("sum" | "total" | "average" | "avg")
    );
    if !aggregate {
        sheet.block.push(val);
    }
    with_spans(
        LineResult {
            display: shown,
            value: Some(value),
            ..LineResult::of_kind(LineKind::Value)
        },
        ranges,
    )
}

fn raw_value(v: &Val, options: &Options) -> Value {
    let (kind, number, unit, unix) = eval::raw(v, options.now);
    Value {
        kind: match kind {
            eval::RawKind::Number => ValueKind::Number,
            eval::RawKind::Percent => ValueKind::Percent,
            eval::RawKind::Date => ValueKind::Date,
            eval::RawKind::DateTime => ValueKind::DateTime,
            eval::RawKind::Time => ValueKind::Time,
        },
        number,
        unit,
        unix,
    }
}

/// Start of an evaluation: reset per-sheet settings and install the rates.
fn begin(options: &Options) {
    eval::set_css(None, None);
    eval::set_rates(options.rates.as_ref().map(|r| &r.per_usd));
}

/// Evaluate a single line on its own, with no sheet context.
pub fn evaluate_line(text: &str, options: &Options) -> LineResult {
    begin(options);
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
    begin(options);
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
        assert!(matches!(prepare("Rent: 5"), Prepared::Expr(s, _) if s.trim() == "5"));
        assert!(matches!(prepare("2:30 pm"), Prepared::Expr(s, _) if s == "2:30 pm"));
    }
}
