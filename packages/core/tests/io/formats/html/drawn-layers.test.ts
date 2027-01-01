import { describe, expect, test } from 'bun:test'

import { squareCommandsBlob } from '#core-tests/helpers/saved-glyphs'

import {
  sceneGraphToDesignDocument,
  sceneNodeToDesignDocument,
  sceneNodesToDesignDocument,
  type DesignElement
} from '@open-pencil/dom-css/export'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'

import { maskImage, savedTextElement, vectorElement } from '#core/io/formats/html/vectors'

function frameWith(frame: Partial<SceneNode>, children: Partial<SceneNode>[]) {
  const graph = new SceneGraph()
  const parent = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 100,
    height: 100,
    ...frame
  })
  for (const child of children)
    graph.createNode('RECTANGLE', parent.id, { width: 40, height: 40, ...child })
  const [element] = sceneNodeToDesignDocument(graph, parent.id, { maskImage }).children
  if (element?.type !== 'element') throw new Error('Expected an element')
  return element.children.map((child) => {
    if (child.type !== 'element') throw new Error('Expected an element')
    return child
  })
}

const maskSVG = (element: DesignElement) =>
  decodeURIComponent(element.inlineStyle?.['mask-image'] ?? '')

describe('masks', () => {
  const mask: Partial<SceneNode> = {
    name: 'Mask',
    isMask: true,
    maskType: 'ALPHA',
    x: 10,
    y: 20,
    fills: [colorToFill('#000000')]
  }

  test('a mask is not drawn, and each layer above it takes it where it lies over that layer', () => {
    const layers = frameWith({}, [
      { name: 'Under' },
      mask,
      { name: 'Same place', x: 10, y: 20 },
      { name: 'Corner' }
    ])
    expect(layers).toHaveLength(3)
    const [under, same, corner] = layers
    expect(under.inlineStyle).not.toHaveProperty('mask-image')
    expect(maskSVG(same)).toContain('<svg')
    expect(same.inlineStyle).toMatchObject({
      'mask-position': '0px 0px',
      'mask-size': '40px 40px',
      'mask-repeat': 'no-repeat'
    })
    expect(corner.inlineStyle?.['mask-position']).toBe('10px 20px')
  })

  test('a mask in an auto layout keeps its room', () => {
    const [hidden, shown] = frameWith({ layoutMode: 'HORIZONTAL' }, [mask, {}])
    expect(hidden.inlineStyle?.visibility).toBe('hidden')
    expect(shown.inlineStyle).toHaveProperty('mask-image')
  })

  test('a mask masks what is painted over it, first on top as well', () => {
    const reversed = { layoutMode: 'HORIZONTAL', itemReverseZIndex: true } as const
    const [, after] = frameWith(reversed, [mask, {}])
    expect(after.inlineStyle).not.toHaveProperty('mask-image')
    const [before] = frameWith(reversed, [{}, mask])
    expect(before.inlineStyle).toHaveProperty('mask-image')
  })

  test('layers side by side on a page keep the masks among them; a mask alone is drawn', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const top = graph.createNode('RECTANGLE', page.id, mask)
    const masked = graph.createNode('RECTANGLE', page.id, { width: 40, height: 40 })
    const documents = [
      sceneGraphToDesignDocument(graph, { rootId: page.id, maskImage }),
      sceneNodesToDesignDocument(graph, [top.id, masked.id], { maskImage })
    ]
    for (const { children } of documents) {
      expect(children).toHaveLength(1)
      expect(children[0]).toMatchObject({ sourceSceneNodeId: masked.id })
      expect(children[0]?.type === 'element' && children[0].inlineStyle).toHaveProperty(
        'mask-image'
      )
    }
    expect(sceneNodeToDesignDocument(graph, top.id, { maskImage }).children).toHaveLength(1)
  })

  test('a mask that draws nothing hides what it masks', () => {
    const [masked] = frameWith({}, [{ ...mask, fills: [] }, {}])
    expect(maskSVG(masked)).toContain('<svg')
    expect(maskSVG(masked)).not.toContain('<rect')
  })
})

