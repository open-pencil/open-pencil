//! A record's effects as the scene graph models them (`convertEffects` in
//! `packages/fig/src/node-change/paint.ts`). Types it does not model stay out.

use open_pencil_fig::model::{
    BlendMode, BlurOpType, Color, Effect as Saved, EffectType, NoiseType, Vector,
};
use serde::Serialize;

use super::finite;
use super::paint::{BLACK, Shader};

/// The most Figma lets a grain size be on either axis.
const MAX_GRAIN_SIZE: f64 = 100.0;

const UNSET_GRAIN_SIZE: f64 = 1.0;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Glass {
    pub refraction: f64,
    pub depth: f64,
    pub light_angle: f64,
    pub light_intensity: f64,
    pub dispersion: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Noise {
    pub noise_type: NoiseType,
    pub noise_size: Vector,
    pub density: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub secondary_color: Option<Color>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub opacity: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seed: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Texture {
    pub noise_size: Vector,
    pub clip_to_shape: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seed: Option<u32>,
}

/// A progressive blur's ramp, in fractions of the layer's box.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progressive {
    pub start_radius: f64,
    pub start_offset: Vector,
    pub end_offset: Vector,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Effect {
    pub r#type: &'static str,
    pub color: Color,
    pub offset: Vector,
    pub radius: f64,
    pub spread: f64,
    pub visible: bool,
    pub blend_mode: BlendMode,
    pub show_shadow_behind_node: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub glass: Option<Glass>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub noise: Option<Noise>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub texture: Option<Texture>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progressive: Option<Progressive>,
    #[serde(flatten)]
    pub shader: Shader,
}

/// The scene graph's name for an effect type it models.
fn modeled(ty: Option<&EffectType>) -> Option<&'static str> {
    Some(match ty? {
        EffectType::DropShadow => "DROP_SHADOW",
        EffectType::InnerShadow => "INNER_SHADOW",
        EffectType::BackgroundBlur => "BACKGROUND_BLUR",
        EffectType::ForegroundBlur => "FOREGROUND_BLUR",
        EffectType::Glass => "GLASS",
        EffectType::Noise => "NOISE",
        EffectType::Grain => "TEXTURE",
        // A Figma shader effect, kept for Figma; OpenPencil draws the layer as it is.
        EffectType::Custom => "SHADER",
        _ => return None,
    })
}

/// `value` held within Figma's range for it, or `fallback` where a file stores no number there:
/// a damaged record must not reach the renderer as NaN.
fn within(value: Option<f64>, fallback: f64, max: f64) -> f64 {
    finite(value).map_or(fallback, |value| value.clamp(0.0, max))
}

fn grain_size(size: Option<&Vector>) -> Vector {
    let axis = |value| within(value, UNSET_GRAIN_SIZE, MAX_GRAIN_SIZE);
    Vector {
        x: axis(size.map(|size| size.x)),
        y: axis(size.map(|size| size.y)),
    }
}

/// A noise effect's grain; only a duotone keeps a second color, only a multitone an opacity.
fn noise(effect: &Saved) -> Noise {
    let noise_type = effect.noise_type.clone().unwrap_or(NoiseType::Monotone);
    // A duotone without a second color draws both tones in its first, as the renderer does.
    let secondary_color = (noise_type == NoiseType::Duotone).then(|| {
        effect
            .secondary_color
            .clone()
            .or_else(|| effect.color.clone())
            .unwrap_or(BLACK)
    });
    Noise {
        secondary_color,
        opacity: (noise_type == NoiseType::Multitone).then(|| within(effect.opacity, 1.0, 1.0)),
        noise_type,
        noise_size: grain_size(effect.noise_size.as_ref()),
        density: within(effect.density, 0.0, 1.0),
        seed: effect.seed,
    }
}

/// A glass effect's lens from the archive's names for its fields.
fn glass(effect: &Saved) -> Glass {
    Glass {
        refraction: effect.refraction_intensity.unwrap_or(0.0),
        depth: effect.refraction_radius.unwrap_or(1.0),
        light_angle: effect.specular_angle.unwrap_or(0.0),
        light_intensity: effect.specular_intensity.unwrap_or(0.0),
        dispersion: effect.chromatic_aberration.unwrap_or(0.0),
    }
}

/// A blur's ramp, top center to bottom center where the archive leaves it out.
fn progressive(effect: &Saved) -> Progressive {
    let offset = |offset: &Option<Vector>, y| offset.clone().unwrap_or(Vector { x: 0.5, y });
    Progressive {
        start_radius: effect.start_radius.unwrap_or(0.0),
        start_offset: offset(&effect.start_offset, 0.0),
        end_offset: offset(&effect.end_offset, 1.0),
    }
}

fn effect(saved: &Saved) -> Option<Effect> {
    let ty = saved.r#type.as_ref();
    let blurs = matches!(
        ty,
        Some(EffectType::ForegroundBlur | EffectType::BackgroundBlur)
    );
    let ramps = blurs && saved.blur_op_type == Some(BlurOpType::Progressive);
    Some(Effect {
        r#type: modeled(ty)?,
        color: saved.color.clone().unwrap_or(BLACK),
        offset: saved.offset.clone().unwrap_or(Vector { x: 0.0, y: 0.0 }),
        radius: saved.radius.unwrap_or(0.0),
        spread: saved.spread.unwrap_or(0.0),
        visible: saved.visible.unwrap_or(true),
        blend_mode: saved.blend_mode.clone().unwrap_or(BlendMode::Normal),
        show_shadow_behind_node: saved.show_shadow_behind_node.unwrap_or(true),
        glass: (ty == Some(&EffectType::Glass)).then(|| glass(saved)),
        noise: (ty == Some(&EffectType::Noise)).then(|| noise(saved)),
        texture: (ty == Some(&EffectType::Grain)).then(|| Texture {
            noise_size: grain_size(saved.noise_size.as_ref()),
            clip_to_shape: saved.clip_to_shape.unwrap_or(true),
            seed: saved.seed,
        }),
        progressive: ramps.then(|| progressive(saved)),
        shader: if ty == Some(&EffectType::Custom) {
            Shader::of(
                saved.custom_effect_id.as_deref(),
                saved.component_prop_assignments.as_ref(),
            )
        } else {
            Shader::default()
        },
    })
}

pub(super) fn effects(saved: Option<&Vec<Saved>>) -> Vec<Effect> {
    saved
        .map(|saved| saved.iter().filter_map(effect).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn saved(ty: EffectType) -> Saved {
        Saved {
            r#type: Some(ty),
            ..Saved::default()
        }
    }

    #[test]
    fn leaves_out_effects_the_scene_graph_does_not_model() {
        let kept = effects(Some(&vec![
            saved(EffectType::Repeat),
            saved(EffectType::Grain),
        ]));
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].r#type, "TEXTURE");
        assert!(kept[0].texture.is_some());
    }

    #[test]
    fn holds_a_damaged_grain_within_range() {
        let grain = noise(&Saved {
            noise_type: Some(NoiseType::Duotone),
            noise_size: Some(Vector {
                x: f64::NAN,
                y: 900.0,
            }),
            density: Some(-1.0),
            ..Saved::default()
        });
        assert_eq!((grain.noise_size.x, grain.noise_size.y), (1.0, 100.0));
        assert_eq!(grain.density, 0.0);
        assert_eq!(grain.secondary_color, Some(BLACK));
        assert_eq!(grain.opacity, None);
    }
}
