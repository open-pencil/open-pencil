import { describe, expect, test } from 'bun:test'

import { squareCommandsBlob } from '#core-tests/helpers/saved-glyphs'

import { sceneNodeToDesignDocument, type DesignElement } from '@open-pencil/dom-css/export'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'

import { maskImage, savedTextElement } from '#core/io/formats/html/vectors'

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
        { commandsBlob: squareCommandsBlob(), x: 2, y: 22, fontSize: 20, firstCharacter: 0 }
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

  test('stays text when it holds a link, or has no saved outlines', () => {
    const hyperlink = { type: 'URL' as const, value: 'https://example.com' }
    const link = { start: 0, length: 1, style: { hyperlink } }
    expect(savedText({ styleRuns: [link] }).tagName).not.toBe('svg')
    expect(savedText({ derivedTextGlyphs: null }).tagName).not.toBe('svg')
  })
})
