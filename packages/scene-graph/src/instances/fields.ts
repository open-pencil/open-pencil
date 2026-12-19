import { difference } from 'es-toolkit/array'

import { CORNER_FIELDS, PAINT_FIELDS, STROKE_FIELDS } from '../fields/appearance'
import { SIZE_FIELDS, TRANSFORM_FIELDS } from '../fields/geometry'
import { AUTO_LAYOUT_FIELDS, SIZE_CONSTRAINT_FIELDS } from '../fields/layout'
import { TEXT_STYLE_FIELDS } from '../fields/text'
import { STYLE_LINK_FIELDS } from '../shared-styles'
import type { SceneNode } from '../types'
import type { InstanceOverrideState } from './overrides'

export const INSTANCE_SYNC_TEXT_PROPS = [
  'name',
  'text',
  ...TEXT_STYLE_FIELDS,
  'textDirection',
  'textAutoResize',
  'textTruncation',
  'maxLines',
  'leadingTrim',
  'listSpacing',
  'hangingList',
  // Styled ranges belong to the characters: an instance that overrides its text keeps them.
  'styleRuns',
  'textParagraphs'
] as const

/** Fields that belong to another one: overriding the owner keeps them too. */
export const INSTANCE_SYNC_FIELD_OWNERS: Readonly<Partial<Record<string, string>>> = {
  fillStyleId: 'fills',
  styleRuns: 'text',
  textParagraphs: 'text'
}

export const INSTANCE_ROOT_FOLLOWED_FIELDS = ['shrinksPastPadding'] as const

/**
 * Where a component's layer sits and how it is shaped, which Figma refuses to override in an
 * instance ("This property cannot be overridden in an instance"), so its copies always follow.
 * A layer in an auto layout flow takes its position from the layout instead.
 */
export const INSTANCE_FOLLOWED_FIELDS = [
  ...TRANSFORM_FIELDS,
  'horizontalConstraint',
  'verticalConstraint',
  'layoutPositioning',
  'counterAxisAlignContent',
  ...INSTANCE_ROOT_FOLLOWED_FIELDS,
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
] as const

/** Fields a component's layer gives its copies unless an instance overrides them. */
export const INSTANCE_SYNC_PROPS: (keyof SceneNode)[] = difference(
  [
    ...SIZE_FIELDS,
    ...SIZE_CONSTRAINT_FIELDS,
    ...PAINT_FIELDS,
    ...STROKE_FIELDS,
    ...CORNER_FIELDS,
    ...AUTO_LAYOUT_FIELDS,
    'itemReverseZIndex',
    'gridPosition',
    'clipsContent',
    'layoutGrids',
    // An ellipse's arc and a polygon's or star's points are the instance's to change (desktop 126).
    'arcData',
    'pointCount',
    'starInnerRadius',
    'boundVariables',
    'variableModes',
    // Applied shared styles follow the component unless an instance overrides them.
    ...STYLE_LINK_FIELDS
  ],
  INSTANCE_FOLLOWED_FIELDS
)

export const INSTANCE_ROOT_SYNC_PROPS: (keyof SceneNode)[] = [
  ...INSTANCE_SYNC_PROPS,
  ...INSTANCE_ROOT_FOLLOWED_FIELDS
]

/** How a layer inside an instance sits in its parent and whether it is locked, which its overrides may change. */
export const INSTANCE_SYNC_CHILD_PROPS = ['layoutGrow', 'layoutAlignSelf', 'locked'] as const

/** Fields an edit to a layer inside an instance records as that instance's override. */
export const INSTANCE_OVERRIDE_FIELDS = [
  ...INSTANCE_SYNC_PROPS,
  ...INSTANCE_SYNC_TEXT_PROPS,
  ...INSTANCE_SYNC_CHILD_PROPS,
  'visible'
] as const

const INSTANCE_OVERRIDE_FIELD_SET: ReadonlySet<string> = new Set(INSTANCE_OVERRIDE_FIELDS)
const SIZE_FIELD_SET: ReadonlySet<string> = new Set(SIZE_FIELDS)

/**
 * Whether an edit to `field` of `layer`, the instance itself or a layer inside it, is an override
 * the instance keeps. Only an instance, the edited one or one nested in it, has a size of its own:
 * any other layer's size is its component's, placed by constraints or measured by layout, and
 * Figma's files never claim one (`takesOwnSize` keeps edits from setting it).
 */
export function isInstanceOverrideField(layer: Pick<SceneNode, 'type'>, field: string): boolean {
  if (SIZE_FIELD_SET.has(field)) return layer.type === 'INSTANCE'
  return INSTANCE_OVERRIDE_FIELD_SET.has(field)
}

/**
 * `state` without the sizes it holds for layers that are not instances, which builds before
 * `isInstanceOverrideField` recorded. `isInstance` says whether a layer is one, or nothing for a
 * layer it does not know, whose entries stay.
 */
export function withoutSublayerSizes(
  state: InstanceOverrideState,
  isInstance: (id: string) => boolean | undefined
): InstanceOverrideState {
  const stale = [...state.descendants].filter(
    ([id, fields]) =>
      isInstance(id) === false && [...fields.keys()].some((field) => SIZE_FIELD_SET.has(field))
  )
  if (stale.length === 0) return state
  const descendants = new Map(state.descendants)
  for (const [id, fields] of stale) {
    const kept = new Map([...fields].filter(([field]) => !SIZE_FIELD_SET.has(field)))
    if (kept.size > 0) descendants.set(id, kept)
    else descendants.delete(id)
  }
  return { self: state.self, descendants }
}

/** Fields a component's layer gives the copies of it in every instance. */
export const INSTANCE_SYNC_FIELDS = [
  ...INSTANCE_OVERRIDE_FIELDS,
  ...INSTANCE_FOLLOWED_FIELDS
] as const
