import { pick } from 'es-toolkit'

import type {
  ColorProfile,
  Fill,
  SceneGraph,
  SceneNode,
  Variable,
  VariableFormulaNode,
  VariableValue
} from '@open-pencil/scene-graph'
import { convertColor } from '@open-pencil/scene-graph/color'
import {
  cloneVectorNetwork,
  mapEffectColors,
  copyFill,
  copyLayoutGrids,
  copyStyleRuns
} from '@open-pencil/scene-graph/copy'
import type { Color } from '@open-pencil/scene-graph/primitives'
import {
  foldFormula,
  hasBoundPaints,
  layersUsingVariables,
  recordWrittenBoundPaints,
  variableValueReferences
} from '@open-pencil/scene-graph/variables'

import { getPageBackgrounds, pageSourceWithBackgrounds } from '#core/figma-api/page-backgrounds'
import { reconcileVariableLayouts } from '#core/layout/variables'

/** The node fields that hold colors, which {@link mapNodeColors} rewrites. */
type NodeColorFields = Pick<
  SceneNode,
  | 'fills'
  | 'strokes'
  | 'effects'
  | 'styleRuns'
  | 'textDecorationFills'
  | 'layoutGrids'
  | 'keyframeTracks'
> &
  Partial<Pick<SceneNode, 'vectorNetwork'>>

/** Maps the color at `slot`, a stable name for where its owner stores it, such as `fills.0.stops.1`. */
type MapColor = (color: Color, slot: string) => Color

/** A paint with its color and gradient stops passed through `map`; a stroke keeps its geometry. */
function mapPaintColors<T extends Fill>(paint: T, map: MapColor, slot: string): T {
  const next = copyFill(paint)
  next.color = map(paint.color, slot)
  if (paint.gradientStops) {
    next.gradientStops = paint.gradientStops.map((stop, index) => ({
      ...stop,
      color: map(stop.color, `${slot}.stops.${index}`)
    }))
  }
  return next
}

function mapFills(fills: readonly Fill[], map: MapColor, slot: string): Fill[] {
  return fills.map((fill, index) => mapPaintColors(fill, map, `${slot}.${index}`))
}

/** A layer's keyframe tracks with the colors their keyframes reach passed through `map`. */
function mapTrackColors(
  tracks: SceneNode['keyframeTracks'],
  map: MapColor
): SceneNode['keyframeTracks'] {
  return Object.fromEntries(
    Object.entries(tracks).map(([address, track]) => [
      address,
      {
        ...track,
        keyframes: track.keyframes.map((keyframe, index) =>
          keyframe.value.type === 'COLOR'
            ? {
                ...keyframe,
                value: {
                  type: 'COLOR',
                  value: map(keyframe.value.value, `tracks.${address}.${index}`)
                }
              }
            : keyframe
        )
      }
    ])
  )
}

const animatesColors = (tracks: SceneNode['keyframeTracks']) =>
  Object.values(tracks).some((track) =>
    track.keyframes.some((keyframe) => keyframe.value.type === 'COLOR')
  )

/**
 * Copies of every field of `node` that stores a color, each color passed through `map`: fills,
 * strokes, and their gradient stops, effects and a duotone noise's second color, text runs and
 * decoration paints, layout grids, vector regions' own fills, and the colors keyframes reach.
 * `null` when it stores no color.
 * Everything else in those fields, such as a vector's vertices, is copied as it is.
 */
