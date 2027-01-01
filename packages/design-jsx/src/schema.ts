import { mapValues } from 'es-toolkit'
import * as v from 'valibot'

import {
  codeExportSchema,
  codeModuleSchema,
  MAX_CODE_COMPONENT_SOURCE_LENGTH
} from '@open-pencil/scene-graph/code-components'
import { tryParseColor } from '@open-pencil/scene-graph/color'
import { parseCSSPosition, parseCSSTransform3d, splitCSSValue } from '@open-pencil/scene-graph/css'
import { STICKY_COLORS } from '@open-pencil/scene-graph/generated'
import {
  clampLayoutLength,
  MAX_GRID_LINE,
  MAX_GRID_SPAN,
  MAX_GRID_TRACKS,
  MAX_LAYOUT_LENGTH,
  MAX_SKEW
} from '@open-pencil/scene-graph/layout'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { MAX_SPEC_SOURCE_LENGTH } from '@open-pencil/scene-graph/specs'

import {
  CONNECTOR_LINE,
  CONNECTOR_SIDE,
  enumProp,
  FIGJAM_TEXT_SIZE,
  FIGJAM_TYPEFACE,
  SHAPE_KIND,
  STROKE_ALIGN,
  STROKE_CAP,
  STROKE_JOIN
} from './enums'
import { isColor, isFillValue } from './overrides/fills'
import { isStrokeValue } from './overrides/strokes'
import { isLayerRef, type LayerRef } from './refs'
import { isVariable } from './variables'

/**
 * Parse a value a design JSX script passed, or throw `heading` followed by every problem and
 * where it is, as `v.summarize` lists them. Core words tool arguments the same way.
 */
export function parseScriptInput<S extends v.GenericSchema>(
  heading: string,
  schema: S,
  value: unknown
): v.InferOutput<S> {
  const result = v.safeParse(schema, value)
  if (result.success) return result.output
  throw new Error(`${heading}:\n${v.summarize(result.issues)}`)
}

/**
 * The layer props an element that draws its own layer takes, such as a connector's: the
 * renderer makes them into fields and variable bindings as it does for any layer.
 */
export const ownLayerPropsSchema = v.object({
  name: v.optional(v.string()),
  key: v.optional(v.unknown()),
  visible: v.optional(v.boolean()),
  opacity: v.optional(v.number())
})

/** `OwnLayerProps` and the props that place a layer in its parent, such as a sticky note's. */
export const placedOwnLayerPropsSchema = v.object({
  ...ownLayerPropsSchema.entries,
  x: v.optional(v.number()),
  y: v.optional(v.number()),
  position: v.optional(v.picklist(['absolute']))
})

export const gridLineValueSchema = v.pipe(
  v.number(),
  v.integer('expected a whole number'),
  v.minValue(0),
  v.maxValue(MAX_GRID_LINE)
)

export const gridSpanValueSchema = v.pipe(
  v.number(),
  v.integer('expected a whole number'),
  v.minValue(1),
  v.maxValue(MAX_GRID_SPAN)
)

export const gridTrackCountValueSchema = v.pipe(
  v.number(),
  v.integer('expected a whole number'),
  v.minValue(1),
  v.maxValue(MAX_GRID_TRACKS)
)

const gridTracksOrCountSchema = v.union(
  [v.string(), gridTrackCountValueSchema],
  'expected a track list or a whole number of tracks'
)

/**
 * The grid props any layer reads inside a grid. A placement or track count that does not fit is
 * reported and left out: layout can place neither, and a track count allocates one entry per
 * track, so a huge one exhausts memory before the layer is drawn.
 */
export const gridPropsSchema = v.object({
  columns: v.optional(gridTracksOrCountSchema),
  rows: v.optional(gridTracksOrCountSchema),
  colStart: v.optional(gridLineValueSchema),
  rowStart: v.optional(gridLineValueSchema),
  // `col` and `row` are the short names `designJSXProp` reads for the starts.
  col: v.optional(gridLineValueSchema),
  row: v.optional(gridLineValueSchema),
  colSpan: v.optional(gridSpanValueSchema),
  rowSpan: v.optional(gridSpanValueSchema)
})

