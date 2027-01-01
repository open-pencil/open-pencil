import { afterAll, describe, expect, test } from 'bun:test'

import {
  createSVGRenderer,
  expectPixelNear,
  layerTree,
  readPixel,
  type RGBA
} from '#core-tests/helpers/svg-import'

import {
  createSVGNodes,
  prepareSVGImport,
  renderNodesToSVG,
  svgImportFonts
} from '@open-pencil/core/io/formats/svg'
import { SceneGraph } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { expectDefined } from '@open-pencil/test-support/assert'

const SIZE = 100

const { renderSVG, destroy } = await createSVGRenderer()
afterAll(destroy)

const RED_BOX = '<rect id="box" width="100" height="100" fill="red" mask="url(#m)"/>'

function svg(defs: string, body = RED_BOX): string {
  return `<svg viewBox="0 0 100 100"><defs>${defs}</defs>${body}</svg>`
}

/** The colors an import draws at `points`, on transparency. */
async function drawnAt(markup: string, points: Array<[number, number]>): Promise<RGBA[]> {
  const pixels = await renderSVG(markup, { transparentFrame: true })
  return points.map(([x, y]) => readPixel(pixels, SIZE, x, y))
}

const RED: RGBA = [255, 0, 0, 255]
const HIDDEN: RGBA = [0, 0, 0, 0]

describe('SVG masks import as the layers Figma makes', () => {
  test('wraps a masked shape in a mask group sized to its mask', () => {
    expect(
      layerTree(svg('<mask id="m"><circle cx="50" cy="50" r="40" fill="white"/></mask>'))
    ).toEqual([
      'FRAME "Frame" 0,0 100x100',
      '  GROUP "Mask group" 10,10 80x80',
      '    GROUP "Group" 10,10 80x80 mask=LUMINANCE',
      '      VECTOR "Vector" 10,10 80x80',
      '    VECTOR "box" 0,0 100x100'
    ])
  })

  test('wraps a masked group once, leaving its siblings outside', () => {
    expect(
      layerTree(
        svg(
          '<mask id="m"><rect x="10" y="10" width="80" height="80" fill="white"/><circle cx="50" cy="50" r="20" fill="black"/></mask>',
          '<g id="art" mask="url(#m)" opacity="0.5"><rect width="100" height="50" fill="green"/><rect y="50" width="100" height="50" fill="orange"/></g><rect width="10" height="10" fill="blue"/>'
        )
      )
    ).toEqual([
      'FRAME "Frame" 0,0 100x100',
      '  GROUP "Mask group" 10,10 80x80',
      '    GROUP "Group" 10,10 80x80 mask=LUMINANCE',
      '      VECTOR "Vector" 10,10 80x80',
      '      VECTOR "Vector" 30,30 40x40',
      '    GROUP "art" 0,0 100x100 opacity=0.5',
      '      VECTOR "Vector" 0,0 100x50',
      '      VECTOR "Vector" 0,50 100x50',
      '  VECTOR "Vector" 0,0 10x10'
    ])
  })

  test.each(['style="mask-type:alpha"', 'mask-type="alpha"'])(
    'masks by alpha with %s',
    (maskType) => {
      const tree = layerTree(svg(`<mask id="m" ${maskType}><rect width="50" height="100"/></mask>`))
      expect(tree[2]).toBe('    GROUP "Group" 0,0 50x100 mask=ALPHA')
    }
  )

  test('puts the mask outside the clip of the same shape', () => {
    expect(
      layerTree(
        svg(
          '<clipPath id="c"><rect width="50" height="100"/></clipPath><mask id="m"><circle cx="50" cy="50" r="40" fill="white"/></mask>',
          '<rect id="box" width="100" height="100" fill="red" clip-path="url(#c)" mask="url(#m)"/>'
        )
      )
    ).toEqual([
      'FRAME "Frame" 0,0 100x100',
      '  GROUP "Mask group" 10,10 80x80',
      '    GROUP "Group" 10,10 80x80 mask=LUMINANCE',
      '      VECTOR "Vector" 10,10 80x80',
      '    GROUP "Clip path group" 0,0 50x100',
      '      GROUP "c" 0,0 50x100 mask=VECTOR',
      '        VECTOR "Vector" 0,0 50x100',
      '      VECTOR "box" 0,0 100x100'
    ])
  })

  test('keeps the groups, names, and text a mask draws', () => {
    const tree = layerTree(
      svg(
        '<mask id="m"><g id="inner"><rect id="a" width="50" height="100" fill="white"/></g><text x="50" y="60" font-size="40" fill="white">Hi</text></mask>'
      )
    )
    expect(tree.map((line) => line.replace(/ [-\d]+,.*?(?= mask|$)/, ''))).toEqual([
      'FRAME "Frame"',
      '  GROUP "Mask group"',
      '    GROUP "Group" mask=LUMINANCE',
      '      GROUP "inner"',
      '        VECTOR "a"',
      '      TEXT "Hi"',
      '    VECTOR "box"'
    ])
  })

  test('ignores a mask that is missing, empty, or masks itself', () => {
    const unmasked = ['FRAME "Frame" 0,0 100x100', '  VECTOR "box" 0,0 100x100']
    expect(layerTree(svg(''))).toEqual(unmasked)
    expect(layerTree(svg('<mask id="m"/>'))).toEqual(unmasked)
    expect(
      layerTree(
        svg('<mask id="m"><rect width="50" height="100" fill="white" mask="url(#m)"/></mask>')
      )
    ).toEqual([
      'FRAME "Frame" 0,0 100x100',
      '  GROUP "Mask group" 0,0 50x100',
      '    GROUP "Group" 0,0 50x100 mask=LUMINANCE',
      '      VECTOR "Vector" 0,0 50x100',
      '    VECTOR "box" 0,0 100x100'
    ])
  })

  test('loads the fonts of text inside a mask', () => {
    const data = expectDefined(
      prepareSVGImport(
        svg('<mask id="m"><text y="50" font-family="Lobster" fill="white">Hi</text></mask>')
      ),
      'import'
    )
    expect(svgImportFonts(data)).toEqual([
      { family: 'Lobster', style: 'Regular', characters: 'Hi' }
    ])
  })
})

