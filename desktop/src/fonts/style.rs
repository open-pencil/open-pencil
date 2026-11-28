//! The standard weight names, which name a face its font gives no name.

/// Style names by the weight each stands for, lightest first.
const WEIGHT_STYLES: [(f32, &str); 9] = [
    (100.0, "Thin"),
    (200.0, "ExtraLight"),
    (300.0, "Light"),
    (400.0, "Regular"),
    (500.0, "Medium"),
    (600.0, "SemiBold"),
    (700.0, "Bold"),
    (800.0, "ExtraBold"),
    (900.0, "Black"),
];

/// The named weight nearest to `weight`; a tie goes to the lighter name.
pub fn named_weight(weight: f32) -> f32 {
    WEIGHT_STYLES
        .iter()
        .map(|(named, _)| *named)
        .min_by(|a, b| (a - weight).abs().total_cmp(&(b - weight).abs()))
        .unwrap_or(400.0)
}

/// The style name for a named weight, such as `SemiBold Italic` for 600 italic.
pub fn style_name(weight: f32, italic: bool) -> String {
    let named = named_weight(weight);
    let name = WEIGHT_STYLES
        .iter()
        .find(|(candidate, _)| *candidate == named)
        .map_or("Regular", |(_, name)| name);
    if italic {
        format!("{name} Italic")
    } else {
        name.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_faces_by_the_nearest_weight() {
        assert_eq!(style_name(400.0, false), "Regular");
        assert_eq!(style_name(450.0, false), "Regular");
        assert_eq!(style_name(510.0, false), "Medium");
        assert_eq!(style_name(700.0, true), "Bold Italic");
    }
}
