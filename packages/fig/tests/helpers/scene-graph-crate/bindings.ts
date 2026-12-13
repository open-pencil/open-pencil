import { spyOn } from 'bun:test'

import { LENIENT } from '#fig-tests/helpers/fig-crate'
import * as layoutModule from '#fig/document/bindings/layout'
import { materializeFigArchive } from '#fig/document/materialize'
import { isEqual, uniq } from 'es-toolkit'
import * as v from 'valibot'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isGeneratedFrame } from '@open-pencil/scene-graph/generated'
import { sameAtFloat32 } from '@open-pencil/scene-graph/scaling'
import { appendAll } from '@open-pencil/std/arrays'

import { difference, readWithCrate } from './crate'

/**
 * Each page's layers in depth-first order, with the values their bindings give them by key, and
 * for a layer that binds a size, the width and height its record holds once they are applied.
 */
export const crateBindingsSchema = v.object({
  pages: v.array(
    v.object({
      id: v.string(),
      layers: v.array(
        v.object({
          name: v.nullable(v.string()),
          values: v.record(v.string(), v.unknown()),
          applied: v.record(v.string(), v.unknown())
        })
      )
    })
  )
})
export type CrateBindings = v.InferOutput<typeof crateBindingsSchema>

/** What each layer of a `.fig` file takes from its variables, as the scene graph crate reads it. */
export function readBindingsWithCrate(file: Uint8Array): Promise<CrateBindings> {
  return readWithCrate(file, 'read_bindings', crateBindingsSchema)
}

/**
 * A bound field's value as the scene graph holds it: a paint's color and opacity for a paint,
 * and the one property for an effect's.
 */
function boundValue(node: SceneNode, key: string): unknown {
  const effect = /^effects\/(\d+)\/(color|radius|spread|offsetX|offsetY)$/.exec(key)
  if (effect) {
    const bound = node.effects.at(Number(effect[1]))
    if (!bound) return undefined
    if (effect[2] === 'offsetX') return bound.offset.x
    if (effect[2] === 'offsetY') return bound.offset.y
    return Reflect.get(bound, effect[2])
  }
  const paint = /^(fills|strokes)\/(\d+)\/color$/.exec(key)
  if (paint) {
    const list = paint[1] === 'fills' ? node.fills : node.strokes
    const bound = list.at(Number(paint[2]))
    return bound && { color: bound.color, opacity: bound.opacity }
  }
  return Reflect.get(node, key)
}

/** The numeric text fields a text style can bind, which a styled text follows. */
const TEXT_STYLE_NUMBERS = ['fontSize', 'fontWeight', 'lineHeight', 'letterSpacing']

const SIZES = ['width', 'height']

/** The fields a layer's bindings, or its text style's, can set, with their values. */
const boundValues = (node: SceneNode) =>
  Object.fromEntries(
    uniq([
      ...Object.keys(node.boundVariables),
      ...(SIZES.some((size) => size in node.boundVariables) ? SIZES : []),
      ...(node.type === 'TEXT' && node.textStyleId ? TEXT_STYLE_NUMBERS : [])
    ]).map((key) => [key, structuredClone(boundValue(node, key))])
  )

/**
 * A page's layers in depth-first order, the page first, as the crate lists its occurrences. A
 * generated frame's layers, such as a sticky's text, are built from its template rather than
 * read from records, so the crate has none for them.
 */
function layersOf(graph: SceneGraph, page: SceneNode): SceneNode[] {
  const layers = [page]
  if (isGeneratedFrame(page)) return layers
  for (const id of page.childIds) {
    const child = graph.getNode(id)
    if (child) appendAll(layers, layersOf(graph, child))
  }
  return layers
}

const ignore = () => undefined

/**
 * How an editor load reads a file, reporting what it cannot read rather than refusing the file,
 * and applying the bounds Figma saved for instance layers, as the crate does.
 */
const READ_AS_EDITOR = {
  ...LENIENT,
  onUnsupportedResource: ignore,
  onUnsupportedVariableExpression: ignore,
  onUnsupportedVariableType: ignore,
  onUnresolvedBinding: ignore
}

/**
 * Each page's layers as the reader materializes them, with their bound fields' values before
 * the document binding passes run and after.
 */
export function readerBindings(file: Uint8Array) {
  const before = new Map<string, Record<string, unknown>>()
  const layout = layoutModule.applyDocumentLayoutBindings
  const spy = spyOn(layoutModule, 'applyDocumentLayoutBindings').mockImplementation(
    (graph, savedSizes, materialized, layoutScales) => {
      for (const node of materialized) before.set(node.id, boundValues(node))
      return layout(graph, savedSizes, materialized, layoutScales)
    }
  )
  let graph: SceneGraph
  try {
    ;({ graph } = materializeFigArchive(new Uint8Array(file).buffer, READ_AS_EDITOR))
  } finally {
    spy.mockRestore()
  }
  return graph.getPages().map((page) => ({
    id: page.id,
    layers: layersOf(graph, page).map((node) => ({
      name: node.name,
      before: before.get(node.id) ?? {},
      after: boundValues(node)
    }))
  }))
}

/**
 * Where the crate's bound values differ from the layers the reader materialized, and how many
 * of the crate's values were compared. Pages pair by their GUID: the reader leaves out Figma's
 * internal page. A value the crate leaves out must be one the reader's passes leave as saved,
 * which a record keeps too. Characters' ranges are not compared: the document passes resolve a
 * layer's own bindings and its text style's, and leave its ranges as saved. Values meet at float32,
 * as a record stores them: the crate gives a scaled length in doubles, where the reader keeps the
 * one Figma saved when the two differ only by float noise.
 */
export function bindingDifferences(
  reader: ReturnType<typeof readerBindings>,
  crate: CrateBindings
): { compared: number; differences: string[] } {
  const differences: string[] = []
  let compared = 0
  for (const [at, { id, layers }] of reader.entries()) {
    const crateLayers = crate.pages.find((page) => page.id === id)?.layers ?? []
    const aligned = layers.length === crateLayers.length
    for (const [index, layer] of layers.entries()) {
      const theirs = crateLayers[index]
      // A record without a name takes a default one in the reader and none in the crate.
      if (!aligned || (theirs?.name != null && theirs.name !== layer.name)) {
        differences.push(
          `page ${at} layer ${index}: reader ${layer.name} (${layers.length} layers), ` +
            `crate ${theirs?.name} (${crateLayers.length} layers)`
        )
        break
      }
      compared += Object.keys(theirs.values).length
      for (const [key, value] of Object.entries(theirs.values))
        if (!sameAtFloat32(layer.after[key], value))
          differences.push(difference(`${layer.name} ${key}`, layer.after[key], value))
      for (const [key, value] of Object.entries(theirs.applied))
        if (!sameAtFloat32(layer.after[key], value))
          differences.push(difference(`${layer.name} record ${key}`, layer.after[key], value))
      for (const key of Object.keys(layer.after))
        if (!isEqual(layer.before[key], layer.after[key]) && !(key in theirs.values))
          differences.push(`${layer.name} ${key}: the reader changes it, the crate does not`)
    }
  }
  return { compared, differences }
}