/** Expected colors are what Chromium draws, on white made transparent. */
describe('SVG masks draw as browsers draw them', () => {
  test('shows as much as the mask is bright', async () => {
    const [white, black, grey] = await drawnAt(
      svg(
        '<mask id="m"><rect width="70" height="100" fill="white"/><rect x="30" width="40" height="100" fill="black"/><rect x="70" width="30" height="100" fill="#808080"/></mask>'
      ),
      [
        [15, 50],
        [50, 50],
        [85, 50]
      ]
    )
    expectPixelNear(white, RED)
    expect(black).toEqual(HIDDEN)
    expectPixelNear(grey, [255, 0, 0, 128])
  })

  test.each([
    ['fill opacity', '<rect width="100" height="100" fill="white" fill-opacity="0.5"/>'],
    ['layer opacity', '<rect width="100" height="100" fill="white" opacity="0.5"/>']
  ])('shows half through half-opaque white, by %s', async (_, content) => {
    const [middle] = await drawnAt(svg(`<mask id="m">${content}</mask>`), [[50, 50]])
    expectPixelNear(middle, [255, 0, 0, 128])
  })

  test('fades out through a gradient to transparent white', async () => {
    const [start, middle, end] = await drawnAt(
      svg(
        '<linearGradient id="g"><stop stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient><mask id="m"><rect width="100" height="100" fill="url(#g)"/></mask>'
      ),
      [
        [10, 50],
        [50, 50],
        [90, 50]
      ]
    )
    expectPixelNear(start, [255, 0, 0, 228], 3)
    expectPixelNear(middle, [255, 0, 0, 126], 3)
    expectPixelNear(end, [255, 0, 0, 24], 3)
  })

  test('fits content in box fractions over the shapes it masks', async () => {
    const [left, right] = await drawnAt(
      svg(
        '<mask id="m" maskContentUnits="objectBoundingBox"><rect width="0.5" height="1" fill="white"/></mask>',
        '<g mask="url(#m)"><rect x="20" y="20" width="20" height="60" fill="red"/><rect x="60" y="20" width="20" height="60" fill="red"/></g>'
      ),
      [
        [30, 50],
        [70, 50]
      ]
    )
    expectPixelNear(left, RED)
    expect(right).toEqual(HIDDEN)
  })

  test.each([
    ['user space', 'maskUnits="userSpaceOnUse" x="0" y="0" width="50%" height="100"'],
    ['box fractions', 'x="0" y="0" width="0.5" height="1"']
  ])('hides what lies past a region in %s', async (_, region) => {
    const [inside, outside] = await drawnAt(
      svg(`<mask id="m" ${region}><rect width="100" height="100" fill="white"/></mask>`),
      [
        [25, 50],
        [75, 50]
      ]
    )
    expectPixelNear(inside, RED)
    expect(outside).toEqual(HIDDEN)
  })

  test('hides everything through a region without a size', async () => {
    const [middle] = await drawnAt(
      svg('<mask id="m" width="0"><rect width="100" height="100" fill="white"/></mask>'),
      [[50, 50]]
    )
    expect(middle).toEqual(HIDDEN)
  })

  test('turns a region and content in box fractions with the element they mask', async () => {
    const half = '<rect width="0.5" height="1" fill="white"/>'
    const box =
      '<rect x="20" y="30" width="60" height="40" fill="red" transform="rotate(90 50 50)" mask="url(#m)"/>'
    for (const mask of [
      `<mask id="m" maskContentUnits="objectBoundingBox">${half}</mask>`,
      '<mask id="m" x="0" y="0" width="0.5" height="1"><rect width="100" height="100" fill="white"/></mask>'
    ]) {
      const [top, bottom] = await drawnAt(svg(mask, box), [
        [50, 35],
        [50, 65]
      ])
      expectPixelNear(top, RED)
      expect(bottom).toEqual(HIDDEN)
    }
  })

  test('leaves out a region that a rotated element stays inside', () => {
    const tree = layerTree(
      svg(
        '<mask id="m"><rect width="100" height="100" fill="white"/></mask>',
        '<rect x="30" y="30" width="40" height="40" transform="rotate(45 50 50)" mask="url(#m)"/>'
      )
    )
    expect(tree.filter((line) => line.includes('region'))).toEqual([])
  })

  test.each([
    [
      'a rotated element whose corners reach past it',
      '<rect y="-50" width="100" height="150" fill="white"/>',
      '<g transform="rotate(45 50 20)"><circle cx="50" cy="20" r="30" mask="url(#m)"/></g>'
    ],
    [
      'text masked by text',
      '<text x="5" y="60" fill="white">MMM</text>',
      '<text x="5" y="60" mask="url(#m)">MMM</text>'
    ],
    [
      'a mitered corner',
      '<rect width="100" height="100" fill="white"/>',
      '<path d="M35 10L50 34L65 10" fill="none" stroke="red" stroke-width="10" mask="url(#m)"/>'
    ]
  ])('keeps a region that may cut %s', (_, content, body) => {
    const tree = layerTree(
      svg(
        `<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="40">${content}</mask>`,
        body
      )
    )
    expect(tree.filter((line) => line.includes('"region"'))).toHaveLength(1)
  })

  test('imports a mask whose region a transform flattens', () => {
    const tree = layerTree(
      svg(
        '<mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="50" height="50"><rect width="90" height="90" fill="white"/></mask>',
        '<rect width="50" height="50"/><g transform="scale(0 1)"><rect width="90" height="90" mask="url(#m)"/></g>'
      )
    )
    expect(tree).toContain('  VECTOR "Vector" 0,0 50x50')
  })

  test('measures the box of a group without its empty paths', async () => {
    const [left, right] = await drawnAt(
      svg(
        '<mask id="m" maskContentUnits="objectBoundingBox"><rect width="0.5" height="1" fill="white"/></mask>',
        '<g mask="url(#m)"><path d=" "/><rect x="50" y="50" width="50" height="50" fill="red"/></g>'
      ),
      [
        [60, 75],
        [90, 75]
      ]
    )
    expectPixelNear(left, RED)
    expect(right).toEqual(HIDDEN)
  })

  test('ignores hidden artwork when it reads a mask and what it masks', async () => {
    const [half] = await drawnAt(
      svg(
        '<mask id="m"><rect width="100" height="100" fill="white" fill-opacity="0.5"/><rect width="9" height="9" display="none"/></mask>'
      ),
      [[50, 50]]
    )
    expectPixelNear(half, [255, 0, 0, 128])
    const [, right] = await drawnAt(
      svg(
        '<mask id="m" maskContentUnits="objectBoundingBox"><rect width="0.5" height="1" fill="white"/></mask>',
        '<g mask="url(#m)"><rect width="100" height="100" fill="red"/><text display="none">x</text></g>'
      ),
      [
        [25, 50],
        [75, 50]
      ]
    )
    expect(right).toEqual(HIDDEN)
  })

  test('takes paint from the elements around the mask, black without any', async () => {
    const box = '<rect width="100" height="100" fill="red" mask="url(#m)"/>'
    const mask = '<mask id="m"><rect width="100" height="100"/></mask>'
    const [black] = await drawnAt(svg(mask, box), [[50, 50]])
    const [white] = await drawnAt(svg(`<g fill="white" display="none">${mask}</g>`, box), [
      [50, 50]
    ])
    expect(black).toEqual(HIDDEN)
    expectPixelNear(white, RED)
  })

  test('ignores the clip and mask of a mask itself', async () => {
    const [clipped] = await drawnAt(
      svg(
        '<clipPath id="c"><rect width="50" height="100"/></clipPath><mask id="m" clip-path="url(#c)"><rect width="100" height="100" fill="white"/></mask>'
      ),
      [[75, 50]]
    )
    expectPixelNear(clipped, RED)
  })

  test.each([
    ['mask', '<mask id="e"><rect width="40" height="40" fill="white"/></mask>', 'mask'],
    ['clip', '<clipPath id="e"><rect width="40" height="40"/></clipPath>', 'clip-path']
  ])('moves the %s of a <use> with its x and y', async (_, definition, property) => {
    const [before, inside] = await drawnAt(
      svg(
        `${definition}<rect id="r" width="60" height="60" fill="red"/>`,
        `<use href="#r" x="30" y="30" ${property}="url(#e)"/>`
      ),
      [
        [20, 20],
        [60, 60]
      ]
    )
    expect(before).toEqual(HIDDEN)
    expectPixelNear(inside, RED)
  })

  test('shows a masked frame the same after an SVG export and import', async () => {
    const graph = new SceneGraph()
    const page = expectDefined(graph.getPages()[0], 'page')
    const box = { width: SIZE, height: SIZE }
    const frame = graph.createNode('FRAME', page.id, { ...box, fills: [] })
    graph.createNode('RECTANGLE', frame.id, {
      width: 50,
      height: SIZE,
      isMask: true,
      maskType: 'ALPHA',
      fills: [colorToFill('#000000')]
    })
    graph.createNode('RECTANGLE', frame.id, { ...box, fills: [colorToFill('#ff0000')] })
    const exported = expectDefined(renderNodesToSVG(graph, page.id, [frame.id]), 'SVG')
    const [shown, masked] = await drawnAt(exported, [
      [25, 50],
      [75, 50]
    ])
    expectPixelNear(shown, RED)
    expect(masked).toEqual(HIDDEN)
  })
})