function mapNodeColors(node: NodeColorFields, map: MapColor): NodeColorFields | null {
  const regions = node.vectorNetwork?.regions.some((region) => region.fills?.length)
  const holdsColors =
    regions ||
    [
      node.fills,
      node.strokes,
      node.effects,
      node.styleRuns,
      node.textDecorationFills,
      node.layoutGrids
    ].some((list) => list.length > 0) ||
    animatesColors(node.keyframeTracks)
  if (!holdsColors) return null
  const fields: NodeColorFields = {
    fills: mapFills(node.fills, map, 'fills'),
    strokes: node.strokes.map((stroke, index) => mapPaintColors(stroke, map, `strokes.${index}`)),
    effects: mapEffectColors(node.effects, (color, slot) => map(color, `effects.${slot}`)),
    styleRuns: copyStyleRuns(node.styleRuns).map((run, index) => ({
      ...run,
      style: {
        ...run.style,
        fills: run.style.fills && mapFills(run.style.fills, map, `runs.${index}.fills`),
        textDecorationFills:
          run.style.textDecorationFills &&
          mapFills(run.style.textDecorationFills, map, `runs.${index}.decoration`)
      }
    })),
    textDecorationFills: mapFills(node.textDecorationFills, map, 'decoration'),
    layoutGrids: copyLayoutGrids(node.layoutGrids).map((grid, index) =>
      grid.color ? { ...grid, color: map(grid.color, `grids.${index}`) } : grid
    ),
    keyframeTracks: mapTrackColors(node.keyframeTracks, map)
  }
  if (node.vectorNetwork && regions) {
    const network = cloneVectorNetwork(node.vectorNetwork)
    network.regions = network.regions.map((region, index) =>
      region.fills ? { ...region, fills: mapFills(region.fills, map, `regions.${index}`) } : region
    )
    fields.vectorNetwork = network
  }
  return fields
}

function isColorValue(value: VariableValue | VariableFormulaNode): value is Color {
  return typeof value === 'object' && 'r' in value
}

/**
 * A formula's literal colors mapped, its aliases and other operands as they were. Literals are
 * named by their order in the formula, which a formula of the same shape keeps.
 */
function mapFormulaNode(
  node: VariableFormulaNode,
  map: MapColor,
  slot: string
): VariableFormulaNode {
  let literals = 0
  return foldFormula<VariableFormulaNode>(node, {
    literal: (value) => {
      const at = `${slot}.${literals++}`
      // A literal object is a color; numbers, strings, and booleans stay.
      return typeof value === 'object' ? map(value, at) : value
    },
    reference: (aliasId) => ({ aliasId }),
    operation: ({ operator }, operands) => ({ operator, operands })
  })
}

/** A color variable's value with its literal colors mapped, inside expressions too. */
function mapVariableValue(value: VariableValue, map: MapColor, slot: string): VariableValue {
  if (isColorValue(value)) return map(value, slot)
  if (typeof value !== 'object' || !('expression' in value)) return value
  if (value.expression === 'COMPOSE_COLOR') {
    return isColorValue(value.color) ? { ...value, color: map(value.color, slot) } : value
  }
  if (value.expression === 'FORMULA') {
    return { ...value, value: mapFormulaNode(value.value, map, slot) }
  }
  return value
}

/** A variable's values with their colors mapped, written nowhere yet. */
function mappedVariableValues(
  values: Variable['valuesByMode'],
  map: MapColor
): Variable['valuesByMode'] {
  return Object.fromEntries(
    Object.entries(values).map(([mode, value]) => [mode, mapVariableValue(value, map, mode)])
  )
}

function writeVariableValues(
  graph: SceneGraph,
  id: string,
  values: Variable['valuesByMode']
): void {
  const variable = graph.variables.get(id)
  if (!variable) return
  graph.willChangeVariable(id)
  variable.valuesByMode = values
}

/** The colors a conversion rewrote in one layer, page, or variable, by slot. */
type ColorChanges = Map<string, { from: Color; to: Color }>

interface PageConversion {
  before: SceneNode['source']
  after: SceneNode['source']
  colors: ColorChanges
}

/** What a conversion rewrote: each color it changed, by owner and slot, and each page's source. */
export interface ColorConversion {
  layers: Map<string, ColorChanges>
  pages: Map<string, PageConversion>
  variables: Map<string, ColorChanges>
}

/** The field each slot's first segment names, so a write sets only the fields whose colors changed. */
const SLOT_FIELDS = {
  fills: 'fills',
  strokes: 'strokes',
  effects: 'effects',
  runs: 'styleRuns',
  decoration: 'textDecorationFills',
  grids: 'layoutGrids',
  regions: 'vectorNetwork',
  tracks: 'keyframeTracks'
} as const satisfies Record<string, keyof NodeColorFields>

