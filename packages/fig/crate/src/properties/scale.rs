//! Distances an instance's uniform scale multiplies (`packages/fig/src/instance-overrides/scale/`).

use crate::model::{
    GUIDGridTrackSizeMap, GridTrackSizingType, Matrix4f, NodeChange, Number, NumberUnits, Vector,
    unshared,
};

/// A length times an instance's scale, as Figma computes it: both at single precision, and the
/// product rounded to single precision, as a file stores it. Figma multiplies at every instance
/// level, so nested scales give its value only when applied one level at a time, innermost
/// first. A scale of 1 leaves the length as it is (`scaledAtFloat32`).
#[must_use]
#[expect(
    clippy::cast_possible_truncation,
    reason = "Figma multiplies and stores lengths in 32 bits"
)]
pub fn scaled_length(length: f64, scale: f64) -> f64 {
    if scale == 1.0 {
        return length;
    }
    f64::from(length as f32 * scale as f32)
}

/// A length taken through nested instances' scales, innermost first, one level at a time
/// (`scaledThroughFloat32`).
#[must_use]
pub fn scaled_through(length: f64, scales: &[f64]) -> f64 {
    scales
        .iter()
        .fold(length, |length, &scale| scaled_length(length, scale))
}

/// A text length Figma stores at single precision (`scaledAtFloat32`).
fn times_f32(value: &mut f64, factor: f64) {
    *value = scaled_length(*value, factor);
}

fn times(value: &mut Option<f64>, factor: f64) {
    if let Some(value) = value {
        *value *= factor;
    }
}

fn times_vector(vector: &mut Option<Vector>, factor: f64) {
    if let Some(vector) = vector {
        vector.x *= factor;
        vector.y *= factor;
    }
}

/// A text length given in pixels; one in percent or raw is not a distance.
fn times_pixels(number: Option<&mut Number>, factor: f64) {
    if let Some(number) = number
        && number.units == NumberUnits::Pixels
    {
        times_f32(&mut number.value, factor);
    }
}

/// A decoration length or an origin given in pixels, at double precision as the reader scales it
/// (`scaleTextLengths`, `scaleDepth`); one in percent or Figma's Auto is not a distance.
fn times_exact_pixels(number: Option<&mut Number>, factor: f64) {
    if let Some(number) = number
        && number.units == NumberUnits::Pixels
    {
        number.value *= factor;
    }
}

/// The fixed tracks of a grid; the others share room or fit their layers (`scaleTrackSizes`).
fn times_fixed_tracks(sizes: Option<&mut GUIDGridTrackSizeMap>, factor: f64) {
    let tracks = sizes.into_iter().flat_map(|sizes| &mut sizes.entries);
    for track in tracks
        .flatten()
        .filter_map(|entry| unshared(&mut entry.track_size))
    {
        let sizings = [&mut track.min_sizing, &mut track.max_sizing];
        for sizing in sizings.into_iter().filter_map(unshared) {
            if sizing.r#type == Some(GridTrackSizingType::Fixed) {
                times(&mut sizing.value, factor);
            }
        }
    }
}

/// A record's length field, by its accessor.
type Length = fn(&mut NodeChange) -> Option<&mut f64>;

/// Multiplies the distances of one layer by an instance's uniform scale (`scale/layout.ts`),
/// leaving its size and position to the page-wide replay.
pub fn scale(props: &mut NodeChange, factor: f64) {
    scale_text(props, factor);
    let lengths: [Length; 15] = [
        NodeChange::stroke_weight_mut,
        NodeChange::corner_radius_mut,
        NodeChange::rectangle_top_left_corner_radius_mut,
        NodeChange::rectangle_top_right_corner_radius_mut,
        NodeChange::rectangle_bottom_left_corner_radius_mut,
        NodeChange::rectangle_bottom_right_corner_radius_mut,
        NodeChange::stack_padding_mut,
        NodeChange::stack_spacing_mut,
        NodeChange::stack_counter_spacing_mut,
        NodeChange::stack_horizontal_padding_mut,
        NodeChange::stack_vertical_padding_mut,
        NodeChange::stack_padding_right_mut,
        NodeChange::stack_padding_bottom_mut,
        NodeChange::grid_row_gap_mut,
        NodeChange::grid_column_gap_mut,
    ];
    for length in lengths {
        if let Some(length) = length(props) {
            *length *= factor;
        }
    }
    times_fixed_tracks(props.grid_columns_sizing_mut(), factor);
    times_fixed_tracks(props.grid_rows_sizing_mut(), factor);
    // Size limits, whose unset axes are zero or infinite and stay so.
    if let Some(limit) = props.min_size_mut() {
        times_vector(&mut limit.value, factor);
    }
    if let Some(limit) = props.max_size_mut() {
        times_vector(&mut limit.value, factor);
    }
    for dash in props.dash_pattern_mut().into_iter().flatten() {
        *dash *= factor;
    }
    for effect in props.effects_mut().into_iter().flatten() {
        times_vector(&mut effect.offset, factor);
        times(&mut effect.radius, factor);
        times(&mut effect.spread, factor);
    }
    scale_depth(props, factor);
}

fn times_matrix(matrix: &mut Matrix4f, factor: f64) {
    for moved in [&mut matrix.m03, &mut matrix.m13, &mut matrix.m23] {
        *moved *= factor;
    }
    for shrunk in [&mut matrix.m30, &mut matrix.m31, &mut matrix.m32] {
        *shrunk /= factor;
    }
}

