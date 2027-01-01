import type { SceneNode } from '../types'
import { DEPTH_FIELDS, SIZE_FIELDS, TRANSFORM_FIELDS } from './geometry'

/** How a frame lays out its children: auto layout and its grid tracks. */
export const AUTO_LAYOUT_FIELDS = [
  'layoutMode',
  'layoutDirection',
  'layoutWrap',
  'primaryAxisAlign',
  'counterAxisAlign',
  'counterAxisAlignContent',
  'primaryAxisSizing',
  'counterAxisSizing',
  'itemSpacing',
  'counterAxisSpacing',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'strokesIncludedInLayout',
  'gridTemplateColumns',
  'gridTemplateRows',
  'gridColumnGap',
  'gridRowGap'
] as const satisfies readonly (keyof SceneNode)[]

/** How a grid flows its layers and where a layer sits in its cell, which instances always follow. */
export const GRID_FLOW_FIELDS = [
  'gridAutoTracks',
  'gridItemsPositioning',
  'gridChildHorizontalAlign',
  'gridChildVerticalAlign'
] as const satisfies readonly (keyof SceneNode)[]

/** Size limits and relative sizes, which a layer keeps however it is resized. */
export const SIZE_CONSTRAINT_FIELDS = [
  'minWidth',
  'maxWidth',
  'minHeight',
  'maxHeight',
  'targetAspectRatio',
  'relativeWidth',
  'relativeHeight'
] as const satisfies readonly (keyof SceneNode)[]

/** Fields whose change moves a layer or its children, so cached absolute positions go stale. */
export const LAYOUT_AFFECTING_KEYS: ReadonlySet<string> = new Set([
  ...TRANSFORM_FIELDS,
  ...SIZE_FIELDS,
  ...AUTO_LAYOUT_FIELDS,
  'shrinksPastPadding',
  'layoutPositioning',
  'layoutGrow',
  'layoutAlignSelf',
  'horizontalConstraint',
  'verticalConstraint',
  'gridPosition',
  ...GRID_FLOW_FIELDS,
  ...SIZE_CONSTRAINT_FIELDS
])

/** Fields layout never reads, so an edit to these alone leaves every layer where it is. */
export const LAYOUT_NEUTRAL_FIELDS: ReadonlySet<string> = new Set([
  'name',
  'locked',
  'expanded',
  'exportSettings',
  'pluginData',
  ...DEPTH_FIELDS
] satisfies (keyof SceneNode)[])