/** Writes the fields of `fields` that `slots` changed onto layer `id`. */
function writeChangedFields(
  graph: SceneGraph,
  id: string,
  fields: NodeColorFields,
  slots: Iterable<string>
): void {
  const changed = new Set<keyof NodeColorFields>()
  for (const slot of slots) {
    changed.add(SLOT_FIELDS[slot.slice(0, slot.indexOf('.')) as keyof typeof SLOT_FIELDS])
  }
  if (changed.size > 0) graph.updateNode(id, pick(fields, [...changed]))
}

function sameColor(a: Color, b: Color): boolean {
  return a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a
}

function recording(convert: (color: Color) => Color, changes: ColorChanges): MapColor {
  return (color, slot) => {
    const next = convert(color)
    if (!sameColor(color, next)) changes.set(slot, { from: { ...color }, to: { ...next } })
    return next
  }
}

/**
 * Records the converted variables' colors as the ones their bound paints last received.
 * Converting is no edit to a variable, so those paints keep what they hold, their own opacity
 * included, where a changed variable would otherwise write its color and alpha into them.
 */
function keepBoundPaints(graph: SceneGraph, variableIds: readonly string[]): void {
  if (variableIds.length === 0) return
  for (const node of layersUsingVariables(graph, variableIds)) {
    if (hasBoundPaints(node)) {
      recordWrittenBoundPaints(graph, node, { fills: node.fills, strokes: node.strokes })
    }
  }
}

/**
 * Rewrites every stored color in `graph` through `convert`: layers' color fields, page
 * backgrounds, and color variables unless `variables` is false. Returns what it changed.
 */
export function convertColors(
  graph: SceneGraph,
  convert: (color: Color) => Color,
  { variables: withVariables = true }: { variables?: boolean } = {}
): ColorConversion {
  const conversion: ColorConversion = {
    layers: new Map(),
    pages: new Map(),
    variables: new Map()
  }
  // Variables are mapped before anything is written: a formula too deep to walk throws here,
  // leaving the document as it was. Other variables' formulas are walked too, as reconciling
  // bindings afterwards walks them.
  for (const variable of graph.variables.values()) {
    if (variable.type === 'COLOR') continue
    for (const value of Object.values(variable.valuesByMode)) variableValueReferences(value)
  }
  const variables = new Map<string, Variable['valuesByMode']>()
  for (const variable of withVariables ? graph.variables.values() : []) {
    if (variable.type !== 'COLOR') continue
    const changes: ColorChanges = new Map()
    const values = mappedVariableValues(variable.valuesByMode, recording(convert, changes))
    if (changes.size === 0) continue
    variables.set(variable.id, values)
    conversion.variables.set(variable.id, changes)
  }
  for (const node of graph.getAllNodes()) {
    const changes: ColorChanges = new Map()
    const map = recording(convert, changes)
    if (node.type === 'CANVAS') {
      const backgrounds = mapFills(getPageBackgrounds(node), map, 'backgrounds')
      if (changes.size === 0) continue
      const before = structuredClone(node.source)
      const after = pageSourceWithBackgrounds(node, backgrounds)
      graph.updateNode(node.id, { source: after })
      conversion.pages.set(node.id, { before, after: structuredClone(after), colors: changes })
      continue
    }
    const fields = mapNodeColors(node, map)
    if (!fields || changes.size === 0) continue
    writeChangedFields(graph, node.id, fields, changes.keys())
    conversion.layers.set(node.id, changes)
  }
  for (const [id, values] of variables) writeVariableValues(graph, id, values)
  keepBoundPaints(graph, [...conversion.variables.keys()])
  reconcileVariableLayouts(graph, { variables: [...conversion.variables.keys()] })
  return conversion
}

/**
 * Undoes `conversion`, or redoes it when `redo` is set. A page untouched since gets its whole
 * source from the other side; everywhere else only colors still at the value it left swap.
 */
/**
 * Converts every color a copy of a document stores on its layers and pages into `to`, and gives
 * it that profile, for a format that can only hold one, such as PPTX or draw.io. Variables are
 * left alone: the copy shares them with its document, and layers hold their resolved colors.
 */
export function convertDocumentColors(graph: SceneGraph, to: ColorProfile): void {
  const from = graph.documentColorSpace
  if (from === to) return
  convertColors(graph, (color) => convertColor(color, from, to, 'map'), { variables: false })
  graph.documentColorSpace = to
}
