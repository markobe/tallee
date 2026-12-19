//! Recursive-descent parser: tokens to an expression tree.

use crate::lexer::Tok;
use crate::num::Rat;
use crate::units::{UnitExpr, table};

#[derive(Debug, Clone, PartialEq)]
pub enum Target {
    Unit(UnitExpr),
    Base(u32),
    Sci,
    Decimal,
    Zone(String),
    Percent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PctOp {
    Of,
    On,
    Off,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Expr {
    Num {
        val: Rat,
        base: Option<u32>,
        sci: u8,
    },
    /// Value with a unit attached (`5 km`, `$30`).
    WithUnit(Box<Expr>, UnitExpr),
    Percent(Box<Expr>),
    Neg(Box<Expr>),
    Bin(&'static str, Box<Expr>, Box<Expr>),
    Call(String, Vec<Expr>),
    Fact(Box<Expr>),
    Convert(Box<Expr>, Target),
    /// `X% of Y`, `X% on Y`, `X% off Y`
    PctApply(PctOp, Box<Expr>, Box<Expr>),
    /// `X as a % of Y` etc.
    AsPct(PctOp, Box<Expr>, Box<Expr>),
    /// `X% of what is Y` etc.
    PctWhat(PctOp, Box<Expr>, Box<Expr>),
    Var(String),
    Assign(String, Box<Expr>),
    Const(&'static str),
    Keyword(&'static str),
    /// `New York time`, `time in Tokyo`
    ZoneTime(String),
    /// Clock time like 2:30 pm, minutes after midnight, with an optional zone.
    Clock(i64, Option<String>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParseError;

type PResult<T> = Result<T, ParseError>;

pub const FUNCS: &[&str] = &[
    "sqrt",
    "cbrt",
    "root",
    "ln",
    "log",
    "round",
    "ceil",
    "floor",
    "abs",
    "fact",
    "factorial",
    "sin",
    "cos",
    "tan",
    "arcsin",
    "arccos",
    "arctan",
    "asin",
    "acos",
    "atan",
    "sinh",
    "cosh",
    "tanh",
    "fromunix",
];

pub const KEYWORDS: &[&str] = &[
    "today",
    "tomorrow",
    "yesterday",
    "now",
    "time",
    "prev",
    "sum",
    "total",
    "average",
    "avg",
];

/// A time zone: a fixed offset (abbreviations like PST) or a place that follows
/// daylight saving through the built-in IANA database (spec: "Dates and time").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Zone {
    /// Minutes east of UTC.
    Fixed(i64),
    Place(chrono_tz::Tz),
}

/// Zone abbreviations, always the same offset (minutes east of UTC).
const FIXED_ZONES: &[(&str, i64)] = &[
    ("utc", 0),
    ("gmt", 0),
    ("pst", -480),
    ("pdt", -420),
    ("mst", -420),
    ("mdt", -360),
    ("cst", -360),
    ("cdt", -300),
    ("est", -300),
    ("edt", -240),
    ("bst", 60),
    ("cet", 60),
    ("cest", 120),
    ("eet", 120),
    ("eest", 180),
    ("hkt", 480),
    ("jst", 540),
    ("ist", 330),
    ("aest", 600),
    ("aedt", 660),
    ("msk", 180),
];

/// Places and their IANA zones.
pub const PLACES: &[(&str, chrono_tz::Tz)] = &[
    ("london", chrono_tz::Europe::London),
    ("lisbon", chrono_tz::Europe::Lisbon),
    ("dublin", chrono_tz::Europe::Dublin),
    ("paris", chrono_tz::Europe::Paris),
    ("berlin", chrono_tz::Europe::Berlin),
    ("madrid", chrono_tz::Europe::Madrid),
    ("rome", chrono_tz::Europe::Rome),
    ("vienna", chrono_tz::Europe::Vienna),
    ("belgrade", chrono_tz::Europe::Belgrade),
    ("zagreb", chrono_tz::Europe::Zagreb),
    ("ljubljana", chrono_tz::Europe::Ljubljana),
    ("amsterdam", chrono_tz::Europe::Amsterdam),
    ("stockholm", chrono_tz::Europe::Stockholm),
    ("warsaw", chrono_tz::Europe::Warsaw),
    ("prague", chrono_tz::Europe::Prague),
    ("athens", chrono_tz::Europe::Athens),
    ("kyiv", chrono_tz::Europe::Kyiv),
    ("moscow", chrono_tz::Europe::Moscow),
    ("istanbul", chrono_tz::Europe::Istanbul),
    ("dubai", chrono_tz::Asia::Dubai),
    ("delhi", chrono_tz::Asia::Kolkata),
    ("mumbai", chrono_tz::Asia::Kolkata),
    ("bangkok", chrono_tz::Asia::Bangkok),
    ("singapore", chrono_tz::Asia::Singapore),
    ("hong kong", chrono_tz::Asia::Hong_Kong),
    ("beijing", chrono_tz::Asia::Shanghai),
    ("shanghai", chrono_tz::Asia::Shanghai),
    ("tokyo", chrono_tz::Asia::Tokyo),
    ("seoul", chrono_tz::Asia::Seoul),
    ("sydney", chrono_tz::Australia::Sydney),
    ("auckland", chrono_tz::Pacific::Auckland),
    ("new york", chrono_tz::America::New_York),
    ("boston", chrono_tz::America::New_York),
    ("toronto", chrono_tz::America::Toronto),
    ("chicago", chrono_tz::America::Chicago),
    ("denver", chrono_tz::America::Denver),
    ("los angeles", chrono_tz::America::Los_Angeles),
    ("san francisco", chrono_tz::America::Los_Angeles),
    ("seattle", chrono_tz::America::Los_Angeles),
    ("vancouver", chrono_tz::America::Vancouver),
    ("sao paulo", chrono_tz::America::Sao_Paulo),
];

/// Every zone name the parser knows, for colouring multi-word places.
pub fn zone_names() -> impl Iterator<Item = &'static str> {
    FIXED_ZONES
        .iter()
        .map(|(n, _)| *n)
        .chain(PLACES.iter().map(|(n, _)| *n))
}

pub fn zone(name: &str) -> Option<Zone> {
    let l = name.to_lowercase();
    if let Some((_, o)) = FIXED_ZONES.iter().find(|(n, _)| *n == l) {
        return Some(Zone::Fixed(*o));
    }
    PLACES
        .iter()
        .find(|(n, _)| *n == l)
        .map(|(_, z)| Zone::Place(*z))
}

impl Zone {
    /// Offset from UTC in minutes at the instant `unix` (seconds).
    pub fn offset_at(self, unix: i64) -> i64 {
        use chrono::{Offset, TimeZone};
        match self {
            Zone::Fixed(o) => o,
            Zone::Place(tz) => {
                tz.offset_from_utc_datetime(
                    &chrono::DateTime::from_timestamp(unix, 0)
                        .unwrap_or_default()
                        .naive_utc(),
                )
                .fix()
                .local_minus_utc() as i64
                    / 60
            }
        }
    }
}

pub struct Parser<'a> {
    toks: &'a [Tok],
    pos: usize,
    vars: &'a dyn Fn(&str) -> bool,
    modulo: bool,
}

fn lw(t: Option<&Tok>) -> Option<String> {
    match t {
        Some(Tok::Word(w)) => Some(w.to_lowercase()),
        _ => None,
    }
}

impl<'a> Parser<'a> {
    pub fn new(toks: &'a [Tok], vars: &'a dyn Fn(&str) -> bool) -> Self {
        Parser {
            toks,
            pos: 0,
            vars,
            modulo: false,
        }
    }

    /// Read `%` before a value as modulo (spec: "Additions").
    pub fn with_modulo(mut self, on: bool) -> Self {
        self.modulo = on;
        self
    }

    /// `%` at the current position is modulo: the setting is on and a value follows.
    fn is_modulo(&self) -> bool {
        if !self.modulo || !self.is_op("%") {
            return false;
        }
        let value_at = |n: usize| match self.peek_at(n) {
            Some(Tok::Num { .. } | Tok::Op("(") | Tok::Sym(_)) => true,
            Some(Tok::Word(w)) => {
                let l = w.to_lowercase();
                FUNCS.contains(&l.as_str())
                    || KEYWORDS.contains(&l.as_str())
                    || l == "pi"
                    || l == "e"
                    || (self.vars)(w)
            }
            _ => false,
        };
        value_at(1) || (self.is_op_at(1, "-") && value_at(2))
    }

    fn peek(&self) -> Option<&Tok> {
        self.toks.get(self.pos)
    }
    fn peek_at(&self, n: usize) -> Option<&Tok> {
        self.toks.get(self.pos + n)
    }
    fn word_at(&self, n: usize) -> Option<String> {
        lw(self.peek_at(n))
    }
    fn is_op(&self, op: &str) -> bool {
        matches!(self.peek(), Some(Tok::Op(o)) if *o == op)
    }
    fn is_op_at(&self, n: usize, op: &str) -> bool {
        matches!(self.peek_at(n), Some(Tok::Op(o)) if *o == op)
    }
    fn is_word(&self, w: &str) -> bool {
        self.word_at(0).as_deref() == Some(w)
    }
    fn eat_op(&mut self, op: &str) -> bool {
        if self.is_op(op) {
            self.pos += 1;
            true
        } else {
            false
        }
    }
    fn eat_word(&mut self, w: &str) -> bool {
        if self.is_word(w) {
            self.pos += 1;
            true
        } else {
            false
        }
    }
    fn at_end_n(&self, n: usize) -> bool {
        self.pos + n >= self.toks.len()
    }
    fn at_end(&self) -> bool {
        self.pos >= self.toks.len()
    }

    /// Parse a whole line. Trailing tokens that do not continue the expression are ignored.
    pub fn parse_line(&mut self) -> PResult<Expr> {
        // assignment
        if let (Some(Tok::Word(name)), true) = (self.peek().cloned(), self.is_op_at(1, "=")) {
            if valid_var_name(&name) {
                self.pos += 2;
                let e = self.parse_convert()?;
                return Ok(Expr::Assign(name, Box::new(e)));
            }
        }
        let e = self.parse_convert()?;
        // trailing operators and unknown words are ignored; unbalanced ')' is an error
        if self.toks[self.pos..]
            .iter()
            .any(|t| matches!(t, Tok::Op("(") | Tok::Op(")")))
        {
            return Err(ParseError);
        }
        Ok(e)
    }

    fn is_convert_word(&self) -> bool {
        matches!(
            self.word_at(0).as_deref(),
            Some("in" | "into" | "to" | "as")
        ) && !(self.is_word("as")
            && (self.word_at(1).as_deref() == Some("a") || self.is_op_at(1, "%")))
    }

    fn parse_convert(&mut self) -> PResult<Expr> {
        let mut e = self.parse_pct()?;
        while self.is_convert_word() {
            self.pos += 1;
            let t = self.parse_target()?;
            e = Expr::Convert(Box::new(e), t);
        }
        Ok(e)
    }

    fn parse_target(&mut self) -> PResult<Target> {
        if let Some(w) = self.word_at(0) {
            let t = match w.as_str() {
                "hex" | "hexadecimal" => Some(Target::Base(16)),
                "binary" | "bin" => Some(Target::Base(2)),
                "octal" | "oct" => Some(Target::Base(8)),
                "sci" | "scientific" => Some(Target::Sci),
                "decimal" | "dec" => Some(Target::Decimal),
                _ => None,
            };
            if let Some(t) = t {
                self.pos += 1;
                return Ok(t);
            }
            if let Some(z) = self.try_zone() {
                return Ok(Target::Zone(z));
            }
        }
        if self.is_op("%") {
            self.pos += 1;
            return Ok(Target::Percent);
        }
        // `1/s`
        if matches!(self.peek(), Some(Tok::Num { val, .. }) if *val == crate::num::int(1))
            && self.is_op_at(1, "/")
        {
            self.pos += 2;
            let u = self.parse_unit_atom().ok_or(ParseError)?;
            return Ok(Target::Unit(u.pow(-1)));
        }
        let u = self.parse_unit_expr().ok_or(ParseError)?;
        Ok(Target::Unit(u))
    }

    fn try_zone(&mut self) -> Option<String> {
        for len in [2usize, 1] {
            let mut parts = Vec::new();
            for k in 0..len {
                match self.peek_at(k) {
                    Some(Tok::Word(w)) => parts.push(w.clone()),
                    _ => break,
                }
            }
            if parts.len() == len {
                let name = parts.join(" ");
                if zone(&name).is_some() {
                    self.pos += len;
                    return Some(name);
                }
            }
        }
        None
    }

    fn pct_op_word(&self, n: usize) -> Option<PctOp> {
        match self.word_at(n).as_deref() {
            Some("of") => Some(PctOp::Of),
            Some("on") => Some(PctOp::On),
            Some("off") => Some(PctOp::Off),
            _ => None,
        }
    }

    fn parse_pct(&mut self) -> PResult<Expr> {
        let left = self.parse_bitor()?;
        // X as a % of Y / X as % of Y
        if self.is_word("as") {
            let mut k = 1;
            if self.word_at(k).as_deref() == Some("a") {
                k += 1;
            }
            if self.is_op_at(k, "%") {
                if let Some(op) = self.pct_op_word(k + 1) {
                    self.pos += k + 2;
                    let right = self.parse_bitor()?;
                    return Ok(Expr::AsPct(op, Box::new(left), Box::new(right)));
                }
            }
        }
        if let Some(op) = self.pct_op_word(0) {
            if is_percent(&left) {
                self.pos += 1;
                if self.is_word("what") && self.word_at(1).as_deref() == Some("is") {
                    self.pos += 2;
                    let right = self.parse_bitor()?;
                    return Ok(Expr::PctWhat(op, Box::new(left), Box::new(right)));
                }
                let right = self.parse_pct()?;
                return Ok(Expr::PctApply(op, Box::new(left), Box::new(right)));
            }
        }
        Ok(left)
    }

    fn parse_bitor(&mut self) -> PResult<Expr> {
        let mut l = self.parse_bitand()?;
        loop {
            let op = if self.is_op("|") {
                "|"
            } else if self.is_word("xor") {
                "xor"
            } else {
                break;
            };
            self.pos += 1;
            let Some(r) = self.rhs(Self::parse_bitand)? else {
                break;
            };
            l = Expr::Bin(op, Box::new(l), Box::new(r));
        }
        Ok(l)
    }

    fn parse_bitand(&mut self) -> PResult<Expr> {
        let mut l = self.parse_shift()?;
        while self.is_op("&") {
            self.pos += 1;
            let Some(r) = self.rhs(Self::parse_shift)? else {
                break;
            };
            l = Expr::Bin("&", Box::new(l), Box::new(r));
        }
        Ok(l)
    }

    fn parse_shift(&mut self) -> PResult<Expr> {
        let mut l = self.parse_add()?;
        loop {
            let op = if self.is_op("<<") {
                "<<"
            } else if self.is_op(">>") {
                ">>"
            } else {
                break;
            };
            self.pos += 1;
            let Some(r) = self.rhs(Self::parse_add)? else {
                break;
            };
            l = Expr::Bin(op, Box::new(l), Box::new(r));
        }
        Ok(l)
    }

    /// Parse a right operand; at the end of the line a dangling operator is ignored.
    fn rhs(&mut self, f: fn(&mut Self) -> PResult<Expr>) -> PResult<Option<Expr>> {
        if self.at_end() {
            return Ok(None);
        }
        f(self).map(Some)
    }

    fn add_op(&self) -> Option<(&'static str, usize)> {
        if self.is_op("+") {
            return Some(("+", 1));
        }
        if self.is_op("-") {
            return Some(("-", 1));
        }
        match self.word_at(0).as_deref() {
            Some("plus" | "and" | "with") => Some(("+", 1)),
            Some("minus" | "subtract" | "without") => Some(("-", 1)),
            _ => None,
        }
    }

    fn parse_add(&mut self) -> PResult<Expr> {
        let mut l = self.parse_mul()?;
        while let Some((op, n)) = self.add_op() {
            self.pos += n;
            let Some(r) = self.rhs(Self::parse_mul)? else {
                break;
            };
            l = Expr::Bin(op, Box::new(l), Box::new(r));
        }
        Ok(l)
    }

    fn mul_op(&self) -> Option<(&'static str, usize)> {
        if self.is_op("*") {
            return Some(("*", 1));
        }
        if self.is_op("/") {
            return Some(("/", 1));
        }
        match self.word_at(0).as_deref() {
            Some("x" | "times" | "mul") => Some(("*", 1)),
            Some("multiplied") if self.word_at(1).as_deref() == Some("by") => Some(("*", 2)),
            Some("divide" | "divided") if self.word_at(1).as_deref() == Some("by") => {
                Some(("/", 2))
            }
            Some("divide") => Some(("/", 1)),
            Some("mod" | "modulo") => Some(("mod", 1)),
            Some("div") => Some(("div", 1)),
            _ if self.is_modulo() => Some(("pymod", 1)),
            _ => None,
        }
    }

    fn parse_mul(&mut self) -> PResult<Expr> {
        let mut l = self.parse_unary()?;
        loop {
            if let Some((op, n)) = self.mul_op() {
                self.pos += n;
                let Some(r) = self.rhs(Self::parse_unary)? else {
                    break;
                };
                l = Expr::Bin(op, Box::new(l), Box::new(r));
            } else if self.is_op("(") {
                // implicit multiplication: 6 (3), (2)(3), 2(3+1)
                let r = self.parse_unary()?;
                l = Expr::Bin("*", Box::new(l), Box::new(r));
            } else {
                break;
            }
        }
        Ok(l)
    }

    fn parse_unary(&mut self) -> PResult<Expr> {
        let e = self.parse_signed()?;
        self.parse_pow_tail(e)
    }

    /// Unary minus binds tighter than power, as in the reference: -2^2 = 4.
    fn parse_signed(&mut self) -> PResult<Expr> {
        if self.eat_op("-") {
            let e = self.parse_signed()?;
            return Ok(Expr::Neg(Box::new(e)));
        }
        if self.eat_op("+") {
            return self.parse_signed();
        }
        self.parse_postfix()
    }

    /// Power is left-associative, as in the reference: 2^3^2 = 64.
    fn parse_pow_tail(&mut self, mut e: Expr) -> PResult<Expr> {
        while self.is_op("^") {
            self.pos += 1;
            if self.at_end() {
                break;
            }
            let r = if self.eat_op("-") {
                Expr::Neg(Box::new(self.parse_postfix()?))
            } else {
                self.parse_postfix()?
            };
            e = Expr::Bin("^", Box::new(e), Box::new(r));
        }
        Ok(e)
    }

    fn parse_postfix(&mut self) -> PResult<Expr> {
        let mut e = self.parse_primary()?;
        loop {
            if self.is_op("%") && !self.is_modulo() {
                // `%` followed by of/on/off/what or end or an operator is a percent
                self.pos += 1;
                e = Expr::Percent(Box::new(e));
            } else if self.is_op("!") {
                self.pos += 1;
                e = Expr::Fact(Box::new(e));
            } else {
                break;
            }
        }
        Ok(e)
    }

    fn parse_primary(&mut self) -> PResult<Expr> {
        let tok = self.peek().cloned().ok_or(ParseError)?;
        match tok {
            Tok::Num { .. }
                if self.is_op_at(1, ":") && matches!(self.peek_at(2), Some(Tok::Num { .. })) =>
            {
                self.parse_clock()
            }
            Tok::Num { .. } if matches!(self.word_at(1).as_deref(), Some("am" | "pm")) => {
                self.parse_clock()
            }
            Tok::Num { .. } => self.parse_quantity(None),
            Tok::Op("(") => {
                self.pos += 1;
                let e = self.parse_convert()?;
                if !self.eat_op(")") {
                    return Err(ParseError);
                }
                self.parse_unit_suffix(e)
            }
            Tok::Sym(c) => {
                // currency symbol before a number: $30, €12, $2k, $30 CAD
                if let Some(u) = table().lookup(&c.to_string()) {
                    if table().units[u].code.is_some() {
                        self.pos += 1;
                        if matches!(self.peek(), Some(Tok::Num { .. }) | Some(Tok::Op("("))) {
                            return self.parse_quantity(Some(UnitExpr::one(u)));
                        }
                        return Err(ParseError);
                    }
                }
                if c == 'π' {
                    self.pos += 1;
                    return Ok(Expr::Const("pi"));
                }
                Err(ParseError)
            }
            Tok::Word(w) => self.parse_word(w),
            _ => Err(ParseError),
        }
    }

    fn parse_clock(&mut self) -> PResult<Expr> {
        let Some(Tok::Num { val: h, .. }) = self.peek().cloned() else {
            return Err(ParseError);
        };
        self.pos += 1;
        let mut m = crate::num::int(0);
        if self.eat_op(":") {
            let Some(Tok::Num { val, .. }) = self.peek().cloned() else {
                return Err(ParseError);
            };
            m = val;
            self.pos += 1;
        }
        let h = h
            .to_integer()
            .to_string()
            .parse::<i64>()
            .map_err(|_| ParseError)?;
        let m = m
            .to_integer()
            .to_string()
            .parse::<i64>()
            .map_err(|_| ParseError)?;
        let mut h = h;
        if self.eat_word("pm") {
            if h < 12 {
                h += 12;
            }
        } else if self.eat_word("am") && h == 12 {
            h = 0;
        }
        if h > 23 || m > 59 {
            return Err(ParseError);
        }
        let zone = self.try_zone();
        Ok(Expr::Clock(h * 60 + m, zone))
    }

    fn parse_word(&mut self, w: String) -> PResult<Expr> {
        let l = w.to_lowercase();
        // time zone phrases
        if l == "time" && self.word_at(1).as_deref() == Some("in") {
            let save = self.pos;
            self.pos += 2;
            if let Some(z) = self.try_zone() {
                return Ok(Expr::ZoneTime(z));
            }
            self.pos = save;
        }
        {
            let save = self.pos;
            if let Some(z) = self.try_zone() {
                if self.is_word("time") {
                    self.pos += 1;
                    return Ok(Expr::ZoneTime(z));
                }
            }
            self.pos = save;
        }
        if FUNCS.contains(&l.as_str()) {
            self.pos += 1;
            return self.parse_call(l);
        }
        if l == "pi" || l == "e" {
            if (self.vars)(&w) {
                self.pos += 1;
                return Ok(Expr::Var(w));
            }
            self.pos += 1;
            let c = Expr::Const(if l == "pi" { "pi" } else { "e" });
            return self.parse_unit_suffix(c);
        }
        if let Some(k) = KEYWORDS.iter().find(|k| **k == l) {
            self.pos += 1;
            return Ok(Expr::Keyword(k));
        }
        if (self.vars)(&w) {
            self.pos += 1;
            return Ok(Expr::Var(w));
        }
        Err(ParseError)
    }

    fn parse_call(&mut self, name: String) -> PResult<Expr> {
        let two_arg = matches!(name.as_str(), "root" | "log");
        let mut args = Vec::new();
        if self.is_op("(") {
            self.pos += 1;
            loop {
                args.push(self.parse_convert()?);
                if self.eat_op(";") {
                    continue;
                }
                break;
            }
            if !self.eat_op(")") {
                return Err(ParseError);
            }
        } else {
            let a = self.parse_unary_operand()?;
            args.push(a);
            if two_arg && self.is_op("(") {
                self.pos += 1;
                args.push(self.parse_convert()?);
                if !self.eat_op(")") {
                    return Err(ParseError);
                }
            }
        }
        let e = Expr::Call(name, args);
        Ok(e)
    }

    /// Operand of a function called without parentheses: `sqrt 16`, `sin 30°`, `log 2 (10)`.
    fn parse_unary_operand(&mut self) -> PResult<Expr> {
        if self.eat_op("-") {
            let e = self.parse_unary_operand()?;
            return Ok(Expr::Neg(Box::new(e)));
        }
        if matches!(self.peek(), Some(Tok::Num { .. })) {
            return self.parse_quantity_no_implicit(None);
        }
        let e = self.parse_postfix()?;
        Ok(e)
    }

    fn parse_number(&mut self) -> PResult<Expr> {
        let Some(Tok::Num { val, base, sci }) = self.peek().cloned() else {
            return Err(ParseError);
        };
        self.pos += 1;
        let mut e = Expr::Num { val, base, sci };
        let scale = match self.peek() {
            Some(Tok::Word(w)) => match w.as_str() {
                "k" | "thousand" => Some("1e3"),
                "M" | "million" => Some("1e6"),
                "billion" | "bn" => Some("1e9"),
                "trillion" => Some("1e12"),
                _ => None,
            },
            _ => None,
        };
        if let Some(f) = scale {
            self.pos += 1;
            e = Expr::Bin(
                "*",
                Box::new(e),
                Box::new(Expr::Num {
                    val: crate::num::parse(f),
                    base: None,
                    sci: 0,
                }),
            );
        }
        Ok(e)
    }

    /// A number with optional scale, unit and following unit sequence.
    fn parse_quantity(&mut self, prefix_cur: Option<UnitExpr>) -> PResult<Expr> {
        let e = self.parse_quantity_no_implicit(prefix_cur)?;
        Ok(e)
    }

    fn parse_quantity_no_implicit(&mut self, prefix_cur: Option<UnitExpr>) -> PResult<Expr> {
        let mut e = if self.is_op("(") {
            self.pos += 1;
            let e = self.parse_convert()?;
            if !self.eat_op(")") {
                return Err(ParseError);
            }
            e
        } else {
            self.parse_number()?
        };
        if let Some(mut cur) = prefix_cur {
            // `$30 CAD`: a currency code after the number overrides the symbol
            if let Some(Tok::Word(w)) = self.peek() {
                if let Some(u) = table().by_code(w) {
                    self.pos += 1;
                    cur = UnitExpr::one(u);
                }
            }
            // `$25/h`
            cur = self.parse_per_tail(cur);
            return Ok(Expr::WithUnit(Box::new(e), cur));
        }
        e = self.parse_unit_suffix(e)?;
        Ok(e)
    }

    /// After a value: an optional unit, then unit sequences like `1 m 20 cm`.
    fn parse_unit_suffix(&mut self, e: Expr) -> PResult<Expr> {
        // `10 1/s`
        if matches!(self.peek(), Some(Tok::Num { val, .. }) if *val == crate::num::int(1))
            && self.is_op_at(1, "/")
        {
            let save = self.pos;
            self.pos += 2;
            if let Some(d) = self.parse_unit_atom() {
                return Ok(Expr::WithUnit(Box::new(e), d.pow(-1)));
            }
            self.pos = save;
        }
        let Some(u) = self.parse_unit_expr() else {
            return Ok(e);
        };
        let mut e = Expr::WithUnit(Box::new(e), u.clone());
        // unit sequence: `1 hour 30 minutes`, `1 meter 20 cm`
        while let Some(Tok::Num { .. }) = self.peek() {
            let save = self.pos;
            let n = self.parse_number()?;
            // `6 ft 2 in in cm`: a bare `in` at the end of a sequence is inches
            let inch = self.is_word("in")
                && (self.at_end_n(1)
                    || matches!(
                        self.word_at(1).as_deref(),
                        Some("in" | "to" | "into" | "as")
                    ));
            let next = if inch {
                self.pos += 1;
                Some(UnitExpr::one(table().by_sym("″").unwrap()))
            } else {
                self.parse_unit_expr()
            };
            match next {
                Some(u2) if u2.dims() == u.dims() && u2 != u => {
                    e = Expr::Bin("+", Box::new(e), Box::new(Expr::WithUnit(Box::new(n), u2)));
                }
                _ => {
                    self.pos = save;
                    break;
                }
            }
        }
        Ok(e)
    }

    fn parse_per_tail(&mut self, mut u: UnitExpr) -> UnitExpr {
        loop {
            let money_follows = matches!(self.peek_at(1), Some(Tok::Sym(_)))
                && matches!(self.peek_at(2), Some(Tok::Num { .. }));
            if self.is_op("/")
                && !matches!(self.peek_at(1), Some(Tok::Num { .. }))
                && !money_follows
            {
                let save = self.pos;
                self.pos += 1;
                if let Some(d) = self.parse_unit_atom() {
                    u = u.mul(&d, -1);
                    continue;
                }
                self.pos = save;
            }
            break;
        }
        u
    }

    /// A unit expression: atoms joined by `/` (and `*` before a unit), e.g. `km/h`, `MB/s`.
    pub fn parse_unit_expr(&mut self) -> Option<UnitExpr> {
        let u = self.parse_unit_atom()?;
        Some(self.parse_per_tail(u))
    }

    /// One unit with optional square/cubic prefix or ²/³ suffix.
    fn parse_unit_atom(&mut self) -> Option<UnitExpr> {
        let save = self.pos;
        let mut power = 1;
        match self.word_at(0).as_deref() {
            Some("sq" | "square") => {
                power = 2;
                self.pos += 1;
            }
            Some("cu" | "cubic" | "cb") => {
                power = 3;
                self.pos += 1;
            }
            _ => {}
        }
        let u = if power != 1 && self.is_word("in") {
            self.pos += 1;
            Some(UnitExpr::one(table().by_sym("″").unwrap()))
        } else {
            self.unit_word()
        };
        let u = match u {
            Some(u) => u,
            None => {
                self.pos = save;
                return None;
            }
        };
        let mut ue = u;
        if self.peek() == Some(&Tok::Sym('²')) {
            self.pos += 1;
            power *= 2;
        } else if self.peek() == Some(&Tok::Sym('³')) {
            self.pos += 1;
            power *= 3;
        } else if self.is_op("^") {
            if let Some(Tok::Num { val, .. }) = self.peek_at(1) {
                if *val == crate::num::int(2) || *val == crate::num::int(3) {
                    power *= if *val == crate::num::int(2) { 2 } else { 3 };
                    self.pos += 2;
                }
            }
        }
        if power != 1 {
            ue = ue.pow(power);
        }
        Some(ue)
    }

    /// A single unit token (or a two-word unit name), with special spellings.
    fn unit_word(&mut self) -> Option<UnitExpr> {
        let t = table();
        match self.peek()?.clone() {
            Tok::Sym('°') => {
                // °C, °F, or degrees
                if let Some(Tok::Word(w)) = self.peek_at(1).cloned() {
                    if w == "C" || w == "F" {
                        self.pos += 2;
                        return Some(UnitExpr::one(t.by_sym(&format!("°{w}")).unwrap()));
                    }
                }
                self.pos += 1;
                Some(UnitExpr::one(t.by_sym("°").unwrap()))
            }
            Tok::Sym(c) => {
                let u = t.lookup(&c.to_string())?;
                self.pos += 1;
                Some(UnitExpr::one(u))
            }
            Tok::Word(w) => {
                let lwr = w.to_lowercase();
                // special compound words
                match lwr.as_str() {
                    "sqm" => {
                        self.pos += 1;
                        return Some(UnitExpr::one(t.by_sym("m").unwrap()).pow(2));
                    }
                    "cbm" => {
                        self.pos += 1;
                        return Some(UnitExpr::one(t.by_sym("m").unwrap()).pow(3));
                    }
                    "in" => return None,
                    "kph" => {
                        self.pos += 1;
                        let km = UnitExpr::one(t.by_sym("km").unwrap());
                        return Some(km.mul(&UnitExpr::one(t.by_sym("h").unwrap()), -1));
                    }
                    _ => {}
                }
                // two- and three-word names
                for len in [3usize, 2] {
                    let mut parts = vec![lwr.clone()];
                    for k in 1..len {
                        match self.word_at(k) {
                            Some(x) => parts.push(x),
                            None => break,
                        }
                    }
                    if parts.len() == len {
                        let name = parts.join(" ");
                        if let Some(u) = t.units.iter().position(|u| u.names.contains(&name)) {
                            self.pos += len;
                            return Some(UnitExpr::one(u));
                        }
                    }
                }
                let u = t.lookup(&w)?;
                self.pos += 1;
                Some(UnitExpr::one(u))
            }
            _ => None,
        }
    }
}

fn is_percent(e: &Expr) -> bool {
    matches!(e, Expr::Percent(_)) || matches!(e, Expr::Var(_))
}

pub fn valid_var_name(name: &str) -> bool {
    let first = name.chars().next().unwrap_or('0');
    if first.is_ascii_digit() {
        return false;
    }
    let l = name.to_lowercase();
    if FUNCS.contains(&l.as_str()) || KEYWORDS.contains(&l.as_str()) {
        return false;
    }
    !(name.chars().count() <= 2
        && table().lookup(name).is_some()
        && name.chars().all(|c| c.is_uppercase()))
}
