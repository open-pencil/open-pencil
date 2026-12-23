//! A record's vector network and outlines (`packages/fig/src/node-change/vector/`).

use open_pencil_fig::model::{
    NodeChange, NodeType, Path, StrokeCap, StrokeJoin, Vector as Point, VectorMirror, WindingRule,
};
use serde::Serialize;

use super::blobs::Blobs;
use super::paint::{Fill, fills};
use super::style_id;
use crate::variables::Id;

/// The style word Figma writes on the one segment a text path starts on.
const TEXT_PATH_START_SEGMENT: u32 = 0x01ff_ffff;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Winding {
    NonZero,
    EvenOdd,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vertex {
    pub x: f64,
    pub y: f64,
    pub handle_mirroring: VectorMirror,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke_cap: Option<StrokeCap>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stroke_join: Option<StrokeJoin>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub corner_radius: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Segment {
    pub start: u32,
    pub end: u32,
    pub tangent_start: Point,
    pub tangent_end: Point,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Region {
    pub winding_rule: Winding,
    pub loops: Vec<Vec<u32>>,
    /// The region's own paints; an empty list fills it with nothing, and `None` with the layer's.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fills: Option<Vec<Fill>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fill_style_id: Option<Id>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Network {
    pub vertices: Vec<Vertex>,
    pub segments: Vec<Segment>,
    pub regions: Vec<Region>,
}

/// An outline: its winding rule and the document blob its path commands are in.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Outline {
    pub winding_rule: Winding,
    pub commands_blob: u32,
}

/// The path a text runs along, in its own space.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextPath {
    pub network: Network,
    pub normalized_size: Point,
    pub t_value: f64,
    pub forward: bool,
    pub start_segment: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Vector {
    pub vector_network: Option<Network>,
    pub fill_geometry: Vec<Outline>,
    pub stroke_geometry: Vec<Outline>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text_path_data: Option<TextPath>,
}

/// Reads a network blob's little-endian words; `None` past its end.
struct Words<'a>(&'a [u8]);

impl Words<'_> {
    fn word(&mut self) -> Option<u32> {
        let (word, rest) = self.0.split_first_chunk()?;
        self.0 = rest;
        Some(u32::from_le_bytes(*word))
    }

    fn number(&mut self) -> Option<f64> {
        self.word().map(|word| f64::from(f32::from_bits(word)))
    }

    fn point(&mut self) -> Option<Point> {
        Some(Point {
            x: self.number()?,
            y: self.number()?,
        })
    }

    /// `count` items that `read` reads, each at least a word, so a damaged count larger than the
    /// blob ends the read instead of reserving memory for it.
    fn list<T>(
        &mut self,
        count: u32,
        mut read: impl FnMut(&mut Self) -> Option<T>,
    ) -> Option<Vec<T>> {
        if count as usize > self.0.len() / size_of::<u32>() {
            return None;
        }
        (0..count).map(|_| read(self)).collect()
    }
}

/// The network a blob holds and each segment's style word; `None` for a damaged one. `table` names
/// the styles of its vertices and regions.
fn read_network(blob: &[u8], table: Option<&Vec<NodeChange>>) -> Option<(Network, Vec<u32>)> {
    // Of entries sharing an id, the last names it.
    let style = |id: u32| table?.iter().rfind(|style| style.style_id() == Some(id));
    let mut words = Words(blob);
    let counts = [words.word()?, words.word()?, words.word()?];
    let vertices = words.list(counts[0], |words| {
        let style = style(words.word()?);
        let Point { x, y } = words.point()?;
        Some(Vertex {
            x,
            y,
            handle_mirroring: style
                .and_then(|style| style.handle_mirroring().cloned())
                .unwrap_or(VectorMirror::None),
            stroke_cap: style.and_then(|style| style.stroke_cap().cloned()),
            stroke_join: style.and_then(|style| style.stroke_join().cloned()),
            corner_radius: style.and_then(NodeChange::corner_radius),
        })
    })?;
    let mut segment_styles = Vec::new();
    let segments = words.list(counts[1], |words| {
        segment_styles.push(words.word()?);
        let start = words.word()?;
        let tangent_start = words.point()?;
        Some(Segment {
            start,
            tangent_start,
            end: words.word()?,
            tangent_end: words.point()?,
        })
    })?;
    let regions = words.list(counts[2], |words| {
        // The low bit is the winding rule; the rest is the region's style, which names its fill.
        let word = words.word()?;
        let filled = style(word >> 1).filter(|style| style.fill_paints().is_some());
        let loops = words.word()?;
        Some(Region {
            winding_rule: if word & 1 == 1 {
                Winding::NonZero
            } else {
                Winding::EvenOdd
            },
            loops: words.list(loops, |words| {
                let count = words.word()?;
                words.list(count, Words::word)
            })?,
            fills: filled.map(|style| fills(style.fill_paints())),
            fill_style_id: filled.and_then(|style| style_id(style.style_id_for_fill())),
        })
    })?;
    Some((
        Network {
            vertices,
            segments,
            regions,
        },
        segment_styles,
    ))
}

