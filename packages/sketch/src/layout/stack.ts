import type { LayoutAlign, LayoutCounterAlign, SceneNode } from '@open-pencil/scene-graph'

import { count, type Build } from '../fields'
import type { SketchLayer, SketchStackItem, SketchStackLayout } from '../model'

type AxisMode = 'HORIZONTAL' | 'VERTICAL'
type SelfAlign = SceneNode['layoutAlignSelf']

/** Stack values as auto layout's, by the numbers Sketch saves (`SketchStackLayout`). */
const DIRECTIONS: Partial<Record<number, AxisMode>> = { 0: 'HORIZONTAL', 1: 'VERTICAL' }
const JUSTIFY: Partial<Record<number, LayoutAlign>> = {
  0: 'MIN',
  1: 'CENTER',
  2: 'MAX',
  3: 'SPACE_BETWEEN'
}
const ALIGN_ITEMS: Partial<Record<number, LayoutCounterAlign>> = {
  0: 'MIN',
  1: 'CENTER',
  2: 'MAX',
  3: 'STRETCH'
}
const ALIGN_SELF: Partial<Record<number, SelfAlign>> = {
  0: 'MIN',
  1: 'CENTER',
  2: 'MAX',
  3: 'STRETCH',
  5: 'AUTO'
}

/** Sizing: 1 fits the content, 2 fills what the stack leaves; others keep the size. */
const FIT = 1
const FILL = 2

/**
 * Where wrapped lines go across, if auto layout can put them there: spread apart, or together
 * where the stack aligns its layers, as auto layout packs them (`counterAxisAlignContent`).
 */
function linesFollow(stack: SketchStackLayout, alignItems: LayoutCounterAlign): boolean {
  const packedAt: Partial<Record<number, LayoutCounterAlign[]>> = {
    0: ['MIN', 'STRETCH'],
    1: ['CENTER'],
    2: ['MAX']
  }
  return stack.alignContent === 3 || (packedAt[stack.alignContent]?.includes(alignItems) ?? false)
}

/**
 * The node each of a stack's Sketch layers became, in the stack's order, the file's reversed. A
 * symbol instance is still the stand-in its instance replaces later, in its place and with its
 * stack fields.
 */
function items(build: Build, stack: SceneNode, layers: readonly SketchLayer[]) {
  const standIns = new Map<SketchLayer, string>()
  for (const [id, layer] of build.pending) {
    if (build.graph.getNode(id)?.parentId === stack.id) standIns.set(layer, id)
  }
  return layers.toReversed().flatMap((layer) => {
    const standIn = standIns.get(layer)
    const ids = standIn ? [standIn] : (build.sources.get(layer.do_objectID) ?? [])
    return ids
      .map((id) => build.graph.getNode(id))
      .filter((node): node is SceneNode => node?.parentId === stack.id)
      .map((node) => ({ node, layer }))
  })
}

/** How a stack places one of its layers, if auto layout can. */
function itemFields(layer: SketchLayer, horizontal: boolean): Partial<SceneNode> | null {
  const item: SketchStackItem | undefined = layer.flexItem
  if (item?.ignoreLayout) return { layoutPositioning: 'ABSOLUTE' }
  // A hidden layer that keeps its space has no counterpart: auto layout skips hidden layers.
  if (item?.preserveSpaceWhenHidden && !layer.isVisible) return null
  const along = horizontal ? layer.horizontalSizing : layer.verticalSizing
  const across = horizontal ? layer.verticalSizing : layer.horizontalSizing
  const fields: Partial<SceneNode> = { layoutPositioning: 'AUTO' }
  if (along === FILL) fields.layoutGrow = 1
  const align = ALIGN_SELF[item?.alignSelf ?? 5]
  if (!align) return null
  fields.layoutAlignSelf = across === FILL ? 'STRETCH' : align
  return fields
}

/**
 * Lays a 2025 stack out as auto layout, which has every setting a stack does but space around
 * and evenly, lines packed apart from where the layers align, and negative space between lines;
 * a stack with one of those keeps its layers where Sketch saved them, and is counted. The stack's
 * layers are listed in its order, and drawn first on top as Sketch draws them.
 */
export function applyStackLayout(
  build: Build,
  frame: SceneNode,
  layer: SketchLayer & { layers: SketchLayer[] },
  stack: SketchStackLayout
): void {
  const mode = DIRECTIONS[stack.flexDirection]
  const justify = JUSTIFY[stack.justifyContent]
  const alignItems = ALIGN_ITEMS[stack.alignItems]
  const wraps = stack.wrappingEnabled
  if (
    !mode ||
    !justify ||
    !alignItems ||
    (wraps && (!linesFollow(stack, alignItems) || stack.crossAxisGutterGap < 0))
  ) {
    count(build, 'stack auto layout cannot match')
    return
  }
  const horizontal = mode === 'HORIZONTAL'
  const placed = items(build, frame, layer.layers).map((entry) => ({
    ...entry,
    fields: itemFields(entry.layer, horizontal)
  }))
  // A layer that became no node, such as a slice, may still take its turn in Sketch's stack.
  const flowing = (each: SketchLayer) => each.isVisible && !each.flexItem?.ignoreLayout
  const unplaced = layer.layers.some(
    (each) => flowing(each) && !placed.some((entry) => entry.layer === each)
  )
  if (unplaced || placed.some((entry) => !entry.fields)) {
    count(build, 'stack auto layout cannot match')
    return
  }

  const { graph } = build
  placed.forEach(({ node, fields }, index) => {
    graph.insertChildAt(node.id, frame.id, index)
    if (fields) graph.updateNode(node.id, fields)
  })
  const along = horizontal ? layer.horizontalSizing : layer.verticalSizing
  const across = horizontal ? layer.verticalSizing : layer.horizontalSizing
  graph.updateNode(frame.id, {
    layoutMode: mode,
    layoutWrap: wraps ? 'WRAP' : 'NO_WRAP',
    primaryAxisAlign: justify,
    counterAxisAlign: alignItems,
    counterAxisAlignContent: stack.alignContent === 3 ? 'SPACE_BETWEEN' : 'AUTO',
    primaryAxisSizing: along === FIT ? 'HUG' : 'FIXED',
    counterAxisSizing: across === FIT ? 'HUG' : 'FIXED',
    itemSpacing: stack.allGuttersGap,
    counterAxisSpacing: wraps ? stack.crossAxisGutterGap : null,
    paddingLeft: layer.leftPadding ?? 0,
    paddingTop: layer.topPadding ?? 0,
    paddingRight: layer.rightPadding ?? 0,
    paddingBottom: layer.bottomPadding ?? 0,
    itemReverseZIndex: true
  })
}
