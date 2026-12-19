import { expect, test } from 'bun:test'

import { liveElementToDesignDocument } from '#dom-css/runtime/live'
import type { DesignElement, DesignNode } from '#dom-css/types'
import { Window } from 'happy-dom'

function texts(node: DesignNode): string[] {
  if (node.type === 'text') return [node.text]
  return node.children.flatMap(texts)
}

/** A happy-dom element as the DOM's own types name it. */
function domElement(node: object): Element {
  if (!('tagName' in node)) throw new TypeError('The node is not an element.')
  return node as Element
}

test('a live read shows what a script put in a field, which no attribute holds', async () => {
  const window = new Window()
  const root = window.document.createElement('div')
  root.innerHTML = '<input placeholder="Name"><textarea></textarea>'
  window.document.body.append(root)
  const [input, area] = [root.querySelector('input'), root.querySelector('textarea')]
  if (!input || !area) throw new Error('The fields were not parsed.')
  input.value = 'Ada'
  area.value = 'Notes'

  const read = await liveElementToDesignDocument(domElement(root))
  const [field, textArea] = read.children as DesignElement[]

  expect(texts(field)).toEqual(['Ada'])
  expect(texts(textArea)).toEqual(['Notes'])
  expect(root.querySelectorAll('input')).toHaveLength(1)
  await window.happyDOM.close()
})
