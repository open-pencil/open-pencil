import { describe, expect, test } from 'bun:test'

import { colorToFillFromCSS, colorToStrokeFromCSS } from '#dom-css/import/css-values'

describe('a CSS color as a paint', () => {
  // Text draws at its color's alpha times its paint's opacity, so an alpha kept in both draws
  // it squared: a 50% color at 25%.
  test('keeps its channels opaque and its alpha as the paint’s opacity', () => {
    const [fill] = colorToFillFromCSS('rgba(10, 20, 30, 0.5)')
    expect(fill).toMatchObject({ opacity: 0.5, color: { a: 1 } })
    const [stroke] = colorToStrokeFromCSS('rgba(10, 20, 30, 0.25)', '1px')
    expect(stroke).toMatchObject({ opacity: 0.25, color: { a: 1 } })
  })
})
