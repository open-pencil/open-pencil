import {
  mapConstraint,
  mapStackCounterAlign,
  mapStackJustify,
  mapStackSizing
} from '@open-pencil/fig/node-change'
import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import { number, record, string } from './wire'

export const LAYOUT_DISTANCES = [
  'stackSpacing',
  'stackCounterSpacing',
  'stackPadding',
  'stackVerticalPadding',
  'stackHorizontalPadding',
  'stackPaddingTop',
  'stackPaddingRight',
  'stackPaddingBottom',
  'stackPaddingLeft'
]

export const CONTAINER_FIELDS = [
  'stackMode',
  'stackPrimarySizing',
  'stackCounterSizing',
  'stackPrimaryAlignItems',
  'stackCounterAlignItems',
  'stackCounterAlignContent',
  'stackWrap',
  'autoLayoutItemReverseDraw',
  'autoLayoutIncludeBorders'
]

export function linearLayout(mode: RuntimeValue | undefined) {
  return mode === 'HORIZONTAL' || mode === 'VERTICAL'
}

function limit(value: RuntimeValue | undefined, min: boolean) {
  const length = number(value)
  return length !== undefined && (min ? length > 0 : length >= 0) ? length : null
}

/** A child sizing flag describes how the parent distributes space. It is not the
 * child's own primary/counter sizing, even when both use RESIZE_TO_FIT. */
function applyChildLayout(raw: RuntimeMessage, fields: Partial<SceneNode>) {
  fields.horizontalConstraint = mapConstraint(string(raw.horizontalConstraint))
  fields.verticalConstraint = mapConstraint(string(raw.verticalConstraint))
  if (raw.stackChildPrimarySizing === 'RESIZE_TO_FIT') fields.layoutGrow = 1
  if (raw.stackChildCounterSizing === 'RESIZE_TO_FIT') fields.layoutAlignSelf = 'STRETCH'
  if (raw.autoLayoutAbsolutePos === true) fields.layoutPositioning = 'ABSOLUTE'
  const min = record(raw.minSize),
    max = record(raw.maxSize)
  if (min) {
    fields.minWidth = limit(min.x, true)
    fields.minHeight = limit(min.y, true)
  }
  if (max) {
    fields.maxWidth = limit(max.x, false)
    fields.maxHeight = limit(max.y, false)
  }
}

export function applyLayout(raw: RuntimeMessage, fields: Partial<SceneNode>) {
  applyChildLayout(raw, fields)
  const mode = raw.stackMode
  if (!linearLayout(mode)) return
  const all = number(raw.stackPadding) ?? 0
  const horizontal = number(raw.stackHorizontalPadding) ?? all
  const vertical = number(raw.stackVerticalPadding) ?? all
  fields.layoutMode = mode
  fields.primaryAxisSizing = mapStackSizing(string(raw.stackPrimarySizing))
  fields.counterAxisSizing = mapStackSizing(string(raw.stackCounterSizing))
  fields.primaryAxisAlign = mapStackJustify(string(raw.stackPrimaryAlignItems))
  fields.counterAxisAlign = mapStackCounterAlign(string(raw.stackCounterAlignItems))
  fields.itemSpacing = number(raw.stackSpacing) ?? 0
  fields.counterAxisSpacing = Number.isNaN(raw.stackCounterSpacing)
    ? null
    : (number(raw.stackCounterSpacing) ?? 0)
  fields.counterAxisAlignContent =
    raw.stackCounterAlignContent === 'SPACE_BETWEEN' ? 'SPACE_BETWEEN' : 'AUTO'
  fields.layoutWrap = raw.stackWrap === 'WRAP' ? 'WRAP' : 'NO_WRAP'
  fields.paddingTop = number(raw.stackPaddingTop) ?? vertical
  fields.paddingBottom = number(raw.stackPaddingBottom) ?? vertical
  fields.paddingLeft = number(raw.stackPaddingLeft) ?? horizontal
  fields.paddingRight = number(raw.stackPaddingRight) ?? horizontal
  fields.strokesIncludedInLayout = raw.autoLayoutIncludeBorders === true
  fields.itemReverseZIndex = raw.autoLayoutItemReverseDraw === true
  // Keep the same painted HUG bounds the FIG reader would preserve until edit.
  if (
    (fields.primaryAxisSizing === 'HUG' || fields.counterAxisSizing === 'HUG') &&
    (fields.fills?.some((p) => p.visible) || fields.strokes?.some((p) => p.visible))
  ) {
    const { x, y, width, height } = fields
    fields.derivedLayout = { x, y, width, height }
  }
}
