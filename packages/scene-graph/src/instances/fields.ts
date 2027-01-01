// The registry of fields a copy takes from the layer it copies, and how an instance overrides them.
import { CORNER_FIELDS, PAINT_FIELDS, STROKE_FIELDS } from '../fields/appearance'
import { SIZE_FIELDS, TRANSFORM_FIELDS } from '../fields/geometry'
import { AUTO_LAYOUT_FIELDS, SIZE_CONSTRAINT_FIELDS } from '../fields/layout'
import { STYLE_LINK_FIELDS } from '../fields/styles'
import { TEXT_STYLE_FIELDS } from '../fields/text'
import type { PluginDataEntryKey } from '../plugin-data/field'
import type { SceneNode } from '../types'
import {
  overriddenAssignmentId,
  overriddenBindingField,
  variableModeOverrideCollection
} from './overrides'
import { overriddenInteractionId } from './overrides/interactions'
import { overriddenPluginDataEntry } from './overrides/plugin-data'

/**
 * How a copy treats one field of the layer it copies. Lengths scale with the copy's
 * `componentScale` through `scaleFieldValue` (`scaling/node.ts`), so an entry says nothing of
 * scale. Formats keep their own encodings keyed by these fields: `.fig` claims in
 * `@open-pencil/fig`, plugin API names in Core's `figma-api/overrides.ts`.
 */
export interface InstanceFieldSpec {
  /**
   * `overridable`: a copy takes the field unless its owner records an override of it.
   * `followed`: a copy always takes it, as Figma refuses to override it in an instance ("This
   * property cannot be overridden in an instance").
   */
  readonly role: 'overridable' | 'followed'
  /**
   * Only a layer inside an instance takes the field from the layer it copies; an instance does
   * not take it from its component: its name, text, visibility, and how it sits in its parent.
   */
  readonly copiesOnly?: true
  /** A field whose override keeps this one too, as styled ranges belong to the characters. */
  readonly owner?: keyof SceneNode
  /** A followed field an instance also takes from its component, beside the layers inside it. */
  readonly root?: true
  /**
   * The value an override records is not what sync and new copies show: a size follows from
   * layout and constraints once the copy is placed, and bindings apply binding by binding.
   */
  readonly unapplied?: true
}

type Specs<F extends keyof SceneNode, S extends InstanceFieldSpec> = { readonly [K in F]: S }

function specs<const F extends readonly (keyof SceneNode)[], const S extends InstanceFieldSpec>(
  fields: F,
  spec: S
): Specs<F[number], S> {
  return Object.fromEntries(fields.map((field) => [field, spec])) as Specs<F[number], S>
}

const OVERRIDABLE = { role: 'overridable' } as const
const COPIES_ONLY = { role: 'overridable', copiesOnly: true } as const
const FOLLOWED = { role: 'followed' } as const

/**
 * Every field a component's layer gives its copies, by how a copy treats it. A field outside the
 * registry, such as a layer's id, children, or provenance, belongs to the copy itself.
 */
export const INSTANCE_FIELDS = {
  ...specs(SIZE_FIELDS, { role: 'overridable', unapplied: true }),
  ...specs(SIZE_CONSTRAINT_FIELDS, OVERRIDABLE),
  ...specs(PAINT_FIELDS, OVERRIDABLE),
  ...specs(STROKE_FIELDS, OVERRIDABLE),
  ...specs(CORNER_FIELDS, OVERRIDABLE),
  ...specs(AUTO_LAYOUT_FIELDS, OVERRIDABLE),
  ...specs(
    [
      'itemReverseZIndex',
      'clipsContent',
      'layoutGrids',
      // An ellipse's arc and a polygon's or star's points are the instance's to change (desktop 126).
      'arcData',
      'pointCount',
      'starInnerRadius',
      'variableModes'
    ],
    OVERRIDABLE
  ),
  boundVariables: { role: 'overridable', unapplied: true },
  // Recorded interaction by interaction (`interactions/<id>`), never as a whole.
  interactions: { role: 'overridable', unapplied: true },
  // Applied shared styles follow the component unless an instance overrides them.
  ...specs(STYLE_LINK_FIELDS, OVERRIDABLE),
  fillStyleId: { role: 'overridable', owner: 'fills' },
  ...specs(
    [
      'name',
      'text',
      ...TEXT_STYLE_FIELDS,
      // The face Figma's \`fontName\` claims with the family.
      'fontStyle',
      'textDirection',
      'textAutoResize',
      'textTruncation',
      'maxLines',
      'leadingTrim',
      'listSpacing',
      'hangingList'
    ],
    COPIES_ONLY
  ),
  // Styled ranges and list lines belong to the characters: an instance that overrides its text
  // keeps them.
  styleRuns: { role: 'overridable', copiesOnly: true, owner: 'text' },
  textParagraphs: { role: 'overridable', copiesOnly: true, owner: 'text' },
  // How a layer inside an instance sits in its parent, whether it is locked, and whether it shows.
  ...specs(['layoutGrow', 'layoutAlignSelf', 'locked', 'visible'], COPIES_ONLY),
  // Where a layer sits and how it is shaped. A layer in an auto layout flow takes its position
  // from the layout instead.
  ...specs(
    [
      ...TRANSFORM_FIELDS,
      'horizontalConstraint',
      'verticalConstraint',
      'layoutPositioning',
      'gridPosition',
      'gridChildHorizontalAlign',
      'gridChildVerticalAlign',
      'counterAxisAlignContent',
      'isMask',
      'maskType',
      'maskIsOutline',
      'booleanOperation',
      'isExposedInstance',
      'connectorStart',
      'connectorEnd',
      'connectorLineType',
      'connectorStartCap',
      'connectorEndCap',
      'shapeWithTextType',
      'slide',
      'animation',
      'keyframeTracks',
      'timeline',
      'motionPresets',
      'shapeUserHeight',
      'shapeTruncates'
    ],
    FOLLOWED
  ),
  // The auto layout version a frame was saved with, which an instance takes from its component
  // as its layers do.
  shrinksPastPadding: { role: 'followed', root: true },
  // How a grid flows its layers, which Figma refuses to change in an instance.
  ...specs(['gridAutoTracks', 'gridItemsPositioning'], { role: 'followed', root: true })
} as const satisfies { readonly [K in keyof SceneNode]?: InstanceFieldSpec }