/// The record's network at its layer's size.
fn network(record: &NodeChange, blobs: &Blobs<'_>) -> Option<Network> {
    let data = record.vector_data()?;
    let blob = blobs.get(data.vector_network_blob?)?;
    let (mut network, _) = read_network(blob, data.style_override_table.as_ref())?;
    // Each axis scales on its own: a straight line has no extent across it to scale.
    let scale = |axis: fn(&Point) -> f64| {
        let drawn = data.normalized_size.as_ref().map_or(0.0, axis);
        let size = record.size().map_or(0.0, axis);
        if drawn > 0.0 && size > 0.0 {
            size / drawn
        } else {
            1.0
        }
    };
    let (x, y) = (scale(|size| size.x), scale(|size| size.y));
    for vertex in &mut network.vertices {
        vertex.x *= x;
        vertex.y *= y;
    }
    for segment in &mut network.segments {
        for tangent in [&mut segment.tangent_start, &mut segment.tangent_end] {
            tangent.x *= x;
            tangent.y *= y;
        }
    }
    Some(network)
}

fn outlines(paths: Option<&Vec<Path>>, blobs: &Blobs<'_>) -> Vec<Outline> {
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
            })
        })
        .collect()
}

/// Gives a fill's outlines the winding rules of the network's regions, which Figma's saved
/// outlines can disagree with.
fn align_winding(outlines: &mut [Outline], regions: &[Region]) {
    if outlines.len() == regions.len() {
        for (outline, region) in outlines.iter_mut().zip(regions) {
            outline.winding_rule = region.winding_rule;
        }
        return;
    }
    if let ([outline], [first, rest @ ..]) = (outlines, regions)
        && rest
            .iter()
            .all(|region| region.winding_rule == first.winding_rule)
    {
        outline.winding_rule = first.winding_rule;
    }
}

fn text_path(record: &NodeChange, blobs: &Blobs<'_>) -> Option<TextPath> {
    if record.r#type() != Some(&NodeType::TextPath) {
        return None;
    }
    let data = record.vector_data()?;
    let size = data.normalized_size.as_ref()?;
    if size.x <= 0.0 || size.y <= 0.0 {
        return None;
    }
    let blob = blobs.get(data.vector_network_blob?)?;
    let (network, segment_styles) = read_network(blob, data.style_override_table.as_ref())?;
    let start = record.text_path_start();
    Some(TextPath {
        network,
        normalized_size: size.clone(),
        t_value: start.and_then(|start| start.t_value).unwrap_or(0.0),
        forward: start.and_then(|start| start.forward).unwrap_or(true),
        start_segment: segment_styles
            .iter()
            .position(|word| word & TEXT_PATH_START_SEGMENT == TEXT_PATH_START_SEGMENT)
            .unwrap_or(0),
    })
}

impl Vector {
    pub(super) fn of(record: &NodeChange, blobs: &Blobs<'_>) -> Self {
        let vector_network = network(record, blobs);
        let mut fill_geometry = outlines(record.fill_geometry(), blobs);
        align_winding(
            &mut fill_geometry,
            vector_network
                .as_ref()
                .map_or(&[], |network| network.regions.as_slice()),
        );
        Self {
            fill_geometry,
            stroke_geometry: outlines(record.stroke_geometry(), blobs),
            text_path_data: text_path(record, blobs),
            vector_network,
        }
    }

    /// The stroke join the network's vertices name, for a record that names none.
    pub(super) fn vertex_join(&self) -> Option<&StrokeJoin> {
        self.vector_network
            .as_ref()?
            .vertices
            .iter()
            .find_map(|vertex| vertex.stroke_join.as_ref())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(words: &[u32]) -> Vec<u8> {
        words.iter().flat_map(|word| word.to_le_bytes()).collect()
    }

    #[test]
    fn reads_a_region_and_its_winding() {
        let one = 1f32.to_bits();
        let blob = words(&[1, 1, 1, 0, one, one, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0]);
        let (network, styles) = read_network(&blob, None).unwrap();
        assert_eq!((network.vertices[0].x, styles.len()), (1.0, 1));
        assert_eq!(network.regions[0].winding_rule, Winding::NonZero);
        assert_eq!(network.regions[0].loops, [[0]]);
    }

    #[test]
    fn refuses_a_network_that_ends_early_or_counts_past_its_end() {
        assert_eq!(read_network(&words(&[1, 0, 0, 0]), None), None);
        assert_eq!(read_network(&words(&[u32::MAX, 0, 0]), None), None);
        assert_eq!(read_network(&[1, 2], None), None);
    }
}
