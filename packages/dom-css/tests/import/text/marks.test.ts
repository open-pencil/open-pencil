import { describe, expect, it } from 'bun:test'

import { COMPONENT_ATTRIBUTES } from '#dom-css/import/attributes/component'
import { designDocumentToSceneGraph } from '#dom-css/import/scene-graph'
import type { DesignElement } from '#dom-css/types'

const TEXT_STYLE = { 'font-family': 'Inter', 'font-size': '14px', display: 'inline' }

function part(mark: string, words: string): DesignElement {
  return {
    type: 'element',
    tagName: 'span',
    attrs: { [COMPONENT_ATTRIBUTES.reka]: mark },
    computedStyle: TEXT_STYLE,
    children: [{ type: 'text', text: words }]
  }
}

describe('marked elements in running text', () => {
  it('keeps a marked span a layer of its own rather than a run of its parent’s text', () => {
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: { 'font-family': 'Inter', 'font-size': '14px', display: 'block' },
          children: [
            part('Dialog.Title', 'Edit profile'),
            { type: 'text', text: ' ' },
            part('Dialog.Description', 'Save when done.')
          ]
        }
      ]
    })
    const texts = graph
      .flattenTree(graph.getPages()[0].id)
      .flatMap(({ node }) => (node.type === 'TEXT' ? [node.text.trim()] : []))

    expect(texts).toContain('Edit profile')
    expect(texts).toContain('Save when done.')
    expect(texts.some((text) => text.includes('Edit profile') && text.includes('Save'))).toBe(false)
  })
})
