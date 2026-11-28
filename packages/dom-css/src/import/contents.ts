import type { DesignDocument, DesignElement, DesignNode } from '../types'
import { mergedStyle, pickStyle } from './css-values'

/** Whether a node is text that shows something, not white space between elements. */
function showsText(node: DesignNode): boolean {
  return node.type === 'text' && node.text.trim().length > 0
}

/**
 * Whether an element generates no box of its own, `display: contents`, so its children are its
 * parent's as CSS lays them out. One that holds text of its own keeps it, as the text takes its
 * style from the element.
 */
function hasNoBox(node: DesignNode): node is DesignElement {
  if (node.type !== 'element') return false
  if (pickStyle(mergedStyle(node), 'display')?.trim() !== 'contents') return false
  return !node.children.some(showsText)
}

function withoutBoxless(children: readonly DesignNode[]): DesignNode[] {
  return children.flatMap((child) => (hasNoBox(child) ? withoutBoxless(child.children) : [child]))
}

/**
 * Replaces, in place, each element of the document that generates no box with its children, as
 * CSS lays a `display: contents` element's children out in its parent. Every other element stays
 * the same object, so what other steps of the import match elements by, such as their marks and
 * the layers they become, holds.
 */
export function flattenContentsBoxes(parent: DesignDocument | DesignElement): void {
  parent.children = withoutBoxless(parent.children)
  for (const child of parent.children) {
    if (child.type === 'element') flattenContentsBoxes(child)
  }
}
