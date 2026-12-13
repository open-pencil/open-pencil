import { difference, partition } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import { CORNER_FIELDS, PAINT_FIELDS, STROKE_FIELDS } from '../fields/appearance'
import { SIZE_FIELDS, TRANSFORM_FIELDS } from '../fields/geometry'
import { AUTO_LAYOUT_FIELDS, SIZE_CONSTRAINT_FIELDS } from '../fields/layout'
import { TEXT_STYLE_FIELDS } from '../fields/text'
import { STYLE_LINK_FIELDS } from '../shared-styles'
import type { SceneNode } from '../types'
import { FIGURE_OVERRIDE, SPACING_OVERRIDE } from './overrides'

/** A local numeric axis keeps only its own features. A no-op must not reorder the run. */
export function syncedFontFeatures(
  source: SceneNode,
  copy: SceneNode,
  skip: (key: string) => boolean
) {
  if (copy.type !== 'TEXT') return source.fontFeatures
  const figure = skip(FIGURE_OVERRIDE)
  const spacing = skip(SPACING_OVERRIDE)
  if (!figure && !spacing) return source.fontFeatures
  const local = ({ tag }: SceneNode['fontFeatures'][number]) =>
    (figure && ['LNUM', 'ONUM'].includes(tag.toUpperCase())) ||
    (spacing && ['TNUM', 'PNUM'].includes(tag.toUpperCase()))
  const [own, previous] = partition(copy.fontFeatures, local)
  const inherited = source.fontFeatures.filter((feature) => !local(feature))
  return isEqual(inherited, previous) ? copy.fontFeatures : [...inherited, ...own]
}

export const INSTANCE_SYNC_TEXT_PROPS = [
  'name',
  'text',
  ...TEXT_STYLE_FIELDS,
  'fontStyle',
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

/** How a layer inside an instance sits in its parent and whether it is locked, which its overrides may change. */
export const INSTANCE_SYNC_CHILD_PROPS = ['layoutGrow', 'layoutAlignSelf', 'locked'] as const

/** Fields an edit to a layer inside an instance records as that instance's override. */
export const INSTANCE_OVERRIDE_FIELDS = [
  ...INSTANCE_SYNC_PROPS,
  ...INSTANCE_SYNC_TEXT_PROPS,
  ...INSTANCE_SYNC_CHILD_PROPS,
  'visible'
] as const

/** Fields a component's layer gives the copies of it in every instance. */
export const INSTANCE_SYNC_FIELDS = [
  ...INSTANCE_OVERRIDE_FIELDS,
  ...INSTANCE_FOLLOWED_FIELDS
] as const
