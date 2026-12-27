# Tallee spec: front end and engine

Tallee is a notepad calculator inspired by [Numi](https://numi.app). This spec describes Tallee's behavior; it was written clean-room from Numi's public docs and observed behavior (see Summary). First written Dec 17, 2026; last synced from the planning doc Dec 19, 2026.

## Summary

This spec defines Tallee’s own engine, written from scratch from public documentation and observed input and output. numi-cli 0.18 is a useful reference, but not the only source of truth: on 548 of 3,125 test cases its answers differ from the published docs, the Mac app or plain maths. Those are mostly trig in degrees, implicit multiplication, CSS and speed units, data units, time zones and `fromunix`.

This spec describes what our engine should do. Where numi-cli matches the docs, it is the reference and the test harness compares against it line by line. Where it doesn’t, the spec’s expected answer wins, and those cases are marked in the test file.

**How it was made (clean-room).** Everything here comes from outside behavior: running numi-cli on 280 inputs, the [Numi docs wiki](https://github.com/nikolaeu/numi/wiki), the MIT [plugins and changelog](https://github.com/nikolaeu/numi) and [numi.app](https://numi.app). Nothing was decompiled or extracted from the binary. That matters because Numi’s [EULA](https://numi.app/eula.txt) forbids disassembling or reverse engineering the app, so the REA tool is not used on Numi binaries.

**Reference build.** numi-cli v0.18.0 for x86\_64 Linux, from files.numi.app/cli/latest. It is a Rust program using exact decimals. It evaluates one expression per call (only the first line of a multi-line input), so sheet features (variables across lines, `prev`, `sum`) can only be specified from the docs, not tested against it. With no network access to its rate server it uses built-in rates (1 BTC = $43,749.70), which makes currency output stable for tests.

**Other official builds.** numi.app also lists an official Windows app ([numi-setup.exe](https://cdn.numi.app/electron/latest/numi-setup.exe), Electron) and a Linux app.

## Front end

The app is a plain-text sheet: you type on the left, and each line’s result appears on the same row in a right-hand column. The front end owns the text and layout; it hands the whole sheet to the engine and gets back one result per line.

### Sheet model

- A sheet is UTF-8 text split into lines. Every edit re-evaluates the sheet from the top, because later lines can depend on earlier ones (variables, `prev`, `sum`).
- Sheets are stored as plain `.numi` text files. Import never changes a file until you export it.
- Several notes (sheets) can exist. They are listed in the side panel’s Sheets tab (see Side panel below). Notes are saved automatically as you type (Numi 3.32 added shortcuts for “new note” and “notes list”).

### Side panel: saved sheets and history

One side panel holds two lists in tabs. On desktop it sits on the left and can be hidden; on the phone it opens as a full-height sheet from the top bar: ☰ opens it on the Sheets tab, and the clock icon opens it on the History tab.

|  | Sheets | History |
| --- | --- | --- |
| What it lists | Every saved sheet | Single calculations from any sheet |
| Each entry shows | Title (first line) and last result | Line text, result and time |
| Order | Last edited first | Newest first, grouped by day |
| Tap | Opens the sheet | Inserts the result at the cursor |
| Other actions | New, rename, duplicate, delete | Insert the expression, open the source sheet, delete, clear all |
| Kept | Until deleted | The last 1,000 entries, on the device only |

- **When history records:** when you leave a line that has a result, by pressing Enter, moving to another line or switching sheets. Not on every keystroke.
- **No duplicates:** editing a line that already has an entry replaces that line’s latest entry instead of adding another one. Leaving a line again without changing it records nothing new, so moving the cursor through a sheet doesn't reorder history. A sheet never gets a second entry with the same line text and result, even after the app restarts (line identities don't survive a restart).
- **Search:** both lists have a filter box that matches text and results, ignoring case. Sheets match on title, text and last result; history matches on line text and result.
- **History by day:** entries are grouped under Today, Yesterday, then the date (for example 14 Dec 2026), by the device's local time. Each entry shows the line text, the result in the results colour, and the source sheet's title with the time (HH:MM).
- **Entry actions:** tapping a history entry inserts its result at the cursor. Its ⋯ button shows Insert expression, Open sheet (missing if that sheet was deleted) and Delete. A sheet's ⋯ button shows Rename, Duplicate and Delete. Delete of a sheet and Clear history ask for confirmation first.
- **Autosave:** the open sheet is saved shortly after you stop typing, and before another sheet opens. Opening a sheet changes neither the sheet you leave nor the one you open (Marko, 2026-12-19: opening a sheet used to overwrite the one left with the opened sheet's text).
- **Titles:** a sheet is titled by its first non-empty line until renamed (⋯ → Rename); renaming to an empty name goes back to the first line. A sheet with no text yet is “Untitled”, “Untitled-2”, “Untitled-3” and so on: a new sheet takes the lowest number no other untitled sheet is using, and keeps it until you type a first line. A duplicate of a renamed sheet is named “<name> copy”.
- **Opening a sheet:** tapping a sheet's row opens it; the Sheets tab says so in a hint line above the list (“Tap a sheet to open it”), and each row ends in a › mark. On the phone, opening a sheet (tapping it, Open sheet on a history entry, or New sheet) and inserting from history close the panel, so the sheet is in view. On desktop the panel stays open.
- **Empty states:** no sheets shows a New sheet button only; no history says that a line with a result is saved when you press Enter or leave it.

#### Storage on the device

- Sheets are plain UTF-8 `.numi` files in the app's data folder, `sheets/<id>.numi`, so they stay readable outside the app. `sheets/index.json` holds each sheet's name, last result and last-edited time.
- If the index is missing or broken, the app rebuilds it from the `.numi` files (titled by first line, ordered by file time); index entries whose file is gone are dropped.
- History is `history.json` in the same folder, newest first, at most 1,000 entries. It is never synced or sent anywhere.
- Every write goes to a temporary file that then replaces the old one, so a crash never leaves a half-written file.

### Line types

| Line starts with or contains | Meaning | Result shown |
| --- | --- | --- |
| `#` at line start | Header: a comment line that also names the sheet | None; styled as a heading |
| `#` after an expression | Comment to the end of the line (`2 + 2 # rent` is 4) | Result of the text before `#` |
| `"text"` anywhere | Inline comment, ignored by the engine | Result of the rest |
| `Label:` before the expression | Label, not evaluated | Result of the text after the colon |
| Empty line | Ends a block for `sum` and `average` | None |
| Anything else | Expression | Result, or blank if it can’t be parsed |

`#` is the only comment mark, as in Python (Marko, 2026-12-20, a deliberate break from Numi). `//` is not a comment: it is floor division (see Additions), so a Numi sheet's `// note` lines need changing to `# note`.

A line that can’t be parsed shows no result rather than an error message (numi-cli prints `error`; the app shows nothing).

### Results column

- Right-aligned, one per line, formatted by the engine with the precision setting (default 2 decimals).
- A result too wide for the column (Marko, 2026-12-21, option B) is never cut off: it drops to its own row under its line, right-aligned to the column's edge and as wide as the sheet, so that line takes two rows. It copies on tap and hold like any result. Results that fit stay in the column.
- Clicking (tapping) a result copies it, and a short “Copied” note confirms it. Pressing and holding a result (half a second) copies the whole line with its result, as `line = result` (for example `Groceries: 85 * 52 = 4,420`).
- **Copy all** (in the bottom bar) copies the whole sheet, each line that has a result written as `line = result`.
- **Paste** (in the bottom bar, Marko 2026-12-20) puts the clipboard's text at the cursor, replacing any selection, and ends picking. It is one step for Undo. Android's own copy/paste pop-up is turned off everywhere in the app, because it appeared unreliably, and so is its long-press text selection with the magnifier bubble on the sheet when Tallee's keyboard is in use (Tallee's 400 ms hold picks lines instead); Copy all, Copy N lines and Paste replace it. With Settings → Phone keyboard → System, the system keyboard's own clipboard key still works.
- **Copy lines** (Marko, 2026-12-19; reworked 2026-12-20 after phone tests). Picking lines works on whole lines, as one block:
  - **Start:** on the phone, pressing and holding a line's text for 400 ms picks that whole line (a short buzz confirms it). Selecting text any other way picks every line the selection touches.
  - **Whole lines:** on the phone a selection always snaps to whole lines, so the handles sit at the start of the first line and the end of the last one. Dragging the end handle down moves it to the end of the line it reaches; dragging the start handle up moves it to the start of that line.
  - **Adjust:** while picking, the whole row (text or result) is the tap target; there are no tick boxes (Marko, 2026-12-20: tapping anywhere works, the ticks were removed). Tapping a line below the block extends it down to that line, tapping a line above extends it up, and tapping the first or last picked line drops it. Tapping never clears the pick by accident; ✕, Copy N lines, Escape or typing ends it.
  - **Copy:** the bottom bar shows **Copy N lines** and ✕. Copy N lines copies the picked lines, each as `line = result` (same rules as Copy all), then ends picking. The selection always covers exactly the picked lines, so the system Copy copies the same lines (text only).
  - **Look:** each picked line is highlighted whole, across the results column, and the partial text highlight is hidden; results are never part of a text selection.
- A line whose value is only written out, with nothing to work out, is copied as it is, without repeating its result (Marko, 2026-12-19): `s = 52km`, `2km`, `Rent: 1200` and `1,000,000,000` copy unchanged, while `s ÷ t` copies as `s ÷ t = 2.08 km/s`. The line's value (after its last `=`, or after a `Label:`) counts as the same as the result when they differ only in spaces and digit grouping.
- Only the sheet’s text can be selected. The app’s bars, buttons, panel labels, results and keyboard can’t, so “select all” (Ctrl+A, or Android’s Select all) selects the sheet text and nothing else.
- Other shortcuts (later): copy current line’s result, delete all, surround selection with parentheses.
- Syntax colouring in the editor: numbers, units and currencies, operators and keywords, variables, comments and headers each get their own colour. The engine returns token spans for this.

### Settings

- Precision (decimal places), number format (auto, scientific or engineering; see Number formatting), locale (decimal and thousands separators, and the UI language: English, French, German, Spanish, Italian, Russian, Traditional Chinese, Korean), theme, font size, the phone keyboard hand (right or left), and the phone **keyboard** (Marko, 2026-12-20): F (the default), Tallee's own keyboard, or System, Android's own keyboard (keyboard H was dropped the same day; a saved H becomes F). With System, Tallee's keyboard isn't shown and the sheet is an ordinary text field. Switching between System and F reloads the screen, after the sheet is saved. Two sliders, **Numbers keyboard height** and **ABC keyboard height** (Marko, 2026-12-20), set the keyboard's `numbersHeight` and `lettersHeight` from 70% to 150% in 5% steps (default 100%); the keyboard follows the slider while it moves, with no reload. When the keyboards' 100% changed to 1.2 × the old ABC height (Marko, 2026-12-20), sliders saved before that were reset to 100% once.
- Rates refresh: see Currency. The app must work offline with the last cached rates.

### Phone keyboard

On the phone the sheet is never a system text field, so Android's own keyboard never opens, and there is no button to open it. That holds in every state, including after the app comes back from the background, after another sheet opens and after a dialog or the panel closes (Marko, 2026-12-20: it sometimes opened). The sheet tells the WebView never to show its keyboard on its own (`inputmode="none"` and `virtualkeyboardpolicy="manual"`), and the editor doesn't use the EditContext input path, which skips those hints. Coming back from the app switcher (Marko, 2026-12-20: the keyboard still popped up there) the window keeps the system keyboard hidden, and the sheet asks the WebView to hide it if it shows. Only real text fields (search, rename, Settings' decimal places) use the system keyboard. The exception is choosing System as the keyboard in Settings. Tallee's keyboard ("keyboard D", chosen by Marko on 2026-12-19 from the [keyboard ideas canvas](https://claude.ai/artifact/HqA1bGab79ZPY32gY8m6zG)) is the only way to type. It edits the sheet only through the editor's commands (insert text, insert a chip word, delete backward, new line, move the cursor). When the sheet changes another way (another sheet opens, a history entry is inserted), the app asks the keyboard to re-read the sheet for its variable chips.

**Layout:** the Android (Pixel) calculator's grid of round keys, four columns by five rows, plus one extra column on the left, with two chip rows of words and units on top. Pixel's bottom row stays where Pixel has it: `0`, decimal, ⌫, and ⏎ in the corner where Pixel has `=`. Cursor keys are only ◀ and ▶; you change lines by tapping the sheet. The **keyboard hand** setting (right, the default, or left) swaps the first and last columns: on the left hand the `/ × − +` ⏎ column is on the left and the extra column on the right.

**Number layer**, right hand, top to bottom:

| Extra | | | | Basic ops |
| --- | --- | --- | --- | --- |
| **ABC** | `(` | `)` | `%` | `/` |
| `^` | 7 | 8 | 9 | `×` |
| `=` | 4 | 5 | 6 | `−` |
| ◀ | 1 | 2 | 3 | `+` |
| ▶ | 0 | decimal | ⌫ | ⏎ |

All 25 keys are the same size.

Above it, two chip rows that scroll sideways:

1. Functions and words: `sqrt` `round` `^` `pi` `k` `M` `div` `mod` `in` `%` `of` `off` `on` `sum` `prev`
2. Variables, units, then money (Marko, 2026-12-20): first up to three chips for the sheet's three most recently defined variables, newest first, in orange like variables in the sheet; then `km` `m` `cm` `mi` `kg` `g` `lb` `h` `min` `GB` `MB`; then `$` `€` `£` `EUR` `USD` `GBP` `CHF`

A variable is defined by a line that starts with its name and `=` (`rent = $900`); a name defined on several lines counts at its latest line. The variable chips follow the sheet: they change as lines are typed, deleted or another sheet is opened.

**What each key inserts:**

| Key | Inserts |
| --- | --- |
| Digits | The digit |
| Decimal | `.` or `,`, following the decimal separator setting; the key shows the same character |
| `/ × − +` | The symbol with a space on each side (` × `). Division shows and types `/` (Marko's choice); the engine also reads `÷`. |
| `( ) % ^` | The character, no spaces |
| `=` (assign) | A word chip: `=` |
| Word, unit and currency-code chips (`in`, `km`, `EUR`, `div`) | The word as a chip: a space before it unless the cursor is at a line start, after a space or after `(`, and one space after it |
| Variable chips | The name as a word chip |
| Symbol chips (`$`, `€`, `£`, `%`, `^`, `k`, `M`) | The symbol, no spaces |
| Function chips (`sqrt`, `round`) | The name and `(`, with a space before it by the chip rule and none after |
| ⏎ | A new line at the cursor |
| ⌫ | Deletes the selection, or the character before the cursor. Holding it keeps deleting, like the standard Android keyboard: one delete on press, then after 400 ms a delete every 100 ms, speeding up to every 40 ms after 10 repeats, until the finger lifts. Same on both layers. |
| ◀ ▶ | Move the cursor one character left or right |

**ABC layer** (Marko, 2026-12-20, so a whole line can be typed without going back to numbers): ABC switches to letters with digits and operators, and no chip rows. This is layout **F**; Settings → Phone keyboard offers it (the default) or **System**: Tallee's keyboard is not shown and the sheet takes Android's own keyboard (the shell's part). Layout H (an operator column) was tried and dropped (Marko, 2026-12-20).

**F, digits with operators on hold**, right hand, top to bottom:

- `1` `2` `3` `4` `5` `6` `7` `8` `9` `0`; each digit also carries a second key, shown small in its corner (Marko, 2026-12-20; `(` `)` `=` have their own keys, so the digits don't repeat them, and `^` sits next to `√`): 1 `+`, 2 `−`, 3 `×`, 4 `/`, 5 `^`, 6 `√` (the `sqrt` function chip: `sqrt(`), 7 `%`, 8 `in` (word chip), 9 `prev` (word chip), 0 the decimal.
- `qwertyuiop`
- `asdfghjkl`
- ⇧ `zxcvbnm` `_` ⌫ (`_` for names like `tax_rate`; Marko, 2026-12-27. ⇧ and ⌫ are one key wide here so the letters keep their size)
- **123** (back to numbers), `(`, space, `)`, `=` (assign, a word chip like the number layer's `=`), ⏎

On the left hand the bottom row reads ⏎ `=` `)` space `(` **123**.

**Hold keys:** a digit types itself when the finger lifts; holding it for 400 ms types its second character instead (at that moment) and nothing more on lift. A cancelled touch types nothing. The second character inserts what the number layer's key for it inserts (` + `, `^`, the `=` word chip). The decimal follows the setting (`.` or `,`). The accessible name says both, for example "1, hold for plus" and "0, hold for decimal point"; keyboard or screen-reader activation types the digit.

There are no `:` and `"` keys. ⇧ capitalises the next letter only.

**Space bar as a cursor pad** (ABC layer), like the standard Android keyboard: sliding a finger sideways along space moves the cursor one character per 12 px of travel (left or right, following the finger), and holding space for 400 ms without moving also starts cursor mode, so a slide after it moves the cursor too. Once cursor mode starts, lifting the finger types nothing; a plain tap types one space when the finger lifts. While in cursor mode the space key is highlighted. Keyboard or screen-reader activation of space types a space. The keyboard opens on the number layer.

**Look:** dark graphite keys (digits brightest, operators tinted violet, navigation dimmest), round on the number layer, ⏎ in the accent colour, ABC tinted warm like Pixel's AC, chips in JetBrains Mono coloured like the sheet's syntax (keywords violet, units blue, money mint, variables orange). **Size** (Marko, 2026-12-20): both layers are the same height, 268 px at 100% (1.2 × the ABC layer of release 0.1.111, which was 223 px), plus the system navigation bar's inset, so switching layers never moves the sheet. Chips are 30 px tall with 4 px between rows; the key rows share the rest equally (about 34 px each on the number layer, 47 px on ABC). **Height settings**: Settings has a height slider for each keyboard, numbers and ABC; the keyboard's `numbersHeight` and `lettersHeight` options scale that layer's whole height (100% = 268 px, default 1, clamped to 0.7–1.5; chips keep their size). Every key has an accessible name (for example "Decimal comma", "Cursor left", "New line"). Keys act on press, with no delay, except the ABC layer's space, which types on release so it can be a cursor pad, and the chips. A chip acts on a tap only: when the finger lifts having moved less than 10 px. A swipe that scrolls a chip row presses nothing (Marko, 2026-12-19).

### Platform shells (ours)

- **Android:** one sheet screen with our own keyboard (see Phone keyboard) instead of the system keyboard, the side panel, and a home-screen widget later.
- **Phone screen layout:** the app is a screen, not a web page.
  - Everything stays inside the safe area: the top bar below the status bar and any camera cutout, the bottom bar and keyboard above the navigation buttons or gesture bar. The areas behind the system bars take the app's background, with light icons.
  - Full-screen views (Settings, the side panel) scroll when they don't fit, so every control, Done included, can be reached above the navigation buttons (Marko, 2026-12-19: Done was cut off under them).
  - Portrait only for now (Marko, 2026-12-19): the Android app stays upright when the phone is turned. Landscape support is [issue #56](https://github.com/markobe/tallee/issues/56).
  - No pinch or double-tap zoom; text size is a setting instead.
  - The top bar shows the open sheet's title: its first non-empty line, without a leading `#` header mark (`# Rent` shows as `Rent`), or `Tallee` if there is none. It follows the sheet as you type, updating with each autosave, so a new sheet's `Untitled-2` turns into its first line.
  - **Undo and Clear all** (Marko, 2026-12-20): the top bar's right end holds ↶ Undo, 🧹 Clear all, then 🕘 History. Undo steps back through the open sheet's edits (Ctrl+Z does the same) and is greyed out when there is nothing to undo. Clear all empties the sheet in one step, which Undo brings back whole; it is greyed out when the sheet is already empty, and a short note says "Sheet cleared · ↶ to undo". Opening another sheet starts a fresh undo history, so Undo never brings one sheet's text into another.
- **Windows:** a small window with a global hotkey to show or hide it, and optionally a tray icon.
- **Plugins:** Numi’s JavaScript extensions (`numi.addUnit`, `numi.addFunction`, `numi.setVariable`) are out of scope for the first version, but the engine keeps units and functions in tables so they can be added later.

## Engine: syntax and operators

Each line is tokenized, parsed into an expression tree and evaluated to a value with an optional unit. Words and symbols are interchangeable, and parsing is forgiving: unknown words are skipped when the rest still makes sense.

### Tokens

- Numbers: `12`, `1.5`, `1,000` (comma as thousands separator in English), `5 300` (a space inside a number joins digits), `0b1010`, `0o17`, `0x1f`, scientific `1.5e-3`.
- Powers of ten (Marko, 2026-12-19): `10^-3`, `2*10^-3`, `2 × 10^-3`, `2x10^-3` and `1.5e-3` all work. A superscript exponent right after a number or `)` is a power, so a scientific result can be pasted back: `10⁻³` is 0.001, `6.4 × 10¹⁰` is 64000000000, `3²` is 9, `(1+2)²` is 9. After a unit it stays the unit's power (`5 m²`).
- Scales after a number: `k`/`thousand`, `M`/`million`, `billion`. One-letter scales are case-sensitive (`m` is metres, `K` is kelvin).
- Units, currencies and SI prefixes (see Units). Prefixes are case-sensitive: `MB` is megabytes, `mB` is not.
- Words for operators, functions, constants, keywords (`in`, `of`, `on`, `off`, `what is`, `prev`, `sum`, `today`) and variables.
- `"..."` inline comments are dropped before parsing; text before a `:` is a label and dropped.

### Operators

| Operation | Spellings |
| --- | --- |
| Add | `+`, plus, and, with |
| Subtract | `-`, minus, subtract, without |
| Multiply | `*`, `x`, times, multiplied by, mul |
| Divide | `/`, divide, divide by |
| Power | `^` |
| Modulo | mod |
| Bitwise and, or, xor | `&`, `\|`, xor |
| Shift left, right | `<<`, `>>` |
| Convert | in, into, as, to |
| Assign | `=` |

### Precedence, lowest first

1. Assignment `name = expr`.
2. Conversion `expr in unit` (applies to the whole expression on its left).
3. Percentage phrases: `X% of Y`, `X% on Y`, `X% off Y`, `X as a % of Y`, and so on (see Percentages).
4. Bitwise `|`, xor, `&`, then shifts.
5. Add and subtract.
6. Multiply, divide, mod, and implicit multiplication with parentheses: `6 (3)` = 18, `2(3+1)` = 8. A number followed by a constant is not multiplied: `2 pi` is 2, as on the Mac.
7. Unary minus. numi-cli gives `-2^2` = 4, so unary minus binds tighter than power.
8. Power `^`. numi-cli is left-associative: `2^3^2` = 64.
9. Unit attachment and unit sequences: `1 meter 20 cm` is 120 cm, `1 hour 30 minutes` is 90 min.

### Results of mixed units

Adding values with compatible units converts to the unit of the last operand (confirmed on the Mac): `10 USD + 5 EUR` gives euros, `1 m + 10 cm` gives 110 cm. Multiplying or dividing by a plain number keeps the unit (`$10 / 2` = $5). Incompatible units are an error.

### Errors

An unparseable line, an unknown word with nothing to evaluate, unbalanced parentheses and division by zero are all errors. A trailing operator is ignored, as on the Mac: `2+` and `2 +` are both 2. The engine returns an error value and the front end shows nothing. numi-cli instead crashes on `1/0` and silently drops trailing junk (`2+` gives 2).

### Additions (not in Numi)

- `div` and `//` are integer division, rounding down as in Python (Marko, 2026-12-20): `7 div 2` and `7 // 2` are 3, `-7 // 2` is -4, `7.5 // 2` is 3. They sit with `*`, `/` and `mod`. A unit on the left stays (`7 m // 2` is 3 m); dividing by zero is an error. `//` is always this operator, never a comment, just as `%` can be modulo.
- `%` as modulo is a setting, `percent_meaning` (Percent by default, as in Numi). With Modulo, `%` followed by a value is modulo, Python style, so the result has the sign of the right side: `10 % 3` is 1, `-7 % 3` is 2, `7 % -3` is -2. When nothing follows or a percent word follows (`of`, `on`, `off`), `%` stays a percentage: `10%`, `5% of 20`, `$10 - 40%`. `mod` keeps the reference behavior (`-10 mod 3` is -1) in both settings.

## Engine: numbers, percentages and functions

Arithmetic is exact decimal, not binary floating point: `0.1 + 0.2` is 0.3 and `2^64` prints all 20 digits. Functions that can’t be exact (roots, logs, trig) compute in high precision and return a decimal.

### Number formatting

- Display rounds half away from zero to the precision setting (default 2) and drops trailing zeros, as the Mac app does: `10% of 200` is 20, `sqrt 16` is 4, `2.5 + 2.5` is 5, `1/3` is 0.33, `0.005` is 0.01. (numi-cli pads to 20.00; the harness ignores trailing zeros.)
- Results that would round to zero switch to scientific form with a capital E when the input used e-notation: `1.5e-3 * 2` is 3E-3. Plain input that rounds to zero shows 0 (`(376 / 225) / 524` is 0), as the generated cases expect. This rule is inferred from one Mac result and needs more checks.
- A number typed in e-notation with a whole mantissa is shown back that way: `1e3` is 1e3. With a fractional mantissa it is shown plainly: `1.5e3` is 1500.
- The app groups thousands by locale: `1234567.891` shows as 1,234,567.89 and `1.5M` as 1,500,000. Grouping is a display setting; the test CLI prints without grouping.
- Bases: `in hex`, `in binary`/`in bin`, `in octal`/`in oct` print `0x63ae3`, `0b1010`, `0o377` (lowercase). The result takes the base of the last operand that has one: `0xff + 1` is 0x100, `0b1010 + 0x10` is 0x1a.
- `in sci` / `in scientific`: `5 300 in sci` is 5.3e3, `1234567 in sci` is 1.234567e6.
- **Number format setting** (`number_format`, Marko 2026-12-19). `Auto`, the default, is the display described above, which keeps SI prefixes on units. `Scientific` shows each number as a mantissa times a power of ten with a superscript exponent: `64 GB/s in B/s` is 6.4 × 10¹⁰ B/s, `10^-3` is 1 × 10⁻³, `1234.5` is 1.23 × 10³, `-0.00042` is -4.2 × 10⁻⁴. The mantissa has the precision setting's decimal places with trailing zeros dropped; numbers from 1 to under 10 show without a power (`5` is 5), and 0 is 0. `Engineering` keeps exponents to multiples of 3, with a mantissa from 1 to under 1000: `6.4e10` is 64 × 10⁹, `0.0042` is 4.2 × 10⁻³, `12345` is 12.35 × 10³. Both apply to plain numbers, unit amounts, money (`$1.5 × 10⁶`) and percentages; hex, binary and octal results and `in sci` keep their own form. The mantissa uses the decimal separator (`6,4 × 10¹⁰`) and is never grouped.
- Units and currency: value then unit symbol with a space (`2.54 cm`, `11.02 lb`, `€ 28.13`), except that `$` goes before with no space (`$45.45`) and `€`, `£` and `¥` (yen) go before with a space (`€ 28.13`, `£ 11.58`). Other dollars add their code: `$18.51 CAD`.

### Decimal separator (setting, from day one)

The decimal mark is a setting, not tied to English or to the UI language. It defaults to the device locale, and the user can override it per app.

| Setting | Decimal mark | Thousands grouping in input | Example input | Result |
| --- | --- | --- | --- | --- |
| Point | `.` | `,` or a space, groups of 3 only | `1,000.5 + 1` | 1001.5 |
| Comma | `,` | `.` or a space, groups of 3 only | `1.000,5 + 1` | 1001,5 |

- Output uses the same decimal mark and no grouping: `2,5 km in m` is 2500 m, `1/3` is 0,33.
- A grouping mark that isn’t followed by exactly 3 digits is an error, so `1.5 + 1` in comma mode is an error rather than 15.
- Function arguments are separated by `;` in both modes (as in Numi’s plugin API), so `,` never has to mean “next argument”.
- The engine takes the setting in its context; the test CLI takes `--decimal ,` or `--decimal .`.

### Percentages

| Input | Meaning | numi-cli result |
| --- | --- | --- |
| `10% of 200` | part | 20.00 |
| `5% on $30` | add percent | $31.50 |
| `6% off 40 EUR` | subtract percent | € 37.60 |
| `$10 - 40%`, `100 + 10%` | subtract or add percent of the left side | $6, 110 |
| `100 * 10%` | multiply by the fraction | 10.00 |
| `$50 as a % of $100` | ratio as percent | 50.00 % |
| `$70 as a % on $20` | increase as percent | 250.00 % |
| `$20 as a % off $70` | decrease as percent | 71.43 % |
| `5% of what is 6 EUR` | whole from part | € 120 |
| `5% on what is 6 EUR` | base before increase | € 5.71 |
| `5% off what is 6 EUR` | base before decrease | € 6.32 |
| `10% + 5%` | compound | 10.50 % |

### Scales and constants

`$2k` is $2000, `2M eur` is € 2000000, `3 billion` is 3000000000. `pi` is 3.1415926536 and `e` is 2.7182818285 to 10 places in the docs.

### Functions

Called with or without parentheses: `sqrt 16` or `sqrt(16)`. Multi-argument functions take the extra argument first: `root 3 (27)` is 3, `root 2 (8)` is 2.83 (numi-cli returns the first argument here), `log 2 (10)` is log base 2 of 10.

| Group | Functions |
| --- | --- |
| Roots and powers | sqrt, cbrt, root n (x) |
| Logs | ln, log (base 10), log b (x) |
| Rounding | round (half up: `round 3.5` is 4), ceil, floor, abs |
| Factorial | fact n, `n!` |
| Trig | sin, cos, tan, arcsin, arccos, arctan; sinh, cosh, tanh |
| Dates | fromunix(seconds) |

Trig takes degrees, with or without `°`: `sin 30` and `sin 30°` are both 0.5, and `sin(pi/2)` is 0.03 because pi/2 is read as 1.57 degrees. Use `rad` for radians. Inverse trig returns degrees (`arcsin 0.5` is 30 °), and out-of-range input such as `arcsin 30` is an error. Hyperbolic functions are not yet checked on the Mac.

Two entries go beyond the Mac app, where it gives no result: `log 100` as base-10 log (2), and `5!` as factorial (120; the Mac app returns 5). `fact 5` and `log 2 (10)` work on the Mac.

## Engine: units, currency, dates and sheet context

All non-temperature units convert by ratio through a base unit per dimension, the same model Numi’s plugin API exposes (base units: m, second, percent, m2, m3, bit, byte, radian, gram, USD). Temperature uses offsets. The unit table is data, so adding a unit is a new row, not new code.

### Unit dimensions

| Dimension | Units (names, plurals and symbols all accepted) | Example and result |
| --- | --- | --- |
| Length | m with SI prefixes, mil, point, line, inch, hand, foot, yard, rod, chain, furlong, mile, cable, nautical mile, league | `5 km in miles` = 3.11 mi. |
| Area | hectare, are, acre, and `sq`/`square` + any length; `sqm` | `1 acre in sqm` = 4046.86 m² |
| Volume | litre with SI prefixes, pint, quart, gallon, teaspoon, tablespoon, cup, and `cu`/`cubic`/`cb` + any length | `1 gallon in liters` = 3.79 L |
| Weight | gram with SI prefixes, tonne, carat, centner, pound, stone, ounce | `5 kg in pounds` = 11.02 lb |
| Temperature | kelvin, celsius, fahrenheit, with or without `°` | `0 °C in °F` = 32.00 °F |
| Angle | radian, degree, `°` | `180° in radians` = 3.14 rad |
| Data | bit `b`, byte `B`, SI prefixes (×1000) and binary prefixes KiB, MiB, GiB (×1024) | `1 GiB in MiB` = 1024 MiB |
| CSS | px, pt, em; `em` = 16 px and `ppi` = 96 by default, both assignable | `12 pt in px` = 16 px |
| Time | second, minute, hour, day, week, month (1/12 year), year (365 days) | `90 minutes in hours` = 1.50 h |
| Speed | km/h, mph, m/s, knots (our addition: the Mac app has no speed units) | `60 mph in km/h` = 96.56 km/h |

`in` can’t mean inches because it is the conversion word; use `inch` or `″`. One-letter symbols are case-sensitive. Numi’s nautical mile is 6080 ft (1853.184 m), and a cable is a tenth of that, not the international 1852 m.

### Data units, rates, frequency and compound units

Every unit is a scale factor times a dimension vector (length, mass, time, data, temperature, angle, currency). Multiplying or dividing values multiplies or divides their units, so rates and other compound units fall out of one rule instead of a list of special cases. This goes beyond the Mac app, which has no speed or rate units.

- **Data ladder:** bits `b`, `kb`, `Mb`, `Gb`, `Tb`, `Pb`; bytes `B`, `kB` (also `KB`), `MB`, `GB`, `TB`, `PB`, all ×1000; binary `Kib`…`Pib` and `KiB`, `MiB`, `GiB`, `TiB`, `PiB`, all ×1024. 1 B = 8 b. `Mbps` and `Gbps` mean Mb/s and Gb/s.
- **Rates:** dividing by a time builds a rate in the operands’ own units: `10 GB / 2 s` is 5 GB/s, `10 GB / 2 min` is 5 GB/min. Rates convert like any unit: `100 Mb/s in MB/s` is 12.5 MB/s.
- **Back to data or time:** `100 MB/s * 1 min` is 6000 MB, and `1 GB / 100 MB/s` is 10 s.
- **Frequency:** `Hz` is 1/s, with `kHz`, `MHz`, `GHz`, `THz` and `rpm`. A plain number divided by a time shows as a frequency, and a plain number divided by a frequency as a time. The SI prefix carries over: `1 / 1 GHz` is 1 ns, `2 / 1 kHz` is 2 ms, `1 / 1 ms` is 1 kHz and `1 / 1 ns` is 1 GHz. Units without a prefix give Hz or seconds: `60 / 1 min` is 1 Hz, `1 / 50 Hz` is 0.02 s, `1 / 1 rpm` is 60 s.
- **Prefixes carry through rates (Marko, 2026-12-19):** data divided by ms, µs or ns, or multiplied by a frequency, is shown per second, and the time's prefix moves onto the data unit: `64 B / 1 ns` is 64 GB/s, `64 B * 1 GHz` is 64 GB/s, `100 MB / 1 ms` is 100 GB/s, `8 b * 2 GHz` is 16 Gb/s. Binary units stay binary and move up while the number reaches 1024: `1 GiB / 1 ms` is 1000 GiB/s, `64 KiB / 1 µs` is 61.04 GiB/s. So the sheet `d = 64B`, `T = 1 ÷ 1GHz`, `bw = d ÷ T` gives 64 B, 1 ns and 64 GB/s. Sums follow the usual precision: `1 Hz + 1 kHz` is 1 kHz at 2 decimals (1001 Hz in Hz).
- **Cancelling:** same-dimension division gives a plain number (`1 GB / 1 MB` is 1000), and `2 m * 3 m` is 6 m².
- **Mixed sums:** adding compatible compound units uses the last operand’s unit (`5 GB/s + 500 MB/s` is 5500 MB/s). Incompatible sums like `1 GB + 1 s` are errors.

All 72 cases for this are in cases\_compound.tsv.

### Currency

- ISO 4217 codes (`USD`, `CAD`), symbols (`$`, `€`, `£`, `¥`, `₽`) and common names (`dollars`, `euro`, `roubles`, `yen`), plus cryptocurrencies (`BTC`).
- The engine takes a rates table as input (`Options.rates`) and never fetches anything itself; the app fetches, caches and passes the table in.
- Sources need no API key, so the open-source app ships without secrets: fiat from ExchangeRate-API's open endpoint (`https://open.er-api.com/v6/latest/USD`, updated daily, attribution required: "Rates by Exchange Rate API" in Settings) and crypto from Coinbase (`https://api.coinbase.com/v2/exchange-rates?currency=USD`, live). Both give units per 1 USD, the table's format. Only crypto codes the engine knows (`BTC`, `ETH`) are taken from Coinbase; fiat comes from ExchangeRate-API.
- When: at app start, and when the app comes back to the foreground, if the cached table is older than 1 hour; and on `refresh_rates`. A failed fetch keeps the previous table. The cache is one file, `rates.json` (`{ asOf, perUsd }`), in the app's data folder.
- `rates_status` reports `live` after a successful fetch in this run, `cache` when the table came from `rates.json`, and `builtin` when there is neither. `asOf` is when the table was fetched.
- The rates code lives in `crates/tallee-rates`: parsing, merging and the cache file are plain functions with tests; the HTTP fetch is behind its `fetch` feature, which the app enables.
- Mixed currencies convert to the last operand’s currency: `$30 CAD + 5 USD - 7EUR` is in euros.
- Money divided by money (Marko, 2026-12-19). In the same currency it is a plain ratio, like any same-unit division: `$10 / $2` is 5 (numi-cli keeps the currency, `$10 / $2` = $5). In two different currencies it is an exchange rate and keeps both codes, without converting: `6 EUR ÷ 6 USD` is 1 EUR/USD, `$10 / €4` is 2.5 USD/EUR. A rate times the currency it is per gives the other currency: `100 USD * 0.93 EUR/USD` is € 93. Money divided by a plain number or a time keeps its unit (`$10 / 2` = $5, `$100 / 4 h` = $25/h).

### Dates and time

- `today`, `tomorrow`, `yesterday` give dates (`2026-12-17`); `now` and `time` give date and time (`2026-12-17 07:38:43`).
- Dates plus or minus durations: `today + 3 days`. Date minus date gives a duration. Two times minus each other give the difference between their wall clocks in hours (Marko, 2026-12-19): `London time - New York time` is 5 h.
- Time zones: a place or zone before or after `time` (`PST time`, `New York time`, `Time in Madrid`), and conversions like `2:30 pm HKT in Berlin`. The engine takes the current time as input and carries the IANA time-zone database (built in, so it works offline).
- Places follow daylight saving at the current time. On 1 July 2026 at 12:00 UTC, `London time` is 13:00 (UTC+1) and `New York time` 08:00 (UTC−4); on 15 January 2026 at 12:00 UTC they are 12:00 and 07:00. `Sydney time` is UTC+11 in January and UTC+10 in July. Zone abbreviations are fixed offsets, whatever the season: `PST` is always UTC−8, `PDT` UTC−7, `CET` UTC+1, `CEST` UTC+2.
- A clock time with a place (`2:30 pm New York in Berlin`) uses each place's offset on the current date: in July that is 20:30.
- `fromunix(1446587186)` gives a date and time in UTC. The app formats dates by locale (the Mac shows 3. 11. 2015., 21:46); the test CLI prints 2015-11-03 21:46.

### Sheet context (multi-line)

- Variables: `v = $20` then `v times 7`. Names have no spaces and don’t start with a digit. A name may be a unit symbol (Marko, 2026-12-19): after `K = 256`, `16 × K` is 4096. After a number the name is still the unit, so `300 K in °C` is 26.85 °C and `2 m` is 2 metres even when `K` and `m` are variables. Function names and keywords can’t be variables.
- `prev` is the previous line’s result. `sum`/`total` and `average`/`avg` cover the lines above, back to the last empty line. Header, comment and error lines are skipped, and so are earlier `sum`/`average` lines, so a `sum` line followed by `average` averages the same lines: `10`, `20`, `30`, `sum` (60), `average` (20). `average` divides by the number of value lines; percent lines change the running total but don't count.
- `em` and `ppi` are ordinary assignable variables that the CSS units read.

`sum` adds the lines above as if joined with `+`, so a percent line applies to the running total. Checked on the Mac:

| Line | Result |
| --- | --- |
| `v = $20` | $20 |
| `v2 = 5%` | 5 % |
| `v times 7 - v2` | $133 |
| `prev - 5%` | $126.35 |
| `sum` | $280.35 ($20 + 5% = $21, then + $133 + $126.35) |

numi-cli can’t test this part because it only reads one line, so these cases are written as expected results from the docs.

## Engine API

The engine is a pure library with no I/O, so the same code runs inside the Tauri app (desktop and Android), the test CLI and anything later. Everything that changes over time (clock, rates, time zones) is passed in. This section is the contract between the engine and the front end: the front end codes against it, and a change to it is a spec change. `tallee_engine::API_VERSION` (now `4`; version 2 added `percent_meaning`, version 3 `number_format`, version 4 made `#` the only comment mark and `//` floor division) goes up whenever it changes.

### Rust API (crate `tallee-engine`)

```rust
pub const API_VERSION: u32 = 4;

pub fn evaluate_sheet(text: &str, options: &Options) -> Vec<LineResult>; // one per line, same order
pub fn evaluate_line(text: &str, options: &Options) -> LineResult;       // a one-line sheet; the test CLI uses it

pub struct Options {
    pub decimal_separator: DecimalSeparator, // Point | Comma (default Point)
    pub precision: u32,                      // decimal places shown (default 2)
    pub group_thousands: bool,               // 1,234,567.89 (default false; the app sets true, the CLI leaves it off)
    pub now: i64,                            // Unix seconds, UTC
    pub utc_offset_minutes: i64,             // the device's local zone right now
    pub rates: Option<Rates>,                // None = the built-in snapshot
    pub percent_meaning: PercentMeaning,     // Percent | Modulo (default Percent): what `%` means before a value
    pub number_format: NumberFormat,         // Auto | Scientific | Engineering (default Auto): how numbers are shown
}

pub struct Rates {
    pub as_of: i64,                          // Unix seconds the rates were fetched
    pub per_usd: BTreeMap<String, String>,   // ISO code -> units per 1 USD as a decimal string ("EUR" -> "0.9359")
}

pub struct LineResult {
    pub kind: LineKind,               // Empty | Header | Comment | Value | Error (Comment is not produced since v4)
    pub display: String,              // what the results column shows; "" unless kind is Value
    pub error: Option<EvalError>,     // Syntax | Math, only when kind is Error (the app shows nothing)
    pub value: Option<Value>,         // the raw result, for copy, history and the app's own formatting
    pub spans: Vec<Span>,             // syntax colouring for the line's text; set for every kind
}
// LineResult::display() -> &str returns "error" for errors, as the test CLI prints

pub struct Value {
    pub kind: ValueKind,              // Number | Percent | Date | DateTime | Time
    pub number: Option<String>,       // exact decimal, "." as the mark, no grouping ("1234.5")
    pub unit: Option<String>,         // display symbol ("km/h", "€", "°C"); None for plain numbers
    pub unix: Option<i64>,            // Date, DateTime and Time: the instant (Date: midnight UTC)
}

pub struct Span {
    pub start: u32,                   // UTF-16 code units from the start of the line,
    pub end: u32,                     // so they map straight onto a JavaScript string
    pub kind: SpanKind,
}
pub enum SpanKind {
    Number, Unit, Currency, Operator, Keyword, Function, Constant, Variable,
    Label, Comment, Header, Quoted, Unknown,
}
```

- **Spans** cover what the reader sees: numbers, unit and currency words and symbols, operators and operator words (`plus`, `in`, `of`), keywords (`prev`, `sum`, `today`), functions, constants, variables, a label before `:`, `#` comments (a whole `#` line is a `Header` span) and `"quoted"` text. Whitespace is not covered. `Unknown` marks words the parser skipped, so the editor can dim them.
- **Dates and locale:** the engine prints dates as ISO (`2026-12-19`, `2026-12-19 09:41:58`). The app may reformat from `value.unix` to the device locale. Thousands grouping uses `,` in point mode and `.` in comma mode.
- **Rates:** the app fetches and caches rates (fiat several times a day, crypto hourly) and passes the latest table in; the engine never fetches. A code missing from the table falls back to the built-in snapshot. With `rates: None` the built-in snapshot is used, so the first launch works offline.
- **Errors** never panic and never abort the sheet: a bad line is `kind: Error`, and later lines still evaluate (they can't use its value).
- **Cost:** every edit re-runs the whole sheet. A 200-line sheet takes about 1.2 ms on a desktop CPU; the target is under 5 ms on a mid-range phone.

### Tauri commands (app shell)

The Tauri 2 app links the engine directly (no sidecar). Its Rust side exposes these commands; JSON fields are camelCase, enums are lowercase strings, and `null` stands for `None`.

```ts
// Engine
invoke('evaluate_sheet', { text: string, options: EngineOptions }): Promise<LineResult[]>
invoke('engine_info'): Promise<{ apiVersion: number, engineVersion: string }>

type EngineOptions = {
  decimalSeparator: 'point' | 'comma', precision: number, groupThousands: boolean,
  percentMeaning: 'percent' | 'modulo',   // optional; 'percent' when left out
  numberFormat: 'auto' | 'scientific' | 'engineering', // optional; 'auto' when left out
  // now, utcOffsetMinutes and rates are filled in by the Rust side from the
  // clock and the rates cache; the front end does not send them
}
type LineResult = {
  kind: 'empty' | 'header' | 'comment' | 'value' | 'error',
  display: string, error: 'syntax' | 'math' | null,
  value: { kind: 'number' | 'percent' | 'date' | 'datetime' | 'time',
           number: string | null, unit: string | null, unix: number | null } | null,
  spans: { start: number, end: number, kind: string }[],   // kind: 'number', 'unit', ...
}

// Rates (the Rust side fetches, caches on disk and feeds evaluate_sheet)
invoke('rates_status'): Promise<{ asOf: number | null, source: 'live' | 'cache' | 'builtin' }>
invoke('refresh_rates'): Promise<{ asOf: number | null, source: 'live' | 'cache' | 'builtin' }>
```

- The front end calls `evaluate_sheet` on every edit, debounced to one call per animation frame, and draws `display` on each line's row and `spans` as CodeMirror decorations.
- Sheets, history and settings storage are app commands too, owned by the app and specified with the side panel; they don't touch the engine.

```ts
// Storage: files in the app's data folder. `name` is a relative path of one or
// two parts joined by '/', each made of letters, digits, '-', '_' and '.' and not
// starting with '.' (e.g. 'sheets/ab12.numi'); anything else is rejected.
invoke('storage_read', { name: string }): Promise<string | null>        // null if missing
invoke('storage_write', { name: string, data: string }): Promise<void>  // atomic replace
invoke('storage_delete', { name: string }): Promise<void>               // missing is fine
invoke('storage_list', { dir: string }): Promise<{ name: string, modified: number }[]>  // modified: Unix ms
```

The front end keeps the sheet and history logic (`src/panel`) and uses these four commands as a disk, so the same store code runs over browser storage in the dev build and over these files in the app.
- The engine crate gets an optional `serde` feature so the app serializes these types directly instead of copying them.

### Test CLI and determinism

- **Test CLI:** `tallee` (crates/tallee-cli) takes the same arguments as numi-cli (`-p`, `-l`, `--decimal ,`, one expression) so the harness can run both side by side.
- **Determinism:** with the same inputs, the same output, always. The harness pins `now` and the rates table so date and currency cases stop being flaky.

## Testing and known numi-cli deviations

The suite has 3,125 point-mode cases, plus a comma-mode copy of each one and 24 cases written in comma form, about 6,000 runs in all. A full run takes about 50 seconds on 16 threads.

Most cases are generated with an independent reference answer, worked out from public unit definitions, percent formulas and plain maths rather than from numi-cli. Answers checked on Marko’s Mac override both. Where numi-cli agrees with the reference (2,577 cases), it is the expected answer. Where it doesn’t (548 cases, tagged `cli-bug`), the reference wins. Run against itself, numi-cli fails exactly those 548. Cases for behavior the Mac app lacks (speed units, log x, n!) are tagged addition.

| Category | Cases | Differs from numi-cli |
| --- | --- | --- |
| Arithmetic, precedence, powers, mod, word operators, bitwise | 901 | 6 |
| Number bases and scales | 248 | 34 |
| Percentages | 222 | 0 |
| Functions, including degrees | 259 | 114 |
| Units (length, area, volume, mass, temperature, data, time, angle, speed, CSS) | 1,056 | 353 |
| Currency and dates (rates and clock; format checked only) | 239 | 1 |
| Labels, comments, variables, constants, errors | 200 | 40 |

Comparison ignores trailing zeros (20.00 matches 20); `--strict` turns that off.

Examples where the spec differs from numi-cli 0.18:

| Area | Input | numi-cli 0.18 | Spec expects |
| --- | --- | --- | --- |
| Division by zero | `1/0` | crashes | error |
| Scientific input | `1.5e-3 * 2` | 2.72 (reads `e` as the constant) | 3E-3 |
| Implicit multiply | `6 (3)`, `2 pi` | 6, 2 | 18, 2 (as on the Mac) |
| Hex input | `0x1F` | 0 °F | 0x1f |
| Logs, factorial | `log 100`, `fact 5` | error, 5 | 2, 120 |
| Trig in degrees | `sin(30°)` | -0.99 ° | 0.5 |
| Inverse trig | `arctan 1` | 1 | 45 ° |
| Dates | `fromunix(1446587186)` | 1446587186 | 2015-11-03 21:46:26 |
| Data units | `5 GB in MB` | 5 | 5000 MB |
| CSS units | `12 pt in px` | 12 pt | 16 px |
| Speed | `60 mph in km/h` | 60 km | 96.56 km/h |
| Time units | `1 year in days` | 2555 day | 365 day |
| SI prefix case | `2 picometers` | 2 Pm | 2 pm |
| Time zones | `New York time` | local time, zone ignored | New York time |
| Trailing junk | `2+` | 2 | 2 (the Mac does the same, so not a bug) |
| Hex plus decimal | `0x56d0 + 49` | 49 day | 0x5701 (result takes the last base) |
| Roots | `root 2 (8)` | 2 | 2.83 |

The full list is in the cases file.

### Files (in this repo)

- `spec/cases/cases_*.tsv`: the source cases. `cases_core.tsv` (hand-written from the docs and Mac checks), `cases_generated.tsv` (generated), `cases_comma.tsv` (comma mode), `cases_compound.tsv` (data ladder, rates, Hz, compound units).
- `spec/cases/golden.tsv`: every case with its expected answer resolved (numi-cli 0.18 output, or the spec override), comma variants expanded. CI runs the engine against this file, so it needs no numi-cli. Regenerate with `tools/harness/resolve_golden.py`.
- `spec/cases/passing.txt`: the ratchet. Cases listed here must pass in CI.
- `tools/harness/numi_diff.py`: side-by-side harness, `python3 -I tools/harness/numi_diff.py --oracle numi-cli --candidate target/release/tallee spec/cases/cases_*.tsv --comma`
- `tools/harness/gen_cases.py` and `build_cases.py`: regenerate the cases (fixed seed) and recheck numi-cli against the reference.

## Open questions for Marko

- [ ] Target: decided, the Mac app. numi-cli is the reference only where it agrees with the Mac app and the docs.
- [ ] Mac test sheet: done on 2026-12-19 and folded into this spec. Still open: time zones gave no result on the Mac, and units the Mac lacks but its docs list (hand) follow the docs.
- [ ] Engine language and app stack: decided, a Rust engine and a Tauri 2 app, one codebase for every OS.
- [ ] Are Numi’s JavaScript plugins needed in the first version?
