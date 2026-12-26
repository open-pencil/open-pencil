import { expect, test } from 'bun:test'

import { inlineStyles } from '#core/icons/svg/presentation'

function stylesOf(style: string): Record<string, string> {
  return Object.fromEntries(inlineStyles({ getAttribute: () => style }))
}

test('reads a value whole when a url or a string in it has a semicolon', () => {
  const mask = 'url(data:image/svg+xml;utf8;fill:blue,AA)'
  expect(stylesOf(`mask-image: ${mask}; font-family: "Semi;colon"; fill: red`)).toEqual({
    'mask-image': mask,
    'font-family': '"Semi;colon"',
    fill: 'red'
  })
})

test('picks the last declaration of a property, or its last important one', () => {
  expect(stylesOf('fill: red; fill: blue; stroke: red !important; stroke: blue')).toEqual({
    fill: 'blue',
    stroke: 'red'
  })
})
