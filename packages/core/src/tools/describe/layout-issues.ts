import { sumBy } from 'es-toolkit/math'

import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  colorToSRGBHex,
  compositeOver,
  contrastRatio,
  convertColor
} from '@open-pencil/scene-graph/color'
import { counterAxisSpacingOf } from '@open-pencil/scene-graph/layout'
import type { Color } from '@open-pencil/scene-graph/primitives'

import type { DescribeIssue } from './issues'
import { CONTAINER_TYPES, findAncestorBackground } from './shared'

const WCAG_AA_CONTRAST = 4.5
const WCAG_AA_LARGE_TEXT_CONTRAST = 3

// Translucent text, through its fill or the node's own opacity, is seen blended with the background.
function blendOver(fill: Fill, nodeOpacity: number, background: Color): Color {
  return compositeOver(fill.color, background, fill.opacity * fill.color.a * nodeOpacity)
}

// Round down so a failing ratio such as 4.499 is not shown as 4.50.
function formatRatio(ratio: number): string {
  return (Math.floor(ratio * 100) / 100).toFixed(2)
}

// WCAG large text is at least 18pt, or 14pt bold (1pt = 4/3px).
function isLargeSize(fontSize: number, fontWeight: number): boolean {
  return fontSize >= 24 || (fontSize >= 56 / 3 && fontWeight >= 700)
}

// Text qualifies only when every range does: the base style and each style run's own size and weight.
function isLargeText(node: SceneNode): boolean {
  if (!isLargeSize(node.fontSize, node.fontWeight)) return false
  return node.styleRuns.every(({ style }) =>
    isLargeSize(style.fontSize ?? node.fontSize, style.fontWeight ?? node.fontWeight)
  )
}

interface LayoutContext {
  node: SceneNode
  graph: SceneGraph
  isRow: boolean
  children: SceneNode[]
  issues: DescribeIssue[]
}

function isEffectivelyFilling(node: SceneNode, isRow: boolean, graph: SceneGraph): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (!parent) return false
  const parentDim = isRow ? parent.width : parent.height
  const nodeDim = isRow ? node.width : node.height
  return parentDim > 0 && Math.abs(nodeDim - parentDim) < 2
}

function checkAlignmentIssues(ctx: LayoutContext): void {
  const { node, isRow, children, issues } = ctx

  if (node.primaryAxisAlign === 'SPACE_BETWEEN' && children.length < 2) {
    issues.push({
      severity: 'warning',
      message: `justify="between" on "${node.name}" but only ${children.length} child — needs ≥2`,
      suggestion: 'Use justify="center" or "start"'
    })
  }

  if (
    node.primaryAxisAlign === 'SPACE_BETWEEN' &&
    node.primaryAxisSizing === 'HUG' &&
    !isEffectivelyFilling(node, isRow, ctx.graph)
  ) {
    issues.push({
      severity: 'warning',
      message: `justify="between" on "${node.name}" with HUG sizing — no effect when parent shrinks to fit`,
      suggestion: 'Set a fixed size or use w="fill"'
    })
  }

  if (node.counterAxisAlign === 'STRETCH') {
    const allFixed =
      children.length > 0 &&
      children.every((c) => c.layoutAlignSelf === 'AUTO' && (isRow ? c.height > 0 : c.width > 0))
    if (allFixed) {
      issues.push({
        severity: 'warning',
        message: `items="stretch" on "${node.name}" but all children have fixed ${isRow ? 'height' : 'width'} — stretch ignored`,
        suggestion: 'Remove fixed sizes or change items to "center"/"start"'
      })
    }
  }

  const allSameSize =
    children.length >= 3 &&
    children.every((c) => {
      const dim = isRow ? c.width : c.height
      return Math.abs(dim - (isRow ? children[0].width : children[0].height)) < 2
    })
  if (allSameSize && node.primaryAxisAlign === 'MIN' && node.itemSpacing === 0) {
    const total = sumBy(children, (child) => (isRow ? child.width : child.height))
    const pad = isRow ? node.paddingLeft + node.paddingRight : node.paddingTop + node.paddingBottom
    if (total < ((isRow ? node.width : node.height) - pad) * 0.7) {
      issues.push({
        severity: 'warning',
        message: `${children.length} equal children packed at start with no gap in "${node.name}"`,
        suggestion: 'Add justify="between" or gap={N}'
      })
    }
  }
}