describe('text whose font is missing', () => {
  /** A text of one square saved glyph, projected with its saved glyphs. */
  function savedText(text: Partial<SceneNode>) {
    const graph = new SceneGraph()
    const node = graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'A',
      width: 24,
      height: 24,
      fontFamily: 'No Such Family',
      fills: [colorToFill('#FF0000')],
      derivedTextGlyphs: [
        {
          commandsBlob: squareCommandsBlob(),
          x: 2,
          y: 22,
          fontSize: 20,
          firstCharacter: 0,
          advance: 20
        }
      ],
      ...text
    })
    const [element] = sceneNodeToDesignDocument(graph, node.id, {
      textElement: savedTextElement
    }).children
    if (element?.type !== 'element') throw new Error('Expected an element')
    return element
  }

  test('draws the outlines its document saved, and still reads as its text', () => {
    const element = savedText({})
    expect(element.tagName).toBe('svg')
    expect(element.attrs).toMatchObject({ role: 'img', 'aria-label': 'A' })
    expect(JSON.stringify(element.children)).toContain('#FF0000')
  })

  test('draws a dotted and a wavy underline as the canvas does, not as a bar', () => {
    const underline = (textDecorationStyle: SceneNode['textDecorationStyle']) =>
      JSON.stringify(savedText({ textDecoration: 'UNDERLINE', textDecorationStyle }).children)
    expect(underline('SOLID')).toContain('"rect"')
    expect(underline('DOTTED')).toContain('"circle"')
    expect(underline('WAVY')).toContain('"polyline"')
  })

  const glyph = { commandsBlob: squareCommandsBlob(), x: 2, y: 21.6, fontSize: 20, advance: 20 }

  test('paints overlapping glyphs one over another, as the canvas does', () => {
    const element = savedText({
      text: 'AB',
      derivedTextGlyphs: [
        { ...glyph, firstCharacter: 0 },
        { ...glyph, x: 12, firstCharacter: 1 }
      ],
      fills: [{ ...colorToFill('#FF0000'), opacity: 0.5 }]
    })
    expect(JSON.stringify(element.children).match(/"path"/g)).toHaveLength(2)
  })

  test('paints glyphs in the order of the text when a style run colours one', () => {
    const element = savedText({
      text: 'ABC',
      derivedTextGlyphs: [0, 1, 2].map((index) => ({
        ...glyph,
        x: index * 10,
        firstCharacter: index
      })),
      styleRuns: [{ start: 1, length: 1, style: { fills: [colorToFill('#0000FF')] } }]
    })
    const colors = JSON.stringify(element.children).match(/#[0-9A-F]{6}/g)
    expect(colors).toEqual(['#FF0000', '#0000FF', '#FF0000'])
  })

  test('turns and stretches an emoji as the glyphs around it', () => {
    const emoji = { ...glyph, emojiCodePoints: [0x1f600], firstCharacter: 0 }
    const drawn = (placement: object) =>
      JSON.stringify(savedText({ derivedTextGlyphs: [{ ...emoji, ...placement }] }).children)
    expect(drawn({})).toContain('matrix(1 0 0 1 2 22)')
    expect(drawn({ scaleX: 2 })).toContain('matrix(2 0 0 1 2 22)')
    expect(drawn({ rotation: Math.PI / 2 })).toContain('matrix(0 -1 1 0 2 21.6)')
  })

  test('stays text when it holds a link, or has no saved outlines', () => {
    const hyperlink = { type: 'URL' as const, value: 'https://example.com' }
    const link = { start: 0, length: 1, style: { hyperlink } }
    expect(savedText({ styleRuns: [link] }).tagName).not.toBe('svg')
    expect(savedText({ derivedTextGlyphs: null }).tagName).not.toBe('svg')
  })
})

test('a mirrored vector is mirrored once, by its element rather than in its drawing', () => {
  const graph = new SceneGraph()
  const layer = graph.createNode('POLYGON', graph.getPages()[0].id, {
    width: 40,
    height: 20,
    flipX: true,
    pointCount: 3,
    fills: [colorToFill('#000000')]
  })
  const [element] = sceneNodeToDesignDocument(graph, layer.id, { vectorElement }).children
  if (element?.type !== 'element') throw new Error('Expected an element')
  expect(element.tagName).toBe('svg')
  expect(element.inlineStyle?.transform).toBe('scaleX(-1)')
  expect(JSON.stringify(element.children)).not.toContain('scale(')
})

test('the mask of a mirrored layer is mirrored back, so it stays where it lies', () => {
  const [masked] = frameWith({}, [
    { isMask: true, maskType: 'ALPHA', width: 20, fills: [colorToFill('#000000')] },
    { flipX: true }
  ])
  // The mask covers the frame's left half of the layer, which is the right half of its own box.
  expect(masked.inlineStyle).toMatchObject({
    transform: 'scaleX(-1)',
    'mask-position': '20px 0px',
    'mask-size': '20px 40px'
  })
})