const finiteNumberSchema = v.pipe(v.number(), v.finite())

/** A size, radius, or stroke weight: never negative, and bounded as layout bounds a layer's size. */
const layoutLengthSchema = v.pipe(
  finiteNumberSchema,
  v.transform((length) => clampLayoutLength(length))
)

/** A share from none to all, such as how much a corner is smoothed. */
const shareSchema = v.pipe(
  finiteNumberSchema,
  v.transform((share) => Math.min(1, Math.max(0, share)))
)

/** A point of a layer, as CSS `transform-origin` names one. */
const originSchema = v.pipe(
  v.string(),
  v.check(
    (value) => parseCSSPosition(splitCSSValue(value), { width: 1, height: 1 }) !== null,
    'expected a CSS position, such as "left center" or "20% 10px"'
  )
)

/**
 * The layer props every element reads by the same reader, under each name it is written by. A
 * value of the wrong kind is reported and left out, so it never reaches a layer's fields; one out
 * of range is bounded, as a bound variable's value is.
 */
export const layerPropsSchema = v.object({
  name: v.optional(v.string()),
  // An artwork's layer name, since its `name` names the icon.
  label: v.optional(v.string()),
  opacity: v.optional(finiteNumberSchema),
  rotate: v.optional(finiteNumberSchema),
  rotation: v.optional(finiteNumberSchema),
  skew: v.optional(v.pipe(finiteNumberSchema, v.minValue(-MAX_SKEW), v.maxValue(MAX_SKEW))),
  transform3d: v.optional(
    v.pipe(
      v.string(),
      v.check(
        (value) => parseCSSTransform3d(value) !== null,
        'expected CSS transform functions, such as "rotateX(30deg) rotateY(-20deg)"'
      )
    )
  ),
  transformOrigin: v.optional(originSchema),
  backface: v.optional(v.picklist(['hidden', 'visible'])),
  perspective: v.optional(v.pipe(finiteNumberSchema, v.minValue(0))),
  perspectiveOrigin: v.optional(originSchema),
  preserve3d: v.optional(v.boolean()),
  rounded: v.optional(layoutLengthSchema),
  cornerRadius: v.optional(layoutLengthSchema),
  borderRadius: v.optional(layoutLengthSchema),
  roundedTL: v.optional(layoutLengthSchema),
  roundedTR: v.optional(layoutLengthSchema),
  roundedBL: v.optional(layoutLengthSchema),
  roundedBR: v.optional(layoutLengthSchema),
  cornerSmoothing: v.optional(shareSchema),
  strokeWidth: v.optional(layoutLengthSchema),
  borderWidth: v.optional(layoutLengthSchema),
  maxLines: v.optional(v.pipe(v.number(), v.integer('expected a whole number'), v.minValue(1)))
})

/** An element's props with the layer props read by `layerPropsSchema`. */
export type LayerProps = Record<string, unknown> & v.InferOutput<typeof layerPropsSchema>

/**
 * The layer props an inline `<svg>` reads itself. Its other props, such as `strokeWidth="2"`,
 * are attributes of its markup's root, which the SVG service reads as SVG does.
 */
export const svgLayerPropsSchema = v.pick(layerPropsSchema, ['label'])

/** `props` with its layer props read by `layerPropsSchema`, as every element reads them. */
export function readLayerProps(props: Readonly<Record<string, unknown>>): LayerProps {
  return readKnownProps(layerPropsSchema, props)
}

/** A colour as a string, or as the colour a `designVar()` resolves to. */
export const colorPropSchema = v.union(
  [
    v.pipe(
      v.string(),
      v.rawTransform(({ dataset, addIssue, NEVER }): Color => {
        const color = tryParseColor(dataset.value)
        if (color) return color
        addIssue({ message: 'expected a colour' })
        return NEVER
      })
    ),
    v.custom<Color>(isColor)
  ],
  'expected a colour'
)

/** The props of an element read one at a time, each of them optional. */
export type ElementPropsSchema = v.ObjectSchema<v.ObjectEntries, undefined>

