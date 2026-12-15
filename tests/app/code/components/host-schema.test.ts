import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { HOST_RESULT, hostFrameMessageSchema } from '@/app/code/components/host/schema'

/** A render's answer whose snapshot is one element holding `children`. */
function answer(element: Record<string, unknown>) {
  return {
    type: HOST_RESULT,
    id: 'r1',
    ok: true,
    snapshot: { type: 'document', children: [element] }
  }
}

const box = { x: 0, y: 0, width: 100, height: 40 }

describe('what a component host frame reports', () => {
  test('a rendered element keeps its styles, its box, and its text', () => {
    const element = {
      type: 'element',
      tagName: 'div',
      attrs: { class: 'card', 'data-op-source': '3:5' },
      computedStyle: { display: 'block' },
      layout: { box },
      children: [{ type: 'text', text: 'Hello', lines: [box], lineStarts: [0] }]
    }

    const parsed = v.parse(hostFrameMessageSchema, answer(element))

    expect(parsed).toMatchObject({ snapshot: { children: [element] } })
  })

  test('fields a read never gives are dropped, at any depth', () => {
    const forged = {
      type: 'element',
      tagName: 'div',
      attrs: {},
      sourceSceneNodeId: '1:2',
      children: [{ type: 'element', tagName: 'p', attrs: {}, children: [], shader: {} }]
    }

    const parsed = v.parse(hostFrameMessageSchema, answer(forged))

    expect(parsed).toMatchObject({
      snapshot: {
        children: [
          {
            type: 'element',
            tagName: 'div',
            attrs: {},
            children: [{ type: 'element', tagName: 'p', attrs: {}, children: [] }]
          }
        ]
      }
    })
    expect(JSON.stringify(parsed)).not.toContain('sourceSceneNodeId')
    expect(JSON.stringify(parsed)).not.toContain('shader')
  })

  test('a node of no known kind, or a box that is no box, is refused', () => {
    const unknown = { type: 'comment', text: 'x' }
    const unsized = { type: 'element', tagName: 'div', attrs: {}, children: [], layout: { box: 1 } }

    expect(v.safeParse(hostFrameMessageSchema, answer(unknown)).success).toBe(false)
    expect(v.safeParse(hostFrameMessageSchema, answer(unsized)).success).toBe(false)
  })
})
