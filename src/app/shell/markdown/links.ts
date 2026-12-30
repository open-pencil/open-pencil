import { defineComarkPlugin, type ComarkPlugin, type ElementNode } from 'comark'
import { visit } from 'comark/utils'

import { isMarkdownElement } from '@open-pencil/core/text'

/**
 * A plugin that turns the links `element` answers for into the element it returns, wherever
 * Markdown reads a link; every other link stays one. It runs before the security plugin, which
 * would drop an `openpencil:` address.
 */
export function linkElements(
  name: string,
  element: (href: string, link: ElementNode) => ElementNode | null
): ComarkPlugin {
  return defineComarkPlugin(() => ({
    name,
    post(state) {
      visit(
        state.tree,
        (node) => isMarkdownElement(node) && node[0] === 'a',
        (node) => {
          const link = node as ElementNode
          const { href } = link[1]
          return typeof href === 'string' ? (element(href, link) ?? undefined) : undefined
        }
      )
    }
  }))()
}
