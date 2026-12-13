//! The families the platform draws CSS generic families in, as fontique picks them when Blitz lays
//! a page out, so text imported from a page names the font the page was drawn in.

use fontique::GenericFamily;

/// The generic family a name in a `font-family` list stands for, as Blitz reads it
/// (`stylo_to_parley.rs` in `blitz-dom`): a CSS generic keyword, and the legacy `-apple-system`
/// on Apple platforms and `BlinkMacSystemFont` on macOS as `system-ui`. None for a family's own
/// name.
pub fn css_generic(name: &str) -> Option<GenericFamily> {
    #[cfg(target_vendor = "apple")]
    if name == "-apple-system" {
        return Some(GenericFamily::SystemUi);
    }
    #[cfg(target_os = "macos")]
    if name == "BlinkMacSystemFont" {
        return Some(GenericFamily::SystemUi);
    }
    GenericFamily::parse(name)
}

/// The name documents give a family fontique lists. macOS's system font is the family fontique
/// calls `System Font`, which designers and Figma name SF Pro.
pub fn document_family(family: String) -> String {
    #[cfg(target_os = "macos")]
    if family == "System Font" {
        return "SF Pro".into();
    }
    family
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_css_generic_keywords_in_any_case() {
        assert_eq!(css_generic("sans-serif"), Some(GenericFamily::SansSerif));
        assert_eq!(css_generic("System-UI"), Some(GenericFamily::SystemUi));
        assert_eq!(
            css_generic("ui-monospace"),
            Some(GenericFamily::UiMonospace)
        );
    }

    #[test]
    fn takes_a_family_name_as_no_generic() {
        assert_eq!(css_generic("Inter"), None);
        assert_eq!(css_generic("Helvetica Neue"), None);
    }

    #[test]
    fn reads_the_legacy_system_font_names_where_blitz_does() {
        let system = cfg!(target_vendor = "apple").then_some(GenericFamily::SystemUi);
        assert_eq!(css_generic("-apple-system"), system);
        let blink = cfg!(target_os = "macos").then_some(GenericFamily::SystemUi);
        assert_eq!(css_generic("BlinkMacSystemFont"), blink);
    }

    #[test]
    fn names_the_macos_system_font_sf_pro() {
        let expected = if cfg!(target_os = "macos") {
            "SF Pro"
        } else {
            "System Font"
        };
        assert_eq!(document_family("System Font".into()), expected);
        assert_eq!(document_family("Helvetica".into()), "Helvetica");
    }
}