/// Depths, perspectives, and origins in pixels; a layer's turns stay (`scaleDepth`).
fn scale_depth(props: &mut NodeChange, factor: f64) {
    if let Some(value) = props
        .transform3d_mut()
        .and_then(|transform| unshared(&mut transform.value))
    {
        if let Some(fixed) = unshared(&mut value.fixed_order_transform3d) {
            times(&mut fixed.translate_z, factor);
        }
        let functions = value.transform_functions.iter_mut().flatten();
        for value in functions.filter_map(|function| unshared(&mut function.value)) {
            if let Some(matrix) = &mut value.matrix3d {
                times_matrix(matrix, factor);
            }
            times(&mut value.perspective, factor);
            times(&mut value.translate_value, factor);
        }
    }
    if let Some(origin) = props.transform_origin_mut() {
        times_exact_pixels(origin.x.as_mut(), factor);
        times_exact_pixels(origin.y.as_mut(), factor);
    }
    if let Some(scene) = props.scene3d_mut() {
        // Below zero there is no perspective, which stays none.
        if scene.perspective.is_some_and(|distance| distance > 0.0) {
            times(&mut scene.perspective, factor);
        }
        if let Some(origin) = &mut scene.perspective_origin {
            times_exact_pixels(Some(&mut origin.x), factor);
            times_exact_pixels(Some(&mut origin.y), factor);
        }
    }
}

/// Positional text data, not font identity or glyph outlines (`scaleTextLayout`).
fn scale_text(props: &mut NodeChange, factor: f64) {
    if let Some(size) = props.font_size_mut() {
        times_f32(size, factor);
    }
    for length in [
        NodeChange::paragraph_spacing_mut as Length,
        NodeChange::paragraph_indent_mut,
        NodeChange::list_spacing_mut,
    ] {
        if let Some(length) = length(props) {
            *length *= factor;
        }
    }
    times_pixels(props.line_height_mut(), factor);
    times_pixels(props.letter_spacing_mut(), factor);
    times_exact_pixels(props.text_decoration_thickness_mut(), factor);
    times_exact_pixels(props.text_underline_offset_mut(), factor);
    let ranges = props
        .text_data_mut()
        .and_then(|text| text.style_override_table.as_mut());
    for range in ranges.into_iter().flatten() {
        scale_text(range, factor);
    }
    let Some(derived) = props.derived_text_data_mut() else {
        return;
    };
    times_vector(&mut derived.layout_size, factor);
    times(&mut derived.truncated_height, factor);
    for glyph in derived.glyphs.iter_mut().flatten() {
        times_vector(&mut glyph.position, factor);
        if let Some(size) = &mut glyph.font_size {
            times_f32(size, factor);
        }
    }
    for baseline in derived.baselines.iter_mut().flatten() {
        times_vector(&mut baseline.position, factor);
        for length in [
            &mut baseline.width,
            &mut baseline.line_height,
            &mut baseline.line_ascent,
            &mut baseline.line_y,
        ] {
            times(length, factor);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use super::*;
    use crate::model::{
        FixedOrderTransform3d, OptionalVector, Scene3d, Transform3d, TransformOrigin,
        TransformSchemaValue,
    };

    fn pixels(value: f64) -> Option<Number> {
        Some(Number {
            value,
            units: NumberUnits::Pixels,
        })
    }

    /// An instance's record saves its own lengths in placed units, so every field its scale
    /// multiplies is one the record gives back afterwards.
    #[test]
    fn an_instance_record_restores_every_length_its_scale_multiplies() {
        let limit = || {
            Some(OptionalVector {
                value: Some(Vector { x: 80.0, y: 40.0 }),
            })
        };
        let mut props = NodeChange::default();
        props.set_min_size(limit());
        props.set_max_size(limit());
        props.set_paragraph_spacing(Some(8.0));
        props.set_paragraph_indent(Some(4.0));
        props.set_list_spacing(Some(2.0));
        props.set_text_decoration_thickness(pixels(1.0));
        props.set_text_underline_offset(pixels(3.0));
        props.set_transform3d(Some(Transform3d {
            value: Some(Arc::new(TransformSchemaValue {
                fixed_order_transform3d: Some(Arc::new(FixedOrderTransform3d {
                    translate_z: Some(20.0),
                    ..Default::default()
                })),
                ..Default::default()
            })),
            ..Default::default()
        }));
        props.set_transform_origin(Some(TransformOrigin {
            x: pixels(10.0),
            y: None,
        }));
        props.set_scene3d(Some(Scene3d {
            perspective: Some(400.0),
            ..Default::default()
        }));
        let own = props.clone();
        scale(&mut props, 2.0);
        for value in own.values() {
            let field = value.field();
            assert!(!props.same(&own, field), "{field:?} is not scaled");
            assert!(
                super::super::SCALED_FIELDS.contains(&field),
                "{field:?} is not restored"
            );
        }
    }

    #[test]
    fn decoration_lengths_take_the_double_product_as_the_reader_does() {
        let mut props = NodeChange::default();
        props.set_text_decoration_thickness(pixels(1.1));
        props.set_text_underline_offset(pixels(2.3));
        props.set_line_height(pixels(1.1));
        scale(&mut props, 1.3);
        assert_eq!(
            props.text_decoration_thickness(),
            pixels(1.1 * 1.3).as_ref()
        );
        assert_eq!(props.text_underline_offset(), pixels(2.3 * 1.3).as_ref());
        // Spacing lengths stay at Figma's single precision.
        assert_eq!(
            props.line_height(),
            pixels(scaled_length(1.1, 1.3)).as_ref()
        );
    }
}