function checkDividerOrientation(ctx: LayoutContext): void {
  for (const child of ctx.children) {
    if (child.type !== 'RECTANGLE') continue
    if (child.width <= 2 && child.height > 10 && !ctx.isRow) {
      ctx.issues.push({
        severity: 'warning',
        message: `Vertical divider "${child.name}" inside column layout`,
        suggestion: 'Move to a flex="row" container or change to horizontal divider'
      })
    }
    if (child.height <= 2 && child.width > 10 && ctx.isRow) {
      ctx.issues.push({
        severity: 'warning',
        message: `Horizontal divider "${child.name}" inside row layout`,
        suggestion: 'Move to a flex="col" container'
      })
    }
  }
}

function willGetConcreteSize(node: SceneNode, isRow: boolean, graph: SceneGraph): boolean {
  return (
    node.layoutGrow > 0 ||
    node.layoutAlignSelf === 'STRETCH' ||
    isEffectivelyFilling(node, isRow, graph)
  )
}

function checkGrowInHug(ctx: LayoutContext): void {
  const { node, isRow, graph, children, issues } = ctx
  if (node.primaryAxisSizing !== 'HUG') return
  if (willGetConcreteSize(node, isRow, graph)) return
  for (const child of children) {
    if (child.layoutGrow > 0) {
      issues.push({
        severity: 'warning',
        message: `"${child.name}" grow=${child.layoutGrow} inside HUG parent "${node.name}"`,
        suggestion: 'Set parent to fixed size, or remove grow'
      })
    }
  }
}

function checkGrowSizeConflict(ctx: LayoutContext): void {
  for (const child of ctx.children) {
    if (child.layoutGrow > 0 && child.layoutMode === 'NONE') {
      const fixedDim = ctx.isRow ? child.width : child.height
      if (fixedDim > 0 && fixedDim !== 100) {
        ctx.issues.push({
          severity: 'warning',
          message: `"${child.name}" has fixed ${ctx.isRow ? 'width' : 'height'}=${fixedDim} and grow=${child.layoutGrow} — grow overrides`,
          suggestion: 'Remove the fixed size or remove grow'
        })
      }
    }
  }
}

function checkChildOverflow(ctx: LayoutContext): void {
  const { node, graph, isRow, children, issues } = ctx
  for (const child of children) {
    if (child.layoutPositioning === 'ABSOLUTE') continue
    for (const grandchildId of child.childIds) {
      const gc = graph.getNode(grandchildId)
      if (!gc?.visible) continue
      const gcDim = isRow ? gc.width : gc.height
      const parentDim = isRow ? child.width : child.height
      if (gcDim > parentDim + 1 && !child.clipsContent && parentDim > 0) {
        issues.push({
          severity: 'error',
          message: `"${gc.name}" (${Math.round(gcDim)}px) overflows "${child.name}" (${Math.round(parentDim)}px)`,
          suggestion: `Reduce size or add overflow="hidden" on "${child.name}"`
        })
      }
    }
  }

  if (node.primaryAxisSizing === 'FIXED' && !node.clipsContent) {
    const pad = isRow ? node.paddingLeft + node.paddingRight : node.paddingTop + node.paddingBottom
    const spacing = children.length > 1 ? (children.length - 1) * node.itemSpacing : 0
    const available = (isRow ? node.width : node.height) - pad - spacing
    let totalChildren = 0
    for (const child of children) totalChildren += isRow ? child.width : child.height
    if (totalChildren > available + 1) {
      issues.push({
        severity: 'warning',
        message: `Children total ${Math.round(totalChildren)}px > available ${Math.round(available)}px on ${isRow ? 'horizontal' : 'vertical'} axis`,
        suggestion: 'Use grow/fill, reduce sizes, or set overflow="hidden"'
      })
    }
  }
}

