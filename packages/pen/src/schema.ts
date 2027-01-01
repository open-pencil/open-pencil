import * as v from 'valibot'

/**
 * The `.pen` document as pen.dev writes it (schema 2.26, whose top-level layers are pages), plus
 * the older forms still found in files: top-level layers without pages, the object `stroke` of
 * 2.8, and `icon_font` nodes. Properties typed `…OrVariable` hold a
 * `$name` reference in place of the value. Enumerated values stay strings so a value this reader
 * does not know falls back to the default instead of rejecting the document.
 */

const numSchema = v.union([v.number(), v.string()])
const boolSchema = v.union([v.boolean(), v.string()])
const strSchema = v.string()
const sidesSchema = v.looseObject({
  top: v.optional(numSchema),
  right: v.optional(numSchema),
  bottom: v.optional(numSchema),
  left: v.optional(numSchema)
})

const paintBase = {
  enabled: v.optional(boolSchema),
  blendMode: v.optional(strSchema)
}

const colorPaintSchema = v.looseObject({
  type: v.literal('color'),
  ...paintBase,
  color: strSchema
})

const gradientPaintSchema = v.looseObject({
  type: v.literal('gradient'),
  ...paintBase,
  gradientType: v.optional(strSchema),
  opacity: v.optional(numSchema),
  center: v.optional(v.looseObject({ x: v.optional(v.number()), y: v.optional(v.number()) })),
  size: v.optional(v.looseObject({ width: v.optional(numSchema), height: v.optional(numSchema) })),
  rotation: v.optional(numSchema),
  colors: v.optional(v.array(v.looseObject({ color: strSchema, position: numSchema })))
})

const imagePaintSchema = v.looseObject({
  type: v.literal('image'),
  ...paintBase,
  opacity: v.optional(numSchema),
  url: v.optional(strSchema),
  mode: v.optional(strSchema),
  transform: v.optional(
    v.tuple([v.number(), v.number(), v.number(), v.number(), v.number(), v.number()])
  )
})

const penVectorSchema = v.tuple([v.number(), v.number()])

/** A mesh gradient point: its position alone, with automatic handles, or with some handles set. */
const meshPointSchema = v.union([
  penVectorSchema,
  v.looseObject({
    position: penVectorSchema,
    leftHandle: v.optional(penVectorSchema),
    rightHandle: v.optional(penVectorSchema),
    topHandle: v.optional(penVectorSchema),
    bottomHandle: v.optional(penVectorSchema)
  })
])

export const meshGradientPaintSchema = v.looseObject({
  type: v.literal('mesh_gradient'),
  ...paintBase,
  opacity: v.optional(numSchema),
  columns: v.optional(v.number()),
  rows: v.optional(v.number()),
  colors: v.optional(v.array(strSchema)),
  points: v.optional(v.array(meshPointSchema))
})

/** Shader paints, and any paint type this reader does not draw. */
const otherPaintSchema = v.looseObject({ type: strSchema, ...paintBase })

const paintSchema = v.union([
  strSchema,
  colorPaintSchema,
  gradientPaintSchema,
  imagePaintSchema,
  meshGradientPaintSchema,
  otherPaintSchema
])
const paintsSchema = v.union([paintSchema, v.array(paintSchema)])

/** The 2.8 stroke: one colour with its weight and placement in one object. */
const legacyStrokeSchema = v.looseObject({
  thickness: v.union([numSchema, sidesSchema]),
  fill: v.optional(strSchema),
  align: v.optional(strSchema),
  join: v.optional(strSchema),
  cap: v.optional(strSchema)
})

const effectSchema = v.looseObject({
  type: strSchema,
  enabled: v.optional(boolSchema),
  radius: v.optional(numSchema),
  shadowType: v.optional(strSchema),
  offset: v.optional(v.looseObject({ x: numSchema, y: numSchema })),
  blur: v.optional(numSchema),
  /** Written by older files; current pen.dev shadows have no spread. */
  spread: v.optional(numSchema),
  color: v.optional(strSchema),
  blendMode: v.optional(strSchema)
})

