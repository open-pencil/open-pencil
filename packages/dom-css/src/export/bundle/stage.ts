import type { DesignDocument, DesignNode } from '#dom-css/types'

import { maxOf, minOf } from '@open-pencil/std/arrays'

import { turnShift } from '../turn'

/** Where a standalone page's layers sit on the canvas: the stage that fits them all. */
export interface StageBounds {
  minX: number
  minY: number
  width: number
  height: number
}

/** A top-level layer pinned where the canvas has it; the layers in it are placed by their parents. */
function stagedNode(node: DesignNode, stage: StageBounds): DesignNode {
  if (node.type === 'text' || !node.sourceSceneNode) return node
  const source = node.sourceSceneNode
  const shift = turnShift(source)
  return {
    ...node,
    inlineStyle: {
      ...node.inlineStyle,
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