function checkHugCollapse(ctx: LayoutContext): void {
  const { node, isRow, graph, children, issues } = ctx
  if (children.length === 0) return
  if (
    node.primaryAxisSizing === 'HUG' &&
    !willGetConcreteSize(node, isRow, graph) &&
    children.every((c) => c.layoutGrow > 0)
  ) {
    issues.push({
      severity: 'error',
      message: `"${node.name}" is HUG but all children use grow — collapses to zero`,
      suggestion: 'Give at least one child a fixed size, or set parent to fixed'
    })
  }
  if (node.counterAxisSizing === 'HUG') {
    const allStretch = children.every(
      (c) =>
        c.layoutAlignSelf === 'STRETCH' ||
        (node.counterAxisAlign === 'STRETCH' && c.layoutAlignSelf === 'AUTO')
    )
    const noConcreteChild = children.every((c) => (isRow ? c.height : c.width) <= 0)
    if (allStretch && noConcreteChild) {
      issues.push({
        severity: 'error',
        message: `"${node.name}" is HUG on cross axis but all children stretch — collapses`,
        suggestion: 'Give at least one child a fixed cross-axis size'
      })
    }
  }
}

function checkTextVisibility(ctx: LayoutContext): void {
  const { node, graph, issues } = ctx
  for (const childId of node.childIds) {
    const child = graph.getNode(childId)
    if (!child?.visible || child.type !== 'TEXT') continue
    const textFillIndex = child.fills.findIndex((f) => f.visible && f.type === 'SOLID')
    const textFill = child.fills[textFillIndex] as Fill | undefined
    if (!textFill) {
      issues.push({
        severity: 'error',
        message: `"${child.name || child.text.slice(0, 20) || 'Text'}" has no color — invisible`,
        suggestion: 'Add color="#hex"'
      })
      continue
    }
    // A variable-bound color depends on the layer's mode, so its static value proves nothing;
    // the color-contrast lint rule skips it for the same reason.
    if (child.boundVariables[`fills/${textFillIndex}/color`]) continue
    const bg = findAncestorBackground(child, graph)
    if (!bg) continue
    // Contrast is measured in sRGB, as the color-contrast lint rule measures it.
    const profile = graph.documentColorSpace
    const ratio = contrastRatio(
      convertColor(blendOver(textFill, child.opacity, bg), profile, 'srgb'),
      convertColor(bg, profile, 'srgb')
    )
    const required = isLargeText(child) ? WCAG_AA_LARGE_TEXT_CONTRAST : WCAG_AA_CONTRAST
    if (ratio < required) {
      issues.push({
        severity: 'error',
        message: `"${child.name || child.text.slice(0, 20) || 'Text'}" contrast ${formatRatio(ratio)}:1 is below WCAG AA ${required}:1 (${colorToSRGBHex(textFill.color, profile)} on ${colorToSRGBHex(bg, profile)})`,
        suggestion: 'Increase contrast between text and background'
      })
    }
  }
}

function checkTextOverflow(ctx: LayoutContext): void {
  const { node, children, issues } = ctx
  const parentAvailableW = node.width - node.paddingLeft - node.paddingRight
  for (const child of children) {
    if (child.type !== 'TEXT' || !child.visible) continue
    if (child.textAutoResize === 'WIDTH_AND_HEIGHT' && child.width > parentAvailableW + 1) {
      issues.push({
        severity: 'warning',
        message: `Text "${child.text.slice(0, 25)}…" is ${Math.round(child.width)}px wide, parent has ${Math.round(parentAvailableW)}px`,
        suggestion: 'Use w="fill" or constrain width'
      })
    }
    if (
      child.textAutoResize === 'HEIGHT' &&
      child.height > child.fontSize * 1.8 &&
      child.maxLines === 0
    ) {
      const approxLines = Math.round(child.height / (child.fontSize * 1.3))
      issues.push({
        severity: 'warning',
        message: `Text "${child.text.slice(0, 25)}" wraps to ~${approxLines} lines in ${Math.round(child.width)}px`,
        suggestion: 'Widen container, use maxLines={1}, or shorten text'
      })
    }
  }
}