const sizeSchema = numSchema
// A tuple takes a longer array and drops the rest, and a union keeps its first match: four values
// go first, or the two-value tuple reads [top, right] and loses the bottom and left.
const paddingSchema = v.union([
  numSchema,
  v.tuple([numSchema, numSchema, numSchema, numSchema]),
  v.tuple([numSchema, numSchema])
])
const cornerRadiusSchema = v.union([numSchema, v.array(numSchema)])

/** A variant's value on each axis it names, as a variant's `reusable` and a ref's `variant` give. */
const variantSchema = v.record(strSchema, strSchema)

/**
 * Whether a layer is a component: `true`, a variant's values inside a `variants` node, or a
 * `variants` node's axes, each with its values, the first the default.
 */
const reusableSchema = v.union([
  v.boolean(),
  variantSchema,
  v.record(strSchema, v.array(strSchema))
])

/** Every property a node, or an override of one, can carry. */
const nodeFields = {
  name: v.optional(strSchema),
  context: v.optional(strSchema),
  x: v.optional(v.number()),
  y: v.optional(v.number()),
  width: v.optional(sizeSchema),
  height: v.optional(sizeSchema),
  reusable: v.optional(reusableSchema),
  theme: v.optional(v.record(strSchema, strSchema)),
  enabled: v.optional(boolSchema),
  opacity: v.optional(numSchema),
  flipX: v.optional(boolSchema),
  flipY: v.optional(boolSchema),
  layoutPosition: v.optional(strSchema),
  rotation: v.optional(numSchema),

  fill: v.optional(paintsSchema),
  stroke: v.optional(v.union([paintsSchema, legacyStrokeSchema])),
  strokeWidth: v.optional(v.union([numSchema, sidesSchema])),
  strokeLinecap: v.optional(strSchema),
  strokeLinejoin: v.optional(strSchema),
  strokeAlignment: v.optional(strSchema),
  effect: v.optional(v.union([effectSchema, v.array(effectSchema)])),
  cornerRadius: v.optional(cornerRadiusSchema),

  layout: v.optional(strSchema),
  gap: v.optional(numSchema),
  layoutIncludeStroke: v.optional(v.boolean()),
  padding: v.optional(paddingSchema),
  justifyContent: v.optional(strSchema),
  alignItems: v.optional(strSchema),
  clip: v.optional(boolSchema),
  placeholder: v.optional(v.boolean()),
  slot: v.optional(v.union([v.literal(false), v.array(strSchema)])),

  innerRadius: v.optional(numSchema),
  startAngle: v.optional(numSchema),
  sweepAngle: v.optional(numSchema),
  polygonCount: v.optional(numSchema),
  geometry: v.optional(strSchema),
  fillRule: v.optional(strSchema),
  viewBox: v.optional(v.tuple([v.number(), v.number(), v.number(), v.number()])),

  content: v.optional(strSchema),
  textGrowth: v.optional(strSchema),
  fontFamily: v.optional(strSchema),
  fontSize: v.optional(numSchema),
  fontWeight: v.optional(numSchema),
  fontStyle: v.optional(strSchema),
  letterSpacing: v.optional(numSchema),
  lineHeight: v.optional(numSchema),
  textAlign: v.optional(strSchema),
  textAlignVertical: v.optional(strSchema),
  underline: v.optional(boolSchema),
  strikethrough: v.optional(boolSchema),
  href: v.optional(strSchema),

  library: v.optional(strSchema),
  icon: v.optional(strSchema),
  weight: v.optional(numSchema),

  ref: v.optional(strSchema),
  variant: v.optional(variantSchema)
}

export type NodeFields = v.InferOutput<v.ObjectSchema<typeof nodeFields, undefined>>

/** Properties an instance sets on one of its component's descendants, or a node replacing it. */
export interface PenOverride extends NodeFields {
  type?: string
  id?: string
  children?: PenNode[]
  descendants?: Record<string, PenOverride>
  [key: string]: unknown
}