/**
 * The props `schema` takes, read from `props`: one that does not fit is left out as if it were
 * not set, since the renderer reports it (`elementPropWarnings`) and goes on.
 */
export function readElementProps<S extends ElementPropsSchema>(
  schema: S,
  props: Readonly<Record<string, unknown>>
): v.InferOutput<S> {
  const fitting = mapValues(schema.entries, (entry, key) =>
    v.is(entry, props[key]) ? props[key] : undefined
  )
  return v.parse(schema, fitting)
}

/**
 * `props` with each prop `schema` takes read by it, and every other prop as it is: one that does
 * not fit is left out as if it were not set, since the renderer reports it
 * (`elementPropWarnings`) and goes on, and one that fits comes out as the schema reads it, such
 * as a radius bounded.
 */
export function readKnownProps<S extends ElementPropsSchema>(
  schema: S,
  props: Readonly<Record<string, unknown>>
): Record<string, unknown> & v.InferOutput<S> {
  const read: Record<string, unknown> = { ...props }
  for (const [key, entry] of Object.entries(schema.entries)) {
    if (props[key] === undefined) continue
    const parsed = v.safeParse(entry, props[key])
    read[key] = parsed.success ? parsed.output : undefined
  }
  return read
}

/** A value as a warning quotes it; one JSON cannot write, such as a BigInt inside it, by its brackets. */
function quoted(value: unknown): string {
  if (typeof value === 'string') return `"${value}"`
  if (typeof value !== 'object' || value === null) return String(value)
  try {
    return JSON.stringify(value)
  } catch {
    return Array.isArray(value) ? '[…]' : '{…}'
  }
}

/** A warning for each prop `props` sets that does not fit `schema`, naming the element. */
export function elementPropWarnings(
  schema: ElementPropsSchema,
  props: Readonly<Record<string, unknown>>,
  element: string
): string[] {
  return Object.entries(schema.entries).flatMap(([key, entry]) => {
    const value = props[key]
    // A `designVar()` resolves to its value before the element reads it.
    if (value === undefined || isVariable(value)) return []
    const result = v.safeParse(entry, value)
    if (result.success) return []
    const [issue] = result.issues
    const source = `${key} ${quoted(value)} on <${element}> is ignored`
    // A reader of its own, such as an enum's, names what it takes.
    if (issue.kind === 'transformation') return [`Unknown ${source}; ${issue.message}.`]
    // A choice of kinds names them; a single type or bound is Valibot's to name.
    if (issue.type === 'union' || issue.type === 'custom')
      return [`Invalid ${source}; ${issue.message}.`]
    // A check that names no expected value, such as a whole number, carries its own wording.
    if (!issue.expected) return [`Invalid ${source}; ${issue.message}.`]
    return [`Invalid ${source}; expected ${issue.expected}.`]
  })
}

/**
 * A layer of the same JSX by name or `ref()`, a layer already in the document by `{ id }`, as an
 * outline writes an end whose layer it leaves out, or a point in the connector's parent.
 */
const connectorEndSchema = v.union(
  [
    v.string(),
    v.custom<LayerRef>(isLayerRef),
    v.strictObject({ id: v.string() }),
    v.object({ x: v.number(), y: v.number() })
  ],
  'expected a layer name, a ref(), { id }, or { x, y }'
)

/** The props `<Connector>` takes: its own, and the layer props that style its line. */
export const connectorPropsSchema = v.object({
  from: v.optional(connectorEndSchema),
  to: v.optional(connectorEndSchema),
  fromSide: v.optional(enumProp(CONNECTOR_SIDE)),
  toSide: v.optional(enumProp(CONNECTOR_SIDE)),
  line: v.optional(enumProp(CONNECTOR_LINE)),
  startCap: v.optional(enumProp(STROKE_CAP)),
  endCap: v.optional(enumProp(STROKE_CAP)),
  ...ownLayerPropsSchema.entries,
  stroke: v.optional(colorPropSchema),
  strokeWidth: v.optional(v.pipe(v.number(), v.gtValue(0))),
  dashPattern: v.optional(v.array(v.number()))
})

