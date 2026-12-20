//! Turns one line of text into tokens.

use crate::num::{self, Rat};
use num_bigint::BigInt;

#[derive(Debug, Clone, PartialEq)]
pub enum Tok {
    /// A number literal. `base` is set for 0x/0b/0o input. `sci` is 1 for `1e3`
    /// (shown back in e-notation) and 2 for `1.5e-3` (tiny results show as `3E-3`).
    Num {
        val: Rat,
        base: Option<u32>,
        sci: u8,
    },
    Word(String),
    /// Operators and punctuation: + - * / ^ ( ) % & | << >> = ! ;
    Op(&'static str),
    /// Symbols that act like unit words: $ € £ ¥ ₽ ° ″ ′ ² ³ and similar.
    Sym(char),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LexError;

fn is_word_start(c: char) -> bool {
    (c.is_alphabetic() || c == '_') && !is_super(c)
}

fn is_word_char(c: char) -> bool {
    (c.is_alphanumeric() || c == '_') && !is_super(c)
}

/// A run of superscript digits, with an optional ⁻ or ⁺ in front, starting at `i`:
/// (negative, value, index after the run).
fn superscript_exponent(cs: &[char], i: usize) -> Option<(bool, u32, usize)> {
    const DIGITS: &str = "⁰¹²³⁴⁵⁶⁷⁸⁹";
    let mut j = i;
    let neg = match cs.get(j) {
        Some('⁻') => {
            j += 1;
            true
        }
        Some('⁺') => {
            j += 1;
            false
        }
        _ => false,
    };
    let start = j;
    let mut n: u32 = 0;
    while let Some(d) = cs.get(j).and_then(|c| DIGITS.chars().position(|x| x == *c)) {
        n = n.checked_mul(10)?.checked_add(d as u32)?;
        j += 1;
    }
    (j > start).then_some((neg, n, j))
}

fn is_super(c: char) -> bool {
    matches!(
        c,
        '⁰' | '¹' | '²' | '³' | '⁴' | '⁵' | '⁶' | '⁷' | '⁸' | '⁹' | '⁻' | '⁺'
    )
}

/// Tokens of `src`, each with its char range.
/// `dec` is the decimal mark; the thousands mark is the other of `.`/`,`.
pub fn lex_spanned(src: &str, dec: char) -> Result<Vec<(Tok, usize, usize)>, LexError> {
    let group = if dec == '.' { ',' } else { '.' };
    let cs: Vec<char> = src.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    let digit_run = |from: usize| -> usize {
        let mut j = from;
        while j < cs.len() && cs[j].is_ascii_digit() {
            j += 1;
        }
        j - from
    };
    let mut ranges: Vec<(usize, usize)> = Vec::new();
    let mut tok_start = 0;
    while i < cs.len() {
        if out.len() > ranges.len() {
            ranges.push((tok_start, i));
        }
        let c = cs[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        tok_start = i;
        // a superscript exponent right after a number or `)` is a power: 10⁻³, (1+2)²
        let after_value = i > 0
            && !cs[i - 1].is_whitespace()
            && matches!(out.last(), Some(Tok::Num { .. }) | Some(Tok::Op(")")));
        if after_value && let Some((neg, n, j)) = superscript_exponent(&cs, i) {
            out.push(Tok::Op("^"));
            ranges.push((i, i));
            if neg {
                out.push(Tok::Op("-"));
                ranges.push((i, i));
            }
            out.push(Tok::Num {
                val: Rat::from_integer(BigInt::from(n)),
                base: None,
                sci: 0,
            });
            i = j;
            continue;
        }
        // `2x10^3`: x between a number and digits is the multiply word
        if c == 'x'
            && matches!(out.last(), Some(Tok::Num { .. }))
            && cs.get(i + 1).is_some_and(|d| d.is_ascii_digit())
        {
            out.push(Tok::Word("x".into()));
            i += 1;
            continue;
        }
        let starts_num =
            c.is_ascii_digit() || (c == dec && cs.get(i + 1).is_some_and(|d| d.is_ascii_digit()));
        if starts_num {
            // based literals
            if c == '0' && i + 2 < cs.len() + 1 {
                let radix = match cs.get(i + 1) {
                    Some('x') | Some('X') => 16,
                    Some('b') | Some('B') => 2,
                    Some('o') | Some('O') => 8,
                    _ => 0,
                };
                if radix != 0 {
                    let mut j = i + 2;
                    while j < cs.len() && cs[j].is_digit(radix) {
                        j += 1;
                    }
                    if j > i + 2 && !cs.get(j).is_some_and(|d| d.is_alphanumeric()) {
                        let s: String = cs[i + 2..j].iter().collect();
                        let v = BigInt::parse_bytes(s.as_bytes(), radix).ok_or(LexError)?;
                        out.push(Tok::Num {
                            val: Rat::from_integer(v),
                            base: Some(radix),
                            sci: 0,
                        });
                        i = j;
                        continue;
                    }
                }
            }
            let mut text = String::new();
            let mut j = i;
            while j < cs.len() && cs[j].is_ascii_digit() {
                text.push(cs[j]);
                j += 1;
            }
            // thousands groups: group mark or space followed by exactly 3 digits
            loop {
                if j < cs.len() && (cs[j] == group || cs[j] == ' ') && !text.is_empty() {
                    let n = digit_run(j + 1);
                    if n == 3 {
                        text.extend(&cs[j + 1..j + 4]);
                        j += 4;
                        continue;
                    }
                    if cs[j] == group && n > 0 {
                        return Err(LexError);
                    }
                }
                break;
            }
            if j < cs.len() && cs[j] == dec && cs.get(j + 1).is_some_and(|d| d.is_ascii_digit()) {
                text.push('.');
                j += 1;
                while j < cs.len() && cs[j].is_ascii_digit() {
                    text.push(cs[j]);
                    j += 1;
                }
            }
            let mut sci = 0u8;
            if j < cs.len() && (cs[j] == 'e' || cs[j] == 'E') {
                let mut k = j + 1;
                if k < cs.len() && (cs[k] == '-' || cs[k] == '+') {
                    k += 1;
                }
                let n = digit_run(k);
                if n > 0 && !cs.get(k + n).is_some_and(|d| d.is_alphabetic()) {
                    let exp: String = cs[j + 1..k + n].iter().collect();
                    sci = if text.contains('.') { 2 } else { 1 };
                    text.push('e');
                    text.push_str(exp.trim_start_matches('+'));
                    j = k + n;
                }
            }
            if text.starts_with('.') {
                text.insert(0, '0');
            }
            out.push(Tok::Num {
                val: num::parse(&text),
                base: None,
                sci,
            });
            i = j;
            continue;
        }
        if is_word_start(c) {
            let mut j = i;
            while j < cs.len() && is_word_char(cs[j]) {
                j += 1;
            }
            out.push(Tok::Word(cs[i..j].iter().collect()));
            i = j;
            continue;
        }
        let two: String = cs[i..(i + 2).min(cs.len())].iter().collect();
        if two == "<<" || two == ">>" {
            out.push(Tok::Op(if two == "<<" { "<<" } else { ">>" }));
            i += 2;
            continue;
        }
        // `//` is floor division, the same as `div`
        if two == "//" {
            out.push(Tok::Word("div".into()));
            i += 2;
            continue;
        }
        let op = match c {
            '+' => Some("+"),
            '-' | '−' | '–' => Some("-"),
            '*' | '×' | '·' => Some("*"),
            '/' | '÷' => Some("/"),
            '^' => Some("^"),
            '(' => Some("("),
            ')' => Some(")"),
            '%' => Some("%"),
            '&' => Some("&"),
            '|' => Some("|"),
            '=' => Some("="),
            '!' => Some("!"),
            ';' => Some(";"),
            ':' => Some(":"),
            _ => None,
        };
        if let Some(op) = op {
            out.push(Tok::Op(op));
            i += 1;
            continue;
        }
        if c == ',' || c == '.' {
            return Err(LexError);
        }
        out.push(Tok::Sym(c));
        i += 1;
    }
    if out.len() > ranges.len() {
        ranges.push((tok_start, i));
    }
    Ok(out
        .into_iter()
        .zip(ranges)
        .map(|(t, (a, b))| (t, a, b))
        .collect())
}
