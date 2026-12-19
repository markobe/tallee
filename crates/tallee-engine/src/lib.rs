//! Tallee's calculation engine.
//!
//! A pure library with no I/O: the app shells and the test CLI hand it text and a
//! context, and get one result per line back. The behavior it must have is written
//! down in `spec/spec.md` and pinned by the cases in `spec/cases/`.
//!
//! This is the bootstrap stub. Every line evaluates to [`LineResult::Error`] with
//! [`EvalError::NotImplemented`] until the engine is built, test first, against the
//! spec cases.

use std::fmt;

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

/// Settings that change how a line is read and how its result is shown.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Options {
    pub decimal_separator: DecimalSeparator,
    /// Decimal places shown in results.
    pub precision: u32,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            decimal_separator: DecimalSeparator::Point,
            precision: 2,
        }
    }
}

/// Why a line has no value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EvalError {
    /// The engine does not handle this input yet.
    NotImplemented,
}

impl fmt::Display for EvalError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            EvalError::NotImplemented => f.write_str("not implemented"),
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
    /// A value, already formatted for display (for example `2,500.5 km`).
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

/// Evaluate a single line on its own, with no sheet context.
pub fn evaluate_line(text: &str, _options: &Options) -> LineResult {
    if text.trim().is_empty() {
        return LineResult::Empty;
    }
    LineResult::Error(EvalError::NotImplemented)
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
    fn error_displays_as_error() {
        assert_eq!(
            LineResult::Error(EvalError::NotImplemented).display(),
            "error"
        );
    }
}
