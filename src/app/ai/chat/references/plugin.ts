import type { ComarkPlugin, ElementNode, Node } from 'comark'
import { textContent, visit } from 'comark/utils'

import { isMarkdownElement } from '@open-pencil/core/text'

import { linkElements } from '@/app/shell/markdown/links'

import { parseReferenceURL } from './link'
import { splitAfter, splitBefore } from './punctuation'

/** The inline component a reference in a reply renders as; the chat's renderer registers it. */
export const CHAT_REFERENCE = 'chat-reference'

function isReference(node: Node | undefined): node is ElementNode {
  return node !== undefined && isMarkdownElement(node) && node[0] === CHAT_REFERENCE
}

function holdsReference(node: Node): boolean {
  if (!isMarkdownElement(node)) return false
  const [, , ...children] = node
  return children.some(isReference)
}

/** Moves the punctuation touching each reference into it, so a line never breaks between them. */
function holdPunctuation(children: readonly Node[]): Node[] {
  const result: Node[] = []
  for (const child of children) {
    const previous = result.at(-1)
    if (typeof child === 'string' && isReference(previous)) {
      const { rest, marks } = splitAfter(child)
      if (marks) previous[1].after = marks
      if (rest) result.push(rest)
    } else if (typeof previous === 'string' && isReference(child)) {
      const { rest, marks } = splitBefore(previous)
      if (marks) child[1].before = marks
      if (!rest) result.pop()
      else result[result.length - 1] = rest
      result.push(child)
    } else result.push(child)
  }
  return result
}

/** Turns each reference link of a reply into the `chat-reference` element. */
export function referencePlugin(): ComarkPlugin {
  const links = linkElements('chat-references', (href, link) => {
    const reference = parseReferenceURL(href)
    if (!reference) return null
    const [, , ...children] = link
    const { kind, id } = reference
    return [CHAT_REFERENCE, { kind, target: id, label: textContent(link) }, ...children]
  })
  return {
    ...links,
    async post(state) {
      await links.post?.(state)
      visit(state.tree, holdsReference, (node) => {
        const [tag, attributes, ...children] = node as ElementNode
        const element: ElementNode = [tag, attributes, ...holdPunctuation(children)]
        return element
      })
    }
  }
}
