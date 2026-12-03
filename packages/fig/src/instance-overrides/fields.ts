import { groupBy } from 'es-toolkit'

import { UNSET_GUID } from '@open-pencil/kiwi/fig/guid'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { InstanceField, OverridableField } from '@open-pencil/scene-graph/instances'

/** The style reference Figma writes for a style an instance has cleared. */
export const CLEARED_STYLE = { guid: { ...UNSET_GUID } }

/**
 * How a claim on a raw Kiwi field maps onto the fields of the instance field registry
 * (`@open-pencil/scene-graph/instances`). Materialization records the mapped scene fields as
 * overridden, and export serializes each `kind` back into the raw field, with lengths in the
 * component's space as the registry's fields scale (`scaleFieldValue`).
 */
export interface OverrideField {
  readonly scene: readonly InstanceField[]
  readonly kind:
    | 'scalar'
    | 'visible'
    | 'text'
    | 'text-style'
    | 'paint'
    | 'size'
    | 'layout-distance'
    | 'layout-mode'
    | 'variable-modes'
    | 'node'
  /**
   * For `node` claims: the value Figma reads when the record leaves the field out, written
   * explicitly so a claim of the default still overrides the component.
   */
  readonly absent?: unknown
}

/** Raw override fields an instance owner may claim, keyed by their Kiwi name. */
export const OVERRIDE_FIELDS = {
  name: { scene: ['name'], kind: 'scalar' },
  opacity: { scene: ['opacity'], kind: 'scalar' },
  fontSize: { scene: ['fontSize'], kind: 'scalar' },
  visible: { scene: ['visible'], kind: 'visible' },
  variableModeBySetMap: { scene: ['variableModes'], kind: 'variable-modes' },
  // Figma claims styled ranges and list lines with the characters (desktop 126).
  textData: { scene: ['text', 'styleRuns', 'textParagraphs'], kind: 'text' },
  styleIdForText: { scene: ['textStyleId'], kind: 'text-style' },
  fillPaints: { scene: ['fills'], kind: 'paint' },
  strokePaints: { scene: ['strokes'], kind: 'paint' },
  size: { scene: ['width', 'height'], kind: 'size' },
  // An instance that unlocks its component's aspect ratio claims Figma's empty ratio (desktop 126).
  targetAspectRatio: { scene: ['targetAspectRatio'], kind: 'node', absent: {} },
  stackSpacing: { scene: ['itemSpacing'], kind: 'layout-distance' },
  stackCounterSpacing: { scene: ['counterAxisSpacing'], kind: 'layout-distance' },
  stackHorizontalPadding: { scene: ['paddingLeft'], kind: 'layout-distance' },
  stackVerticalPadding: { scene: ['paddingTop'], kind: 'layout-distance' },
  stackPaddingRight: { scene: ['paddingRight'], kind: 'layout-distance' },
  stackPaddingBottom: { scene: ['paddingBottom'], kind: 'layout-distance' },
  textAutoResize: { scene: ['textAutoResize'], kind: 'layout-mode' },
  stackChildPrimaryGrow: { scene: ['layoutGrow'], kind: 'layout-mode' },
  stackPrimarySizing: { scene: ['primaryAxisSizing'], kind: 'layout-mode' },
  stackCounterSizing: { scene: ['counterAxisSizing'], kind: 'layout-mode' },
  stackChildAlignSelf: { scene: ['layoutAlignSelf'], kind: 'layout-mode' },
  // Claimed as the layer's own record writes them (Figma desktop 126 claim encoding).
  cornerRadius: { scene: ['cornerRadius'], kind: 'node', absent: 0 },
  rectangleTopLeftCornerRadius: { scene: ['topLeftRadius'], kind: 'node', absent: 0 },
  rectangleTopRightCornerRadius: {
    scene: ['topRightRadius'],
    kind: 'node',
    absent: 0
  },
  rectangleBottomRightCornerRadius: {
    scene: ['bottomRightRadius'],
    kind: 'node',
    absent: 0
  },
  rectangleBottomLeftCornerRadius: {
    scene: ['bottomLeftRadius'],
    kind: 'node',
    absent: 0
  },
  rectangleCornerRadiiIndependent: { scene: ['independentCorners'], kind: 'node', absent: false },
  cornerSmoothing: { scene: ['cornerSmoothing'], kind: 'node', absent: 0 },
  // A copy that makes its ellipse whole again claims the whole turn, which it stores as no arc.
  arcData: {
    scene: ['arcData'],
    kind: 'node',
    absent: { startingAngle: 0, endingAngle: 2 * Math.PI, innerRadius: 0 }
  },
  count: { scene: ['pointCount'], kind: 'node' },
  starInnerScale: { scene: ['starInnerRadius'], kind: 'node' },
  strokeWeight: { scene: ['strokeWeight'], kind: 'node' },
  strokeAlign: { scene: ['strokeAlign'], kind: 'node', absent: 'CENTER' },
  borderTopWeight: { scene: ['borderTopWeight'], kind: 'node' },
  borderRightWeight: { scene: ['borderRightWeight'], kind: 'node' },
  borderBottomWeight: { scene: ['borderBottomWeight'], kind: 'node' },
  borderLeftWeight: { scene: ['borderLeftWeight'], kind: 'node' },
  borderStrokeWeightsIndependent: {
    scene: ['independentStrokeWeights'],
    kind: 'node',
    absent: false
  },
  strokeCap: { scene: ['strokeCap'], kind: 'node', absent: 'NONE' },
  strokeJoin: { scene: ['strokeJoin'], kind: 'node', absent: 'MITER' },
  miterLimit: { scene: ['strokeMiterLimit'], kind: 'node' },
  dashPattern: { scene: ['dashPattern'], kind: 'node', absent: [] },
  blendMode: { scene: ['blendMode'], kind: 'node', absent: 'PASS_THROUGH' },
  effects: { scene: ['effects'], kind: 'node', absent: [] },
  locked: { scene: ['locked'], kind: 'node', absent: false },
  layoutGrids: { scene: ['layoutGrids'], kind: 'node', absent: [] },
  // An instance that clears a style the component applies claims the unset GUID (desktop 126).
  styleIdForFill: { scene: ['fillStyleId'], kind: 'node', absent: CLEARED_STYLE },
  styleIdForStrokeFill: { scene: ['strokeStyleId'], kind: 'node', absent: CLEARED_STYLE },
  styleIdForEffect: { scene: ['effectStyleId'], kind: 'node', absent: CLEARED_STYLE },
  stackPrimaryAlignItems: { scene: ['primaryAxisAlign'], kind: 'node' },
  stackCounterAlignItems: { scene: ['counterAxisAlign'], kind: 'node' },
  stackPositioning: { scene: ['layoutPositioning'], kind: 'node' },
  bordersTakeSpace: { scene: ['strokesIncludedInLayout'], kind: 'scalar' },
  fontName: { scene: ['fontFamily', 'fontWeight', 'italic', 'fontStyle'], kind: 'node' },
  fontVariations: { scene: ['fontVariations'], kind: 'node', absent: [] },
  detachOpticalSizeFromFontSize: {
    scene: ['opticalSizeFromFontSize'],
    kind: 'node',
    absent: false
  },
  lineHeight: { scene: ['lineHeight'], kind: 'node', absent: { value: 100, units: 'PERCENT' } },
  letterSpacing: { scene: ['letterSpacing'], kind: 'node' },
  paragraphSpacing: { scene: ['paragraphSpacing'], kind: 'node', absent: 0 },
  textCase: { scene: ['textCase'], kind: 'node', absent: 'ORIGINAL' },
  textDecoration: { scene: ['textDecoration'], kind: 'node', absent: 'NONE' },
  leadingTrim: { scene: ['leadingTrim'], kind: 'node', absent: 'NONE' },
  textAlignHorizontal: { scene: ['textAlignHorizontal'], kind: 'node' },
  textAlignVertical: { scene: ['textAlignVertical'], kind: 'node' },
  textTruncation: { scene: ['textTruncation'], kind: 'node', absent: 'DISABLED' },
  maxLines: { scene: ['maxLines'], kind: 'node' }
} as const satisfies Record<string, OverrideField>

