import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { BLACK } from '@open-pencil/scene-graph/constants'

import type { SketchAssets } from './assets'
import { constraints } from './constraints'
import type { SketchImages } from './images'
import type { SketchLayer, SketchLayerOf, SketchStyle } from './model'
import { blendMode, effects, fills, paintBindings, strokes } from './style'
import type { SketchFonts } from './text'

/** What reading one document builds up. */
export interface Build {
  graph: SceneGraph
  images: SketchImages
  fonts: SketchFonts
  assets: SketchAssets
  /** The component each symbol became, by Sketch's symbol ID. */
  components: Map<string, string>
  /** Each symbol's source, by its symbol ID, for what its instances take from it. */
  masters: Map<string, SketchLayerOf<'symbolMaster'>>
  /**
   * The layers each Sketch layer ID became, as override paths name them. Symbols made by
   * duplicating another can keep its layers' IDs, so one ID may stand for a layer in each.
   */
  sources: Map<string, string[]>
  /** Layers standing in for symbol instances until their components are complete, by node. */
  pending: Map<string, SketchLayerOf<'symbolInstance'>>
  /** Groups and booleans the reader adds around layers, fitted to them once all are read. */
  fitted: string[]
  /** What the reader leaves out, by kind: layers, and override properties it does not apply. */
  skipped: Map<string, number>
  /** Texts an override gave other content or another style, which need measuring again. */
  overriddenTexts: Set<string>
}

/** Records that the Sketch layer `layerId` became the node `nodeId`. */
export function addSource(build: Build, layerId: string, nodeId: string) {
  build.sources.set(layerId, [...(build.sources.get(layerId) ?? []), nodeId])
}

export function count(build: Build, kind: string) {
  build.skipped.set(kind, (build.skipped.get(kind) ?? 0) + 1)
}

export function corners([
  topLeft,
  topRight,
  bottomRight,
  bottomLeft
]: number[]): Partial<SceneNode> {
  const independent = !(topLeft === topRight && topLeft === bottomRight && topLeft === bottomLeft)
  return {
    cornerRadius: topLeft,
    topLeftRadius: topLeft,
    topRightRadius: topRight,
    bottomRightRadius: bottomRight,
    bottomLeftRadius: bottomLeft,
    independentCorners: independent
  }
}

/** The radii a 2025 style gives its corners, one for all of them or four from the top left. */
export function styleCorners(style: SketchStyle | undefined): Partial<SceneNode> {
  const radii = style?.corners?.radii
  if (!radii || radii.length === 0) return {}
  return corners(radii.length >= 4 ? radii.slice(0, 4) : [radii[0], radii[0], radii[0], radii[0]])
}

/**
 * Where Sketch puts a layer: its frame is its upright box in its parent, turned `rotation`
 * degrees counter-clockwise about its centre and mirrored there, as the scene graph places layers
 * except that it turns clockwise.
 */
export function box(layer: SketchLayer) {
  return {
    x: layer.frame.x,
    y: layer.frame.y,
    width: layer.frame.width,
    height: layer.frame.height,
    rotation: layer.rotation ? -layer.rotation : 0,
    skew: 0,
    flipX: layer.isFlippedHorizontal,
    flipY: layer.isFlippedVertical
  } satisfies Partial<SceneNode>
}

/** A layer's name, box, visibility, lock, and how it follows its parent's resizing. */
export function placement(layer: SketchLayer): Partial<SceneNode> {
  return {
    name: layer.name,
    ...box(layer),
    ...constraints(layer.resizingConstraint),
    visible: layer.isVisible,
    locked: layer.isLocked
  }
}

/** A style's paints, effects, opacity, and blend mode, its colours bound to the variables they name. */
export function styled(
  style: SketchStyle | undefined,
  size: { width: number; height: number },
  build: Build
): Partial<SceneNode> {
  const context = style?.contextSettings
  return {
    fills: fills(style, size, build.images),
    strokes: strokes(style, size, build.images),
    effects: effects(style),
    opacity: context?.opacity ?? 1,
    blendMode: blendMode(context?.blendMode),
    boundVariables: paintBindings(style, size, build.images, build.assets.variables)
  }
}

/** A mask's mode: 0 clips to its outline, 1 to its alpha. */
export function mask(layer: SketchLayer): Partial<SceneNode> {
  if (!layer.hasClippingMask) return {}
  return { isMask: true, maskType: layer.clippingMaskMode === 1 ? 'ALPHA' : 'VECTOR' }
}

/**
 * What an outline mask clips by. A mask here clips by what it paints, so an outline mask paints
 * its shape opaque, without strokes or effects, whatever its own paint, which is drawn apart
 * (`createMask`); Sketch clips to the outline of an unfilled mask too (sketchtool 2025.3).
 */
export function outlineMask(layer: SketchLayer): Partial<SceneNode> {
  if (!layer.hasClippingMask || layer.clippingMaskMode === 1) return {}
  return {
    fills: [{ type: 'SOLID', color: { ...BLACK }, opacity: 1, visible: true }],
    strokes: [],
    effects: []
  }
}