const sizeSchema = v.pipe(v.number(), v.gtValue(0))
const dashSchema = v.array(v.number())

/**
 * The layer props a shape has: its place, the size it is given, which it grows past to fit its
 * label, and its paint. The label is styled as FigJam styles it, and the shape lays it out.
 */
export const shapeLayerPropsSchema = v.object({
  ...placedOwnLayerPropsSchema.entries,
  w: v.optional(sizeSchema),
  h: v.optional(sizeSchema),
  rotate: v.optional(v.number()),
  rounded: v.optional(v.pipe(v.number(), v.minValue(0))),
  bg: v.optional(v.custom(isFillValue, 'expected a colour or a paint')),
  fills: v.optional(v.array(v.custom(isFillValue, 'expected a colour or a paint'))),
  stroke: v.optional(colorPropSchema),
  strokeWidth: v.optional(sizeSchema),
  strokeAlign: v.optional(enumProp(STROKE_ALIGN)),
  strokeDash: v.optional(dashSchema),
  strokes: v.optional(v.array(v.custom(isStrokeValue, 'expected a stroke'))),
  strokeCap: v.optional(enumProp(STROKE_CAP)),
  strokeJoin: v.optional(enumProp(STROKE_JOIN)),
  dashPattern: v.optional(dashSchema)
})

/**
 * The props `<Shape>` takes: its kind, whether it keeps its height and truncates its label as a
 * resized FigJam shape does, and the layer props a shape has.
 */
export const shapePropsSchema = v.object({
  kind: v.optional(enumProp(SHAPE_KIND)),
  truncate: v.optional(v.boolean()),
  textSize: v.optional(enumProp(FIGJAM_TEXT_SIZE)),
  typeface: v.optional(enumProp(FIGJAM_TYPEFACE)),
  ...shapeLayerPropsSchema.entries
})

type StickyColorName = keyof typeof STICKY_COLORS

function isStickyColorName(value: string): value is StickyColorName {
  return value in STICKY_COLORS
}

/** A palette name such as `"yellow"`, or any colour. */
const stickyColorSchema = v.pipe(
  v.string(),
  v.rawTransform(({ dataset, addIssue, NEVER }): Color => {
    const name = dataset.value
    if (isStickyColorName(name)) return { ...STICKY_COLORS[name] }
    const color = tryParseColor(name)
    if (color) return color
    addIssue({ message: `expected ${Object.keys(STICKY_COLORS).join(', ')}, or a colour` })
    return NEVER
  })
)

/** The props `<Sticky>` takes: its own, and the few layer props a note has. */
/** `<Spec>`: its Markdown and width, and the props that place it; its blocks are its Markdown's. */
export const specPropsSchema = v.object({
  markdown: v.optional(v.pipe(v.string(), v.maxLength(MAX_SPEC_SOURCE_LENGTH))),
  w: v.optional(v.pipe(v.number(), v.gtValue(0), v.maxValue(MAX_LAYOUT_LENGTH))),
  ...placedOwnLayerPropsSchema.entries
})

/**
 * `<CodeComponent>`: the component file's name and text, the props it renders with, and the props
 * that place it; its sublayers are what the component renders.
 */
export const codeComponentPropsSchema = v.object({
  file: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(255))),
  source: v.optional(v.pipe(v.string(), v.maxLength(MAX_CODE_COMPONENT_SOURCE_LENGTH))),
  src: v.optional(codeModuleSchema),
  export: v.optional(codeExportSchema),
  props: v.optional(v.record(v.string(), v.unknown())),
  ...placedOwnLayerPropsSchema.entries
})

export const stickyPropsSchema = v.object({
  color: v.optional(stickyColorSchema),
  author: v.optional(v.string()),
  authorVisible: v.optional(v.boolean()),
  wide: v.optional(v.boolean()),
  textSize: v.optional(enumProp(FIGJAM_TEXT_SIZE)),
  typeface: v.optional(enumProp(FIGJAM_TYPEFACE)),
  scale: v.optional(v.pipe(v.number(), v.gtValue(0))),
  // A note takes the props that place it, but no size, fills, or layout.
  ...placedOwnLayerPropsSchema.entries
})
