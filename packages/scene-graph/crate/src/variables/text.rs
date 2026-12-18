//! A variable's value as text and as true or false, as Figma reads them, following
//! `packages/scene-graph/src/variables/text.ts`.

use super::Literal;

/// The text a value shows as text content: a string as it is, and a number or boolean as Figma
/// writes it. A formula's `text()` and a `+` that joins text write numbers the same way.
pub fn variable_text(value: &Literal) -> Option<String> {
    match value {
        Literal::String(text) => Some(text.clone()),
        Literal::Boolean(value) => Some(value.to_string()),
        Literal::Number(value) if value.is_finite() => Some(number_text(*value)),
        _ => None,
    }
}

/// How near zero a value must be for Figma to write it as 0.
const ZERO_TOLERANCE: f64 = 1e-6;

/// A number as Figma writes it as text, read at the 32-bit precision Figma stores: within a
/// millionth of zero as 0, a whole number as that integer clamped to 32 bits, and anything else
/// with two decimals, its sign kept and an exact tie rounded to even, as C's `%.2f` does (0.125
/// is "0.12", 0.999 is "1.00", -0.004 is "-0.00").
#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "Figma stores the number in 32 bits; a whole one is clamped to i32 first, and the \
              hundredths of the rest are positive and below 2^30"
)]
fn number_text(input: f64) -> String {
    let value = f64::from(input as f32);
    if value.abs() < ZERO_TOLERANCE {
        return "0".to_owned();
    }
    if value.fract() == 0.0 {
        return (value.clamp(f64::from(i32::MIN), f64::from(i32::MAX)) as i32).to_string();
    }
    // A 32-bit number with a fraction is below 2^23, so its hundredths fit in a u64.
    let scaled = value.abs() * 100.0;
    let floor = scaled.floor();
    let cents = if scaled - floor == 0.5 {
        floor + floor % 2.0
    } else {
        scaled.round()
    } as u64;
    let sign = if value < 0.0 { "-" } else { "" };
    format!("{sign}{}.{:02}", cents / 100, cents % 100)
}

/// Text Figma reads as false besides the empty string, ignoring case and surrounding spaces.
const FALSE_WORDS: [&str; 3] = ["false", "no", "off"];

/// Whether Figma reads a value as true, as a formula's `truthy()` and a visibility binding do: a
/// number other than 0, and text other than "", "false", "no" or "off".
pub fn variable_truthy(value: &Literal) -> Option<bool> {
    match value {
        Literal::Boolean(value) => Some(*value),
        Literal::Number(value) => Some(*value != 0.0),
        Literal::String(text) => {
            Some(!text.is_empty() && !FALSE_WORDS.contains(&text.trim().to_lowercase().as_str()))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // What Figma resolved for each, pasted into Figma desktop on 2026-10-20
    // (`packages/scene-graph/tests/variables/functions.test.ts`).
    #[test]
    fn writes_numbers_as_figma_does() {
        for (number, text) in [
            (1.5, "1.50"),
            (0.125, "0.12"),
            (100.0, "100"),
            (3.0, "3"),
            (0.999, "1.00"),
            (-0.004, "-0.00"),
            (2.000_000_2, "2.00"),
            (0.000_000_1, "0"),
            (3e10, "2147483647"),
        ] {
            assert_eq!(number_text(number), text, "{number}");
        }
    }

    #[test]
    fn reads_text_as_true_or_false_as_figma_does() {
        for (text, truthy) in [
            ("", false),
            ("a", true),
            ("0", true),
            ("false", false),
            ("False", false),
            (" false", false),
            ("no", false),
            ("OFF", false),
            ("null", true),
            (" ", true),
            ("n o", true),
        ] {
            assert_eq!(
                variable_truthy(&Literal::String(text.to_owned())),
                Some(truthy),
                "{text:?}"
            );
        }
        assert_eq!(variable_truthy(&Literal::Number(-1.0)), Some(true));
        assert_eq!(variable_truthy(&Literal::Number(0.0)), Some(false));
    }
}
