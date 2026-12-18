import { isEqual } from 'es-toolkit'

import type { Effect, Fill, SceneGraph, SceneNode, SharedStyleType } from '@open-pencil/scene-graph'
import { createDefaultSourceMetadata } from '@open-pencil/scene-graph/node-defaults'
import { internalCanvas } from '@open-pencil/scene-graph/shared-styles'

import type { SketchContents } from './archive'
import type { SketchImages } from './images'
import type { SketchSharedStyle } from './model'
import { color, effects, fills } from './style'
import { textStyleFields, type SketchFonts } from './text'

/** The shared styles a Sketch style became, by the kind of style each is here, with what each holds. */
export interface StyleLinks {
  fill?: { id: string; fills: Fill[] }
  effect?: { id: string; effects: Effect[] }
  text?: { id: string; fields: Partial<SceneNode> }
}

/** What the document's shared styles and colour variables became, by the IDs Sketch names them by. */
export interface SketchAssets {
  /** The shared styles a Sketch layer or text style became. */
  styles: ReadonlyMap<string, StyleLinks>
  /** The style values layers take from a Sketch shared style, for overrides that switch styles. */
  layerStyles: ReadonlyMap<string, SketchSharedStyle>
  textStyles: ReadonlyMap<string, SketchSharedStyle>
  /** The colour variable a Sketch swatch became. */
  variables: ReadonlyMap<string, string>
}

/** The name the collection of a Sketch document's colour variables takes, as Sketch's UI calls them. */
const SWATCH_COLLECTION = 'Color Variables'

/** A shared style node of `type` on the internal page, keyed by `id` as layers link it. */
function styleNode(
  graph: SceneGraph,
  type: SharedStyleType,
  id: string,
  name: string,
  fields: Partial<SceneNode>
): string {
  graph.createNode(type === 'TEXT' ? 'TEXT' : 'RECTANGLE', internalCanvas(graph).id, {
    name,
    sharedStyleType: type,
    internalOnly: true,
    fills: [],
    effects: [],
    layoutGrids: [],
    ...fields,
    source: { ...createDefaultSourceMetadata(), id }
  })
  return id
}

/**
 * A Sketch layer style holds paints and effects together; here they are a paint style and an
 * effect style, each made only when the Sketch style has some. A layer linked to the Sketch style
 * links both. Its borders stay the layer's own, since a stroke style would be a second paint style
 * by the same name. A paint style holds one gradient transform for every layer, while a Sketch
 * gradient follows its layer's proportions; the style keeps its gradients as a square layer shows
 * them, and links only the layers they draw alike on.
 */
function layerStyle(graph: SceneGraph, style: SketchSharedStyle, images: SketchImages): StyleLinks {
  const paints = fills(style.value, { width: 1, height: 1 }, images)
  const shadowsAndBlurs = effects(style.value)
  const links: StyleLinks = {}
  if (paints.length > 0) {
    const id = styleNode(graph, 'FILL', `${style.do_objectID}:fill`, style.name, { fills: paints })
    links.fill = { id, fills: paints }
  }
  if (shadowsAndBlurs.length > 0) {
    const id = `${style.do_objectID}:effect`
    styleNode(graph, 'EFFECT', id, style.name, { effects: shadowsAndBlurs })
    links.effect = { id, effects: shadowsAndBlurs }
  }
  return links
}

function textStyle(graph: SceneGraph, style: SketchSharedStyle, fonts: SketchFonts): StyleLinks {
  const attributes = style.value.textStyle?.encodedAttributes
  if (!attributes) return {}
  const fields = textStyleFields(attributes, fonts)
  return { text: { id: styleNode(graph, 'TEXT', style.do_objectID, style.name, fields), fields } }
}

/** Rounding left in a gradient transform built for a layer of another size and inverted. */
const ROUNDING = 1e-9

/**
 * Whether two paints draw alike. A linear gradient colours each point by how far along the line
 * it lies, the first row of its transform (`canvas/fills/paint.ts`), so its second row may differ.
 */
function paintsAlike(a: Fill, b: Fill): boolean {
  const { gradientTransform: first, ...restOfA } = a
  const { gradientTransform: second, ...restOfB } = b
  if (a.type !== 'GRADIENT_LINEAR' || !first || !second) return isEqual(a, b)
  const firstRow = [first.m00 - second.m00, first.m01 - second.m01, first.m02 - second.m02]
  return (
    isEqual(restOfA, restOfB) && firstRow.every((difference) => Math.abs(difference) <= ROUNDING)
  )
}

/**
 * The links a layer keeps to the shared styles its Sketch style became: each only while the layer
 * shows what that style holds, as a layer out of step with its Sketch style, or a bitmap whose
 * style tints it, would otherwise take the style's values here in place of its own.
 */
export function styleLinks(
  assets: SketchAssets,
  sharedStyleID: string | undefined,
  node: Partial<SceneNode>
): Partial<SceneNode> {
  const links = sharedStyleID ? assets.styles.get(sharedStyleID) : undefined
  const text = links?.text
  const matchesText =
    text !== undefined &&
    Object.entries(text.fields).every(([key, value]) =>
      isEqual(node[key as keyof SceneNode], value)
    )
  const fill = links?.fill
  const fillsAlike =
    fill !== undefined &&
    node.fills?.length === fill.fills.length &&
    node.fills.every((paint, index) => paintsAlike(paint, fill.fills[index]))
  const linked: Partial<SceneNode> = {
    fillStyleId: null,
    effectStyleId:
      links?.effect && isEqual(node.effects, links.effect.effects) ? links.effect.id : null,
    textStyleId: text && matchesText ? text.id : null
  }
  if (fill && fillsAlike) {
    // A layer that draws as its paint style does takes the style's fills, so the two stay equal.
    linked.fills = fill.fills
    linked.fillStyleId = fill.id
  }
  return linked
}

/** Makes the document's shared styles and colour variables, before any layer links them. */
export function createAssets(
  graph: SceneGraph,
  archive: SketchContents,
  images: SketchImages,
  fonts: SketchFonts
): SketchAssets {
  const styles = new Map<string, StyleLinks>()
  for (const style of archive.layerStyles) {
    styles.set(style.do_objectID, layerStyle(graph, style, images))
  }
  for (const style of archive.textStyles) {
    styles.set(style.do_objectID, textStyle(graph, style, fonts))
  }

  const variables = new Map<string, string>()
  if (archive.swatches.length > 0) {
    const collection = graph.createCollection(SWATCH_COLLECTION)
    for (const swatch of archive.swatches) {
      const variable = graph.createVariable(
        swatch.name,
        'COLOR',
        collection.id,
        color(swatch.value)
      )
      variables.set(swatch.do_objectID, variable.id)
    }
  }

  return {
    styles,
    layerStyles: new Map(archive.layerStyles.map((style) => [style.do_objectID, style])),
    textStyles: new Map(archive.textStyles.map((style) => [style.do_objectID, style])),
    variables
  }
}