describe('SVG clips', () => {
  test('ignores a clip that clips itself', () => {
    const graph = new SceneGraph()
    const page = expectDefined(graph.getPages()[0], 'page')
    const markup = svg(
      '<clipPath id="c"><rect width="50" height="100" clip-path="url(#c)"/></clipPath>',
      '<rect width="100" height="100" clip-path="url(#c)"/>'
    )
    expect(createSVGNodes(graph, page.id, markup)).not.toBeNull()
  })

  test('draws no layer for text inside a clip', () => {
    expect(
      layerTree(
        svg(
          '<clipPath id="c"><rect width="50" height="100"/><text y="90">Clip</text></clipPath>',
          '<rect width="100" height="100" clip-path="url(#c)"/>'
        )
      )
    ).toEqual([
      'FRAME "Frame" 0,0 100x100',
      '  GROUP "Clip path group" 0,0 50x100',
      '    GROUP "c" 0,0 50x100 mask=VECTOR',
      '      VECTOR "Vector" 0,0 50x100',
      '    VECTOR "Vector" 0,0 100x100'
    ])
  })

  test('turns a clip in box fractions with the shape it clips', async () => {
    const [top, bottom] = await drawnAt(
      svg(
        '<clipPath id="c" clipPathUnits="objectBoundingBox"><rect width="0.5" height="1"/></clipPath>',
        '<rect x="20" y="30" width="60" height="40" fill="red" transform="rotate(90 50 50)" clip-path="url(#c)"/>'
      ),
      [
        [50, 35],
        [50, 65]
      ]
    )
    expectPixelNear(top, RED)
    expect(bottom).toEqual(HIDDEN)
  })
})