function checkSiblingHeightConsistency(ctx: LayoutContext): void {
  const { node, isRow, children, issues } = ctx
  if (node.counterAxisAlign === 'CENTER') return
  const containers = children.filter((c) => CONTAINER_TYPES.has(c.type))
  if (containers.length < 2) return
  const dim = isRow ? 'height' : 'width'
  const sizes = containers.map((c) => c[dim]).sort((a, b) => a - b)
  const majority = sizes[Math.floor(sizes.length / 2)]
  for (const c of containers) {
    if (Math.abs(c[dim] - majority) > 2) {
      issues.push({
        severity: 'info',
        message: `"${c.name}" is ${Math.round(c[dim])}px ${dim} while siblings are ~${Math.round(majority)}px`,
        suggestion: `Check text overflow inside "${c.name}"`
      })
    }
  }
}

function visibleChildren(node: SceneNode, graph: SceneGraph): SceneNode[] {
  return node.childIds
    .map((childId) => graph.getNode(childId))
    .filter((child): child is SceneNode => child?.visible === true)
}

function checkChildUndersize(ctx: LayoutContext): void {
  const { node, graph, issues } = ctx
  if (node.layoutMode !== 'NONE') return
  for (const child of visibleChildren(node, graph)) {
    if (
      child.width > 0 &&
      node.width > 0 &&
      child.width < node.width * 0.3 &&
      child.height >= node.height * 0.5
    ) {
      issues.push({
        severity: 'warning',
        message: `"${child.name}" is ${Math.round(child.width)}px wide inside ${Math.round(node.width)}px "${node.name}" (no auto-layout)`,
        suggestion: `Add flex="col" to "${node.name}" and w="fill" to "${child.name}"`
      })
    }
  }
}

function checkCrossAxisOverflow(ctx: LayoutContext): void {
  const { node, isRow, children, issues } = ctx
  if (node.clipsContent) return
  const crossPad = isRow
    ? node.paddingTop + node.paddingBottom
    : node.paddingLeft + node.paddingRight
  const crossAvailable = (isRow ? node.height : node.width) - crossPad
  for (const child of children) {
    const childCross = isRow ? child.height : child.width
    if (childCross > crossAvailable + 1 && child.layoutAlignSelf !== 'STRETCH') {
      issues.push({
        severity: 'warning',
        message: `"${child.name}" ${Math.round(childCross)}px on cross axis, parent has ${Math.round(crossAvailable)}px`,
        suggestion: 'Reduce size, use fill, or set overflow="hidden"'
      })
    }
  }
}

function checkFillWithoutFlex(ctx: LayoutContext): void {
  const { node, graph, issues } = ctx
  if (node.layoutMode !== 'NONE') return
  for (const child of visibleChildren(node, graph)) {
    if (!CONTAINER_TYPES.has(child.type)) continue
    if (child.layoutGrow > 0 || child.layoutAlignSelf === 'STRETCH') {
      issues.push({
        severity: 'warning',
        message: `"${child.name}" uses fill sizing but parent "${node.name}" has no auto-layout`,
        suggestion: 'Add flex="col" or flex="row" to the parent'
      })
    }
  }
}

function checkAbsoluteInFlex(_ctx: LayoutContext): void {
  // Absolute children in flex are intentional (selection handles, decorative overlays).
  // Not reported — describe summary already shows "positioned: ABSOLUTE".
}

