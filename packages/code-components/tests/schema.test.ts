import { describe, expect, test } from 'bun:test'

import {
  HOST_CHANGED,
  HOST_ESCAPE,
  HOST_READY,
  HOST_RESULT,
  HOST_WHEEL,
  hostFrameMessageSchema
} from '#code-components/schema'
import * as v from 'valibot'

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

test('a frame says it is ready, that its components changed, and what a live one left alone', () => {
  expect(v.safeParse(hostFrameMessageSchema, { type: HOST_READY }).success).toBe(true)
  expect(v.safeParse(hostFrameMessageSchema, { type: HOST_CHANGED }).success).toBe(true)
  expect(v.safeParse(hostFrameMessageSchema, { type: HOST_ESCAPE }).success).toBe(true)
  expect(v.safeParse(hostFrameMessageSchema, { type: 'open-pencil-other' }).success).toBe(false)
})

test('a wheel gesture a live frame passes on keeps what pans and zooms, and nothing else', () => {
  const wheel = {
    deltaX: 0,
    deltaY: -12,
    deltaMode: 0,
    clientX: 40,
    clientY: 30,
    ctrlKey: true,
    metaKey: false,
    shiftKey: false,
    altKey: false
  }
  const parsed = v.parse(hostFrameMessageSchema, { type: HOST_WHEEL, ...wheel, target: 'x' })

  expect(parsed).toEqual({ type: HOST_WHEEL, ...wheel })
  expect(v.safeParse(hostFrameMessageSchema, { type: HOST_WHEEL, deltaY: 1 }).success).toBe(false)
})

describe('the components a project offers', () => {
  test('an answer lists them by module, and one of an unknown framework is refused', () => {
    const card = { module: '/src/Card.vue', framework: 'vue', filename: 'Card.vue' }
    const listed = v.safeParse(hostFrameMessageSchema, {
      type: HOST_RESULT,
      id: 'r1',
      ok: true,
      components: [card]
    })
    expect(listed.success && listed.output).toMatchObject({ components: [card] })
    const unknown = v.safeParse(hostFrameMessageSchema, {
      type: HOST_RESULT,
      id: 'r1',
      ok: true,
      components: [{ ...card, framework: 'svelte' }]
    })
    expect(unknown.success).toBe(false)
  })

  test('a failed mount says which props the component declares', () => {
    const props = [{ name: 'title', types: ['String'], required: true }]
    const failed = v.safeParse(hostFrameMessageSchema, {
      type: HOST_RESULT,
      id: 'r1',
      ok: false,
      error: 'title is undefined',
      props
    })
    expect(failed.success && failed.output).toMatchObject({ ok: false, props })
  })
})