export type RawOverrideField = keyof typeof OVERRIDE_FIELDS

type RawFieldOfKind<K extends OverrideField['kind']> = {
  [R in RawOverrideField]: (typeof OVERRIDE_FIELDS)[R]['kind'] extends K ? R : never
}[RawOverrideField]

const entries = Object.entries(OVERRIDE_FIELDS) as [RawOverrideField, OverrideField][]

/** Registry fields that carry an instance override, with the raw fields each serializes to. */
export const SCENE_OVERRIDE_FIELDS: ReadonlyMap<
  keyof SceneNode,
  readonly { raw: RawOverrideField; field: OverrideField }[]
> = new Map(
  Object.entries(
    groupBy(
      entries.flatMap(([raw, field]) => field.scene.map((scene) => ({ scene, raw, field }))),
      (entry) => entry.scene
    )
  ).map(([scene, claims]) => [
    scene as keyof SceneNode,
    claims.map(({ raw, field }) => ({ raw, field }))
  ])
)

function rawFieldsOfKind<K extends OverrideField['kind']>(kind: K): RawFieldOfKind<K>[] {
  return entries.flatMap(([raw, field]) => (field.kind === kind ? [raw as RawFieldOfKind<K>] : []))
}

/**
 * Fields an instance may override that no claim above encodes, each with why. A field the
 * registry adds must be claimed or listed here (`packages/fig/tests/instance-overrides/fields.test.ts`).
 */
