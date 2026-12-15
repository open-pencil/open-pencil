import type { ElementNode, Node } from 'comark/core'

/**
 * Whether a node of Comark's tree is an element. Text is a string, and a comment, such as
 * `<!-- note -->`, is an array with no tag, which shows nothing.
 */
export function isMarkdownElement(node: Node | undefined): node is ElementNode {
  return Array.isArray(node) && typeof node[0] === 'string'
}

/** An element's children, after its tag and attributes. */
export function markdownChildren(node: ElementNode): Node[] {
  const [, , ...children] = node
  return children
}

/** An element's attribute, when it is a string. */
export function markdownAttribute(node: ElementNode, name: string): string | undefined {
  const value = node[1][name]
  return typeof value === 'string' ? value : undefined
}
