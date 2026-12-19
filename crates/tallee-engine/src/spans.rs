//! Syntax colouring: what each stretch of a line is (spec: "Engine API", spans).

use crate::lexer::Tok;
use crate::parser::{FUNCS, KEYWORDS, zone_offset};
use crate::units::table;
use crate::{Span, SpanKind};

const OPERATOR_WORDS: &[&str] = &[
    "plus",
    "and",
    "with",
    "minus",
    "subtract",
    "without",
    "times",
    "x",
    "mul",
    "multiplied",
    "by",
    "divide",
    "divided",
    "mod",
    "div",
    "modulo",
    "xor",
    "in",
    "into",
    "as",
    "to",
    "of",
    "on",
    "off",
    "what",
    "is",
];
const SCALE_WORDS: &[&str] = &["k", "M", "thousand", "million", "billion", "bn", "trillion"];
const UNIT_WORDS: &[&str] = &["sq", "square", "cu", "cubic", "cb", "sqm", "cbm", "kph"];
const KEYWORD_WORDS: &[&str] = &[
    "am",
    "pm",
    "hex",
    "hexadecimal",
    "binary",
    "bin",
    "octal",
    "oct",
    "sci",
    "scientific",
    "decimal",
    "dec",
];

/// Classify lexed tokens; `is_var` says whether a word is a sheet variable.
pub fn classify(
    toks: &[(Tok, usize, usize)],
    is_var: &dyn Fn(&str) -> bool,
) -> Vec<(usize, usize, SpanKind)> {
    let t = table();
    let mut out = Vec::with_capacity(toks.len());
    for (k, (tok, a, b)) in toks.iter().enumerate() {
        let prev = k.checked_sub(1).map(|p| &toks[p].0);
        let next_is_assign = matches!(toks.get(k + 1), Some((Tok::Op("="), _, _)));
        let kind = match tok {
            Tok::Num { .. } => SpanKind::Number,
            Tok::Op(_) => SpanKind::Operator,
            Tok::Sym('π') => SpanKind::Constant,
            Tok::Sym(c) => match t.lookup(&c.to_string()) {
                Some(u) if t.units[u].code.is_some() => SpanKind::Currency,
                _ => SpanKind::Unit,
            },
            Tok::Word(w) => {
                let l = w.to_lowercase();
                let after_num = matches!(prev, Some(Tok::Num { .. }));
                let after_as = matches!(prev, Some(Tok::Word(p)) if p.eq_ignore_ascii_case("as"));
                if (k == 0 && next_is_assign) || (is_var(w) && !after_num) {
                    SpanKind::Variable
                } else if after_num && SCALE_WORDS.contains(&w.as_str()) {
                    SpanKind::Number
                } else if (l == "a" && after_as) || OPERATOR_WORDS.contains(&l.as_str()) {
                    SpanKind::Operator
                } else if FUNCS.contains(&l.as_str()) {
                    SpanKind::Function
                } else if l == "pi" || l == "e" {
                    SpanKind::Constant
                } else if KEYWORDS.contains(&l.as_str())
                    || KEYWORD_WORDS.contains(&l.as_str())
                    || zone_offset(&l).is_some()
                {
                    SpanKind::Keyword
                } else if let Some(u) = t.lookup(w) {
                    if t.units[u].code.is_some() {
                        SpanKind::Currency
                    } else {
                        SpanKind::Unit
                    }
                } else if UNIT_WORDS.contains(&l.as_str())
                    || t.units
                        .iter()
                        .any(|u| u.names.iter().any(|n| n.split(' ').any(|p| p == l)))
                {
                    SpanKind::Unit
                } else if zone_word(&l) {
                    SpanKind::Keyword
                } else {
                    SpanKind::Unknown
                }
            }
        };
        out.push((*a, *b, kind));
    }
    out
}

/// A word of a multi-word place name (`New York`).
fn zone_word(l: &str) -> bool {
    crate::parser::ZONES
        .iter()
        .any(|(n, _)| n.split(' ').any(|p| p == l))
}

/// Turn char ranges into UTF-16 spans, sorted by start.
pub fn to_utf16(line: &str, mut ranges: Vec<(usize, usize, SpanKind)>) -> Vec<Span> {
    let mut offs = Vec::with_capacity(line.len() + 1);
    let mut acc = 0u32;
    for c in line.chars() {
        offs.push(acc);
        acc += c.len_utf16() as u32;
    }
    offs.push(acc);
    ranges.sort_by_key(|r| r.0);
    ranges
        .into_iter()
        .filter(|(a, b, _)| a < b && *b < offs.len())
        .map(|(a, b, kind)| Span {
            start: offs[a],
            end: offs[b],
            kind,
        })
        .collect()
}