function effectivelyFillsCrossAxis(child: SceneNode, parent: SceneNode, isRow: boolean): boolean {
  const childCross = isRow ? child.height : child.width
  const parentCrossContent = isRow
    ? parent.height - parent.paddingTop - parent.paddingBottom
    : parent.width - parent.paddingLeft - parent.paddingRight
  return Math.abs(childCross - parentCrossContent) < 2
}

function childNeedsFill(child: SceneNode, parent: SceneNode, isRow: boolean): boolean {
  if (child.layoutMode === 'NONE') return false
  // Along the parent's main axis, fill is grow.
  if (child.layoutGrow > 0) return false
  const mainDim = isRow ? child.width : child.height
  if (mainDim <= 0) return false
  const mainSizing = isRow ? child.primaryAxisSizing : child.counterAxisSizing
  if (mainSizing === 'FIXED') return false
  if (effectivelyFillsCrossAxis(child, parent, isRow)) return false
  if (child.childIds.length === 0) return false
  return isRow ? child.width < parent.width * 0.3 : child.height < parent.height * 0.3
}

function hasGrowingSibling(children: SceneNode[], exclude: SceneNode): boolean {
  return children.some((c) => c !== exclude && c.layoutGrow > 0)
}

function checkNestedFlexWithoutFill(ctx: LayoutContext): void {
  const { node, isRow, children, issues } = ctx
  if (node.layoutMode === 'NONE') return
  if (node.primaryAxisAlign !== 'MIN') return
  if (node.layoutWrap === 'WRAP') return
  for (const child of children) {
    if (!childNeedsFill(child, node, isRow)) continue
    if (hasGrowingSibling(children, child)) continue
    issues.push({
      severity: 'warning',
      message: `Nested flex "${child.name}" may collapse — no fill or grow in "${node.name}"`,
      suggestion: 'Add w="fill" or grow={1}'
    })
  }
}

function checkDuplicateNames(ctx: LayoutContext): void {
  const { node, graph, issues } = ctx
  const nameCounts = new Map<string, number>()
  for (const child of visibleChildren(node, graph)) {
    nameCounts.set(child.name, (nameCounts.get(child.name) ?? 0) + 1)
  }
  for (const [name, count] of nameCounts) {
    if (count > 1 && name !== 'path') {
      issues.push({
        severity: 'info',
        message: `${count} children named "${name}" in "${node.name}" — ambiguous for node operations`,
        suggestion: 'Give unique names to distinguish siblings'
      })
    }
  }
}

export function detectLayoutIssues(
  node: SceneNode,
  graph: SceneGraph,
  issues: DescribeIssue[]
): void {
  if (!CONTAINER_TYPES.has(node.type)) return

  const isRow = node.layoutMode === 'HORIZONTAL'
  const children = node.childIds
    .map((id) => graph.getNode(id))
    .filter((c): c is SceneNode => c?.visible === true && c.layoutPositioning !== 'ABSOLUTE')

  const ctx: LayoutContext = { node, graph, isRow, children, issues }

  checkTextVisibility(ctx)
  checkDuplicateNames(ctx)
  checkFillWithoutFlex(ctx)
  checkChildUndersize(ctx)
  checkAbsoluteInFlex(ctx)

  if (node.layoutMode === 'NONE') return

  if (node.layoutWrap === 'WRAP' && counterAxisSpacingOf(node) <= 0 && children.length > 1) {
    issues.push({
      severity: 'warning',
      message: `"${node.name}" uses wrap but no rowGap — rows stick together`,
      suggestion: 'Add rowGap={8}'
    })
  }

  checkAlignmentIssues(ctx)
  checkDividerOrientation(ctx)
  checkGrowInHug(ctx)
  checkGrowSizeConflict(ctx)
  checkChildOverflow(ctx)
  checkHugCollapse(ctx)
  checkTextOverflow(ctx)
  checkCrossAxisOverflow(ctx)
  checkSiblingHeightConsistency(ctx)
  checkNestedFlexWithoutFill(ctx)
}
