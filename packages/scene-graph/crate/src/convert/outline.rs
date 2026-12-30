//! A layer's outlines, which stay in the document's blobs however the layer is placed or sized.

use kurbo::{Affine, Point, Rect};
use open_pencil_fig::Blobs;
use open_pencil_fig::model::{Path, WindingRule};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Winding {
    NonZero,
    EvenOdd,
}

/// An outline: its winding rule, the document blob its path commands are in, and where the layer
/// draws them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outline {
    pub winding_rule: Winding,
    pub commands_blob: u32,
    /// What takes the saved coordinates to the layer's, where they are not the same, as the six
    /// numbers of a canvas transform.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transform: Option<Affine>,
}

impl Outline {
    /// Moves or stretches the outline as it is now.
    pub(crate) fn place(&mut self, by: Affine) {
        self.transform = Some(by * self.transform.unwrap_or_default());
    }
}

pub(super) fn outlines(paths: Option<&Vec<Path>>, blobs: &Blobs<'_>) -> Vec<Outline> {
    paths
        .into_iter()
        .flatten()
        .filter_map(|path| {
            let commands_blob = path.commands_blob?;
            if blobs.get(commands_blob)?.is_empty() {
                return None;
            }
            Some(Outline {
                winding_rule: match path.winding_rule {
                    Some(WindingRule::Odd) => Winding::EvenOdd,
                    _ => Winding::NonZero,
                },
                commands_blob,
                transform: None,
            })
        })
        .collect()
}

/// How many points follow a command, or `None` for one the format does not have.
fn point_count(command: u8) -> Option<usize> {
    match command {
        // Close, move or line, quadratic, cubic.
        0 => Some(0),
        1 | 2 => Some(1),
        3 => Some(2),
        4 => Some(3),
        _ => None,
    }
}

/// Every point of a blob's path commands, control points included, up to an unknown command or one
/// cut short (`readGeometryBlob`).
fn points(mut blob: &[u8]) -> Vec<Point> {
    let mut points = Vec::new();
    while let Some((&command, rest)) = blob.split_first() {
        let Some((coordinates, rest)) =
            point_count(command).and_then(|count| rest.split_at_checked(count * 8))
        else {
            break;
        };
        let (words, _) = coordinates.as_chunks::<4>();
        let numbers = words
            .iter()
            .map(|&word| f64::from(f32::from_le_bytes(word)));
        let numbers: Vec<f64> = numbers.collect();
        points.extend(numbers.as_chunks().0.iter().map(|&[x, y]| Point { x, y }));
        blob = rest;
    }
    points
}

/// The box around every point of the outlines as the file saved them, or `None` without any.
pub(super) fn saved_bounds<'o>(
    outlines: impl IntoIterator<Item = &'o Outline>,
    blobs: &Blobs<'_>,
) -> Option<Rect> {
    outlines
        .into_iter()
        .filter_map(|outline| blobs.get(outline.commands_blob))
        .flat_map(points)
        .map(|point| Rect::from_points(point, point))
        .reduce(|bounds, point| bounds.union(point))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn command(code: u8, coordinates: &[f32]) -> Vec<u8> {
        let coordinates = coordinates.iter().flat_map(|number| number.to_le_bytes());
        std::iter::once(code).chain(coordinates).collect()
    }

    #[test]
    fn reads_points_past_a_close_and_stops_at_a_command_it_cannot_read() {
        let mut blob = command(1, &[1.0, 2.0]);
        blob.extend(command(0, &[]));
        blob.extend(command(3, &[3.0, 4.0, 5.0, 6.0]));
        let read = [(1.0, 2.0), (3.0, 4.0), (5.0, 6.0)].map(Point::from);
        assert_eq!(points(&blob), read);
        let unknown = [blob.clone(), command(9, &[7.0, 8.0])].concat();
        assert_eq!(points(&unknown), read);
        let cut_short = [blob, command(2, &[7.0])].concat();
        assert_eq!(points(&cut_short), read);
    }

    #[test]
    fn stretches_an_outline_where_an_earlier_move_left_it() {
        let mut outline = Outline {
            winding_rule: Winding::NonZero,
            commands_blob: 0,
            transform: None,
        };
        outline.place(Affine::translate((10.0, 0.0)));
        outline.place(Affine::scale_non_uniform(2.0, 3.0));
        let placed = outline.transform.unwrap() * Point::new(1.0, 1.0);
        assert_eq!(placed, Point::new(22.0, 3.0));
    }
}
