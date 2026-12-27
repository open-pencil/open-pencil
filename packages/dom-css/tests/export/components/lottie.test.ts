import { describe, expect, test } from 'bun:test'

import { holdsLottie } from '#dom-css/export/components/lottie'
import type { ComponentElement } from '#dom-css/export/components/model'

const element = (fields: Partial<ComponentElement> = {}): ComponentElement => ({
  type: 'element',
  part: null,
  tag: 'div',
  className: 'box',
  attrs: {},
  bindings: [],
  children: [],
  ...fields
})

const canvas = element({ tag: 'canvas', className: 'box__canvas', lottie: 'animation.lottie' })

describe('a component that draws a Lottie canvas', () => {
  test('plays the canvases it passes to an instance-swap property, which it renders', () => {
    const reference = {
      type: 'reference' as const,
      component: 'Card',
      className: 'card',
      props: [],
      model: null,
      swaps: [{ name: 'icon', content: [canvas] }]
    }
    expect(holdsLottie(element({ children: [reference] }))).toBe(true)
  })

  test('leaves the canvases of another component it uses to that component', () => {
    const reference = {
      type: 'reference' as const,
      component: 'Card',
      className: 'card',
      props: [],
      model: null
    }
    expect(holdsLottie(element({ children: [reference] }))).toBe(false)
    expect(holdsLottie(element({ children: [canvas] }))).toBe(true)
  })
})
