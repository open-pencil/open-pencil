import { describe, expect, test } from 'bun:test'

import { serializeHTML, serializeNode } from '#dom-css/export/html'
import type { DesignDocument, DesignElement } from '#dom-css/types'

const element = (tagName: string, children: DesignElement[] = []): DesignElement => ({
  type: 'element',
  tagName,
  attrs: {},
  children
})

describe('HTML serialization', () => {
  test("writes HTML's void elements open, and SVG's image closed", () => {
    const document: DesignDocument = {
      type: 'document',
      children: [
        element('div', [element('img'), element('br'), element('svg', [element('image')])])
      ]
    }
    const html = serializeHTML(document)
    expect(html).toContain('<img>')
    expect(html).toContain('<br>')
    expect(html).not.toContain('</img>')
    expect(html).toContain('<image></image>')
  })
})

test('a node serialized alone takes Tailwind utilities too', () => {
  const node: DesignElement = {
    type: 'element',
    tagName: 'div',
    attrs: {},
    inlineStyle: { display: 'flex' },
    children: []
  }
  expect(serializeNode(node, { style: 'tailwind' })).toBe('<div class="flex"></div>')
})
