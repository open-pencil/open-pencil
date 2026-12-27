import type {
  DesignDocument,
  DesignElement,
  DesignNode,
  DesignStyleDeclaration
} from '#dom-css/types'

import { maxOf, minOf } from '@open-pencil/std/arrays'

/** Where a standalone page's layers sit on the canvas: the stage that fits them all. */
export interface StageBounds {
  minX: number
  minY: number
  width: number
  height: number
}

/** The displays that place their children by layout, as auto layout and grids export. */
const LAID_OUT = new Set(['flex', 'inline-flex', 'grid', 'inline-grid'])

function stagedStyle(
  node: DesignElement,
  parent: DesignElement | undefined,
  stage: StageBounds
): DesignStyleDeclaration | undefined {
  const source = node.sourceSceneNode
  if (!source) return node.inlineStyle
  // A layer in its parent's auto layout stays in the flow that places it, and sizes its parent
  // when that hugs it; only a layer placed on its own is pinned where the canvas has it.
  if (
    parent &&
    LAID_OUT.has(parent.inlineStyle?.display ?? '') &&
    node.inlineStyle?.position !== 'absolute'
  )
    return node.inlineStyle
  return {
    ...node.inlineStyle,
    position: 'absolute',
    left: `${source.x - (parent ? 0 : stage.minX)}px`,
    top: `${source.y - (parent ? 0 : stage.minY)}px`
  }
}

function stagedNode(node: DesignNode, stage: StageBounds, parent?: DesignElement): DesignNode {
  if (node.type === 'text') return node
  return {
    ...node,
    inlineStyle: stagedStyle(node, parent, stage),
    children: node.children.map((child) => stagedNode(child, stage, node))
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