export interface PenNode extends PenOverride {
  type: string
  id: string
}

/** What an `icon_font` node calls an icon's name and library. */
const legacyIconFields = {
  iconFontName: v.optional(strSchema),
  iconFontFamily: v.optional(strSchema)
}

type LegacyIconFields = v.InferOutput<v.ObjectSchema<typeof legacyIconFields, undefined>>

/** The library pen.dev draws an `icon_font` node from when it names none. */
const LEGACY_ICON_LIBRARY = 'Material Symbols Rounded'

/** An `icon_font` node as the `icon` node that replaced it, and overrides of one likewise. */
function upgradeIconFont<T extends PenOverride & LegacyIconFields>(node: T): T {
  const { iconFontName: icon, iconFontFamily: library } = node
  return {
    ...node,
    ...(node.type === 'icon_font' && { type: 'icon', library: LEGACY_ICON_LIBRARY }),
    ...(icon !== undefined && { icon }),
    ...(library !== undefined && { library })
  }
}

const overrideSchema: v.GenericSchema<unknown, PenOverride> = v.pipe(
  v.looseObject({
    ...nodeFields,
    ...legacyIconFields,
    type: v.optional(strSchema),
    id: v.optional(strSchema),
    children: v.optional(v.array(v.lazy(() => nodeSchema))),
    descendants: v.optional(
      v.record(
        strSchema,
        v.lazy(() => overrideSchema)
      )
    )
  }),
  v.transform(upgradeIconFont)
)

const nodeSchema: v.GenericSchema<unknown, PenNode> = v.pipe(
  v.looseObject({
    ...nodeFields,
    ...legacyIconFields,
    type: strSchema,
    id: strSchema,
    children: v.optional(v.array(v.lazy(() => nodeSchema))),
    descendants: v.optional(v.record(strSchema, overrideSchema))
  }),
  v.transform(upgradeIconFont)
)

const variableScalarSchema = v.union([v.string(), v.number(), v.boolean()])

const variableSchema = v.looseObject({
  type: strSchema,
  value: v.union([
    variableScalarSchema,
    v.array(
      v.looseObject({
        value: variableScalarSchema,
        theme: v.optional(v.record(strSchema, strSchema))
      })
    )
  ])
})

/** A font file the document bundles, which its text names by `name` as a family. */
const fontSchema = v.looseObject({ name: strSchema, url: strSchema })

export const penDocumentSchema = v.looseObject({
  version: v.optional(strSchema),
  fonts: v.optional(v.array(fontSchema)),
  themes: v.optional(v.record(strSchema, v.array(strSchema))),
  imports: v.optional(v.record(strSchema, strSchema)),
  variables: v.optional(v.record(strSchema, variableSchema)),
  children: v.array(nodeSchema)
})

export type PenDocument = v.InferOutput<typeof penDocumentSchema>
export type PenFont = v.InferOutput<typeof fontSchema>
export type PenVariable = v.InferOutput<typeof variableSchema>
export type PenVariableScalar = v.InferOutput<typeof variableScalarSchema>
export type PenPaint = v.InferOutput<typeof paintSchema>
export type PenPaints = v.InferOutput<typeof paintsSchema>
export type PenGradientPaint = v.InferOutput<typeof gradientPaintSchema>
export type PenImagePaint = v.InferOutput<typeof imagePaintSchema>
export type PenMeshGradientPaint = v.InferOutput<typeof meshGradientPaintSchema>
export type PenLegacyStroke = v.InferOutput<typeof legacyStrokeSchema>
export type PenEffect = v.InferOutput<typeof effectSchema>
export type PenSides = v.InferOutput<typeof sidesSchema>
export type PenNumber = v.InferOutput<typeof numSchema>
export type PenVariant = v.InferOutput<typeof variantSchema>

export const penFileSchema = v.pipe(v.string(), v.parseJson(), penDocumentSchema)
