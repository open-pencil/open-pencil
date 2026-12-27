import { describe, expect, it } from 'bun:test'

import { flattenContentsBoxes } from '#dom-css/import/contents'
import type { DesignDocument, DesignElement } from '#dom-css/types'

function element(
  tagName: string,
  style: Record<string, string>,
  children: DesignElement['children'],
  attrs: Record<string, string> = {}
): DesignElement {
  return { type: 'element', tagName, attrs, inlineStyle: style, children }
}

describe('flattenContentsBoxes', () => {
  it("lays a display: contents element's boxes out as its parent's", () => {
    const a = element('div', { display: 'block' }, [])
    const b = element('div', { display: 'block' }, [])
    const document: DesignDocument = {
      type: 'document',
      children: [element('div', {}, [element('div', { display: 'contents' }, [a, b])])]
    }
    flattenContentsBoxes(document)
    const [parent] = document.children
    expect(parent.type === 'element' && parent.children).toEqual([a, b])
  })

  it('keeps one that gives inline elements their text style, or that the page marks', () => {
    const styled = element('span', { display: 'contents', color: 'red' }, [
      element('span', {}, [{ type: 'text', text: 'red' }])
    ])
    const marked = element(
      'div',
      { display: 'contents' },
      [element('div', { display: 'block' }, [])],
      {
        'data-op-component-set': 'Pair'
      }
    )
    const document: DesignDocument = { type: 'document', children: [styled, marked] }
    flattenContentsBoxes(document)
    expect(document.children).toEqual([styled, marked])
  })
})
