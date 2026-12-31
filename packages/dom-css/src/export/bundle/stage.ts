import type {
  DesignDocument,
  DesignElement,
  DesignNode,
  DesignStyleDeclaration
} from '#dom-css/types'

import type { SceneNode } from '@open-pencil/scene-graph'
import { maxOf, minOf } from '@open-pencil/std/arrays'

import { letterSpacingRoomCSS, letterSpacingToCSS } from '../css'
import { hugs, withoutFill } from '../size'
import { uniformLetterSpacing } from '../text'
import { turnShift } from '../turn'

/** Where a standalone page's layers sit on the canvas: the stage that fits them all. */
export interface StageBounds {
  minX: number
  minY: number
  width: number
  height: number
}

/** A layer's laid-out size, with the room a spaced text's lines need for the spacing that ends them. */
function laidOutSize(source: SceneNode, axis: 'width' | 'height'): string {
  const size = `${source[axis]}px`
  const spacing = axis === 'width' && source.type === 'TEXT' && uniformLetterSpacing(source)
  if (!spacing || spacing.value === 0) return size
  return letterSpacingRoomCSS(spacing, letterSpacingToCSS(spacing), { width: size }).width
}

/**
 * A layer's own style without what its place in its parent gave it: margins that make room in the
 * parent's flow, a minimum of the parent's whole width, and a size the parent sets, which is written
 * as it was laid out.
 */
function outOfParent(node: DesignElement, source: SceneNode): DesignStyleDeclaration {
  const style = Object.fromEntries(
    Object.entries(node.inlineStyle ?? {}).filter(([property]) => !property.startsWith('margin'))
  )
  const minWidth = withoutFill(style['min-width'])
  if (minWidth === undefined) delete style['min-width']
  else style['min-width'] = minWidth
  for (const axis of ['width', 'height'] as const) {
    const size = Object.hasOwn(style, axis) ? style[axis] : undefined
    const setByParent = size === undefined ? !hugs(source, axis) : size.includes('%')
    if (setByParent && source[axis] > 0) style[axis] = laidOutSize(source, axis)
  }
  return style
}

/** A top-level layer pinned where the canvas has it; the layers in it are placed by their parents. */
function stagedNode(node: DesignNode, stage: StageBounds): DesignNode {
  if (node.type === 'text' || !node.sourceSceneNode) return node
  const source = node.sourceSceneNode
  const shift = turnShift(source)
  return {
    ...node,
    inlineStyle: {
      ...outOfParent(node, source),
      position: 'absolute',
      left: `${source.x + shift.x - stage.minX}px`,
      top: `${source.y + shift.y - stage.minY}px`
    }
  }
}

/** The stage that fits a document's top-level layers, at least a pixel each way. */
export function stageBounds(document: DesignDocument): StageBounds {
  const sources = document.children.flatMap((node) =>
    node.type === 'element' && node.sourceSceneNode ? [node.sourceSceneNode] : []
  )
  if (sources.length === 0) return { minX: 0, minY: 0, width: 1, height: 1 }
  const minX = minOf(sources.map((source) => source.x))
  const minY = minOf(sources.map((source) => source.y))
  const maxX = maxOf(sources.map((source) => source.x + source.width))
  const maxY = maxOf(sources.map((source) => source.y + source.height))
  return { minX, minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }
}

/** A document's layers placed on its stage where the canvas has them. */
export function stagedNodes(document: DesignDocument, stage: StageBounds): DesignNode[] {
  return document.children.map((node) => stagedNode(node, stage))
}