describe('SVG percentages', () => {
  test.each([
    ['a shape', '', '<rect width="100%" height="50%" fill="red"/>'],
    [
      'a clip',
      '<clipPath id="e"><rect width="100%" height="50%"/></clipPath>',
      '<rect width="200" height="200" fill="red" clip-path="url(#e)"/>'
    ],
    [
      'a mask',
      '<mask id="e"><rect width="100%" height="50%" fill="white"/></mask>',
      '<rect width="200" height="200" fill="red" mask="url(#e)"/>'
    ]
  ])('take the size of the viewport in %s', async (_, defs, body) => {
    const [inside, below] = await drawnAt(
      `<svg viewBox="0 0 200 200" width="100" height="100"><defs>${defs}</defs>${body}</svg>`,
      [
        [90, 40],
        [90, 60]
      ]
    )
    expectPixelNear(inside, RED)
    expect(below).toEqual(HIDDEN)
  })
})

describe('SVG references', () => {
  const LEVELS = 40
  const nested = (level: (index: number) => string) =>
    Array.from({ length: LEVELS }, (_, index) => level(index)).join('')
  const shape = '<rect width="9" height="9" fill="white"/>'

  test.each([
    ['mask', '<mask id="e"><use href="#many"/></mask>'],
    ['clip-path', '<clipPath id="e"><use href="#many"/></clipPath>']
  ])('hides what a %s that reaches the limit itself would cut', (property, definition) => {
    const markup = svg(
      `<g id="many">${shape.repeat(50_000)}</g>${definition}`,
      `<rect id="last" width="50" height="50" ${property}="url(#e)"/>`
    )
    const last = expectDefined(prepareSVGImport(markup), 'import').paths.at(-1)?.elements.at(-1)
    expect(last).toMatchObject({ name: 'last', visible: false })
  })

  test.each(['mask', 'clip-path'])('hides what a %s past the limit would cut', (property) => {
    const uses = nested(
      (index) => `<g id="n${index}">${index ? `<use href="#n${index - 1}"/>`.repeat(2) : shape}</g>`
    )
    const markup = svg(
      `${uses}<mask id="mask">${shape}</mask><clipPath id="clip-path">${shape}</clipPath>`,
      `<use href="#n${LEVELS - 1}"/><rect id="last" width="50" height="50" ${property}="url(#${property})"/>`
    )
    const last = expectDefined(prepareSVGImport(markup), 'import').paths.at(-1)?.elements.at(-1)
    expect(last).toMatchObject({ name: 'last', visible: false })
  })

  test.each([
    [
      'masks',
      nested((index) => {
        const inner = index ? ` mask="url(#n${index - 1})"` : ''
        return `<mask id="n${index}">${`<g${inner}>${shape}</g>`.repeat(2)}</mask>`
      }),
      `<rect id="last" width="9" height="9" mask="url(#n${LEVELS - 1})"/>`
    ],
    [
      'uses',
      nested(
        (index) =>
          `<g id="n${index}">${index ? `<use href="#n${index - 1}"/>`.repeat(2) : shape}</g>`
      ),
      `<use href="#n${LEVELS - 1}"/><rect id="last" width="9" height="9"/>`
    ]
  ])('stops copying %s that double at every level', (_, defs, body) => {
    const paths = expectDefined(prepareSVGImport(svg(defs, body)), 'import').paths
    expect(paths.at(-1)?.elements.at(-1)?.name).toBe('last')
    expect(paths.length).toBeLessThanOrEqual(50_001)
  })
})