/** A field a component's layer gives its copies. */
export type InstanceField = keyof typeof INSTANCE_FIELDS

/** A field an instance may override on itself or a layer inside it. */
export type OverridableField = {
  [K in InstanceField]: (typeof INSTANCE_FIELDS)[K]['role'] extends 'overridable' ? K : never
}[InstanceField]

const REGISTRY: Readonly<Record<InstanceField, InstanceFieldSpec>> = INSTANCE_FIELDS
const FIELDS = Object.keys(REGISTRY) as InstanceField[]

/** The registry's entry for `field`, undefined for a field a copy keeps as its own. */
export function instanceFieldSpec(field: string): InstanceFieldSpec | undefined {
  return Object.hasOwn(REGISTRY, field) ? REGISTRY[field as InstanceField] : undefined
}

export function isOverridableField(field: string): field is OverridableField {
  return instanceFieldSpec(field)?.role === 'overridable'
}

/** Fields a component's layer gives the copies of it in every instance. */
export const INSTANCE_SYNC_FIELDS: readonly InstanceField[] = FIELDS

/** Fields an edit to a layer inside an instance records as that instance's override. */
export const INSTANCE_OVERRIDE_FIELDS: readonly OverridableField[] =
  FIELDS.filter(isOverridableField)

/** Fields copies always take from their layers, which no instance overrides. */
export const INSTANCE_FOLLOWED_FIELDS: readonly InstanceField[] = FIELDS.filter(
  (field) => REGISTRY[field].role === 'followed'
)

/** Fields a component gives an instance of it unless the instance overrides them. */
export const INSTANCE_SYNC_PROPS: readonly OverridableField[] = INSTANCE_OVERRIDE_FIELDS.filter(
  (field) => !REGISTRY[field].copiesOnly
)

/** Followed fields an instance takes from its component, as the layers inside it do. */
export const INSTANCE_ROOT_FOLLOWED_FIELDS: readonly InstanceField[] = FIELDS.filter(
  (field) => REGISTRY[field].root === true
)

/** Fields a component gives an instance of it: the ones it may override and the ones it follows. */
export const INSTANCE_ROOT_SYNC_PROPS: readonly InstanceField[] = [
  ...INSTANCE_SYNC_PROPS,
  ...INSTANCE_ROOT_FOLLOWED_FIELDS
]

/** The field whose override keeps `field` too, if any. */
export function instanceFieldOwner(field: InstanceField): keyof SceneNode | undefined {
  return REGISTRY[field].owner
}

/** Whether sync and new copies show the value an override of `field` records. */
export function appliesRecordedValue(field: string): boolean {
  return isOverridableField(field) && !REGISTRY[field].unapplied
}

/**
 * What an override field claims: a registered field, one binding (`boundVariables/<field>`),
 * the mode one collection is set to (`variableModes/<collection>`), one component property's
 * value on a nested instance (`componentPropertyAssignments/<property>`), one interaction
 * (`interactions/<id>`), one plugin-data entry (`pluginData/<plugin>/<key>`), or the component a
 * nested instance is swapped to (`componentId`).
 */
export type OverrideClaim =
  | { readonly kind: 'field'; readonly field: InstanceField }
  | { readonly kind: 'binding'; readonly field: string }
  | { readonly kind: 'mode'; readonly collection: string }
  | { readonly kind: 'assignment'; readonly property: string }
  | { readonly kind: 'interaction'; readonly id: string }
  | { readonly kind: 'plugin-data'; readonly entry: PluginDataEntryKey }
  | { readonly kind: 'swap' }

/** The claim an override field makes, undefined for one the registry does not know. */
export function overrideClaim(field: string): OverrideClaim | undefined {
  if (field === 'componentId') return { kind: 'swap' }
  const binding = overriddenBindingField(field)
  if (binding !== null) return { kind: 'binding', field: binding }
  const collection = variableModeOverrideCollection(field)
  if (collection !== undefined) return { kind: 'mode', collection }
  const property = overriddenAssignmentId(field)
  if (property !== undefined) return { kind: 'assignment', property }
  const interaction = overriddenInteractionId(field)
  if (interaction !== undefined) return { kind: 'interaction', id: interaction }
  const entry = overriddenPluginDataEntry(field)
  if (entry) return { kind: 'plugin-data', entry }
  return instanceFieldSpec(field) ? { kind: 'field', field: field as InstanceField } : undefined
}
