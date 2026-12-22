import { defineComarkPlugin, type ElementNode } from 'comark'
import { textContent, visit } from 'comark/utils'

import { isMarkdownElement } from '@open-pencil/core/text'

import { parseReferenceURL } from './link'

/** The inline component a reference in a reply renders as; the chat's renderer registers it. */
export const CHAT_REFERENCE = 'chat-reference'

/**
 * Turns each reference link of a reply into the `chat-reference` element, wherever Markdown reads
 * a link. It runs before the security plugin, which would drop the `openpencil:` address, and
 * every other link stays a link.
 */
export const referencePlugin = defineComarkPlugin(() => ({
  name: 'chat-references',
  post(state) {
    visit(
      state.tree,
      (node) => isMarkdownElement(node) && node[0] === 'a',
      (node) => {
        const [, attributes, ...children] = node as ElementNode
        const href = attributes.href
        const reference = typeof href === 'string' ? parseReferenceURL(href) : null
        if (!reference) return undefined
        const { kind, id } = reference
        const element: ElementNode = [
          CHAT_REFERENCE,
          { kind, target: id, label: textContent(node) },
          ...children
        ]
        return element
      }
    )
  }
}))