export const UNCLAIMED_OVERRIDE_FIELDS = {
  boundVariables: 'claimed binding by binding, as paints or variable consumption entries',
  minWidth: 'no claim encoding yet',
  maxWidth: 'no claim encoding yet',
  minHeight: 'no claim encoding yet',
  maxHeight: 'no claim encoding yet',
  layoutMode: 'no claim encoding yet',
  layoutDirection: 'no claim encoding yet',
  layoutWrap: 'no claim encoding yet',
  strokesIncludedInLayout: 'no claim encoding yet',
  gridTemplateColumns: 'no claim encoding yet',
  gridTemplateRows: 'no claim encoding yet',
  gridColumnGap: 'no claim encoding yet',
  gridRowGap: 'no claim encoding yet',
  itemReverseZIndex: 'no claim encoding yet',
  gridPosition: 'no claim encoding yet',
  clipsContent: 'no claim encoding yet',
  gridStyleId: 'no claim encoding yet',
  paragraphIndent: 'no claim encoding yet',
  textDecorationStyle: 'no claim encoding yet',
  textDecorationThickness: 'no claim encoding yet',
  textUnderlineOffset: 'no claim encoding yet',
  textDecorationFills: 'no claim encoding yet',
  textDecorationSkipInk: 'no claim encoding yet',
  fontFeatures: 'no claim encoding yet',
  textDirection: 'no claim encoding yet',
  leadingTrim: 'no claim encoding yet',
  listSpacing: 'no claim encoding yet',
  hangingList: 'no claim encoding yet'
} as const satisfies Partial<Record<OverridableField, string>>

/** Overridable fields neither claimed nor listed as unclaimed; `never` while every one is. */
export type UnencodedOverrideField = Exclude<
  OverridableField,
  | (typeof OVERRIDE_FIELDS)[RawOverrideField]['scene'][number]
  | keyof typeof UNCLAIMED_OVERRIDE_FIELDS
>

/** Layout distances by scene field, mapped to the raw field uniform scale treats as a length. */
export const LAYOUT_DISTANCE_FIELDS: Readonly<Record<string, RawFieldOfKind<'layout-distance'>>> =
  Object.fromEntries(
    rawFieldsOfKind('layout-distance').map((raw) => [OVERRIDE_FIELDS[raw].scene[0], raw])
  )

/**
 * A component's own identity, which an instance does not take from it: Figma writes these on
 * component records only, and on an instance only its own override key and symbol version.
 * Measured over `gold-preview`, `material3`, `slots`, and `variable-override-precedence`:
 * 26,211 instance records, none carrying the rest.
 */
export const COMPONENT_IDENTITY_FIELDS = [
  'componentKey',
  'sourceLibraryKey',
  'publishID',
  'publishedVersion',
  'sharedSymbolVersion',
  'isSymbolPublishable',
  'variantPropSpecs',
  'componentPropDefs',
  'overrideKey'
] as const

/**
 * How a layer sits in its parent. Figma writes these on an instance record whenever they differ
 * from the default, even when they equal the component's, so a missing one is the default: in
 * saved files, 54 resized nested instances that omit grow, of a growing component, did not grow.
 */
export const PARENT_PLACEMENT_FIELDS = [
  'stackChildAlignSelf',
  'stackChildPrimaryGrow',
  'stackPositioning',
  'horizontalConstraint',
  'verticalConstraint'
] as const

/** A component's fields an instance occurrence never takes from it. */
export const UNINHERITED_COMPONENT_FIELDS = [
  ...COMPONENT_IDENTITY_FIELDS,
  ...PARENT_PLACEMENT_FIELDS
] as const
