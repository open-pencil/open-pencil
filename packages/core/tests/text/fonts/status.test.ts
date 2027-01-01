import { describe, expect, test } from 'bun:test'

import { savedGlyphs } from '#core-tests/helpers/saved-glyphs'

import {
  DocumentFontUses,
  FontManager,
  documentFontStatus,
  UnsupportedFontFormatError
} from '@open-pencil/core/text'
import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { firstPageId } from '@open-pencil/test-support/scene'

describe('documentFontStatus', () => {
  test('reports loaded faces and their source without false warnings', async () => {
    const graph = new SceneGraph()
    const manager = new FontManager()
    await manager.markLoaded('Inter', 'Regular', new ArrayBuffer(8), 'bundled')
    graph.createNode('TEXT', firstPageId(graph), {
      name: 'Title',
      text: 'Hello',
      fontFamily: 'Inter',
      fontWeight: 400
    })

    expect(documentFontStatus(graph, firstPageId(graph), manager)).toEqual({
      faithful: true,
      faces: [
        {
          family: 'Inter',
          style: 'Regular',
          name: 'Regular',
          status: 'available',
          source: 'bundled',
          substituteFamily: null,
          reason: null,
          nodeIds: [expect.any(String)],
          nodeNames: ['Title']
        }
      ],
      issues: []
    })
  })

  test('counts a root that is itself a text node', async () => {
    const graph = new SceneGraph()
    const manager = new FontManager()
    await manager.markLoaded('Inter', 'Regular', new ArrayBuffer(8), 'bundled')
    const node = graph.createNode('TEXT', firstPageId(graph), {
      text: 'Hello',
      fontFamily: 'Inter',
      fontWeight: 400
    })

    const status = documentFontStatus(graph, [node.id], manager)
    expect(status.faces.map((face) => [face.family, face.style, face.status])).toEqual([
      ['Inter', 'Regular', 'available']
    ])
  })

  test('reports the active default-family substitution for missing faces', async () => {
    const graph = new SceneGraph()
    const manager = new FontManager()
    await manager.markLoaded('Inter', 'Regular', new ArrayBuffer(8), 'bundled')
    const node = graph.createNode('TEXT', firstPageId(graph), {
      name: 'Unavailable label',
      text: 'Hello',
      fontFamily: 'Missing Sans',
      fontWeight: 400
    })

    const status = documentFontStatus(graph, firstPageId(graph), manager)

    expect(status.faithful).toBe(false)
    expect(status.issues).toEqual([
      {
        family: 'Missing Sans',
        style: 'Regular',
        name: 'Regular',
        status: 'substituted',
        source: null,
        substituteFamily: 'Inter',
        reason: null,
        nodeIds: [node.id],
        nodeNames: ['Unavailable label']
      }
    ])
  })

  test('reports synthesized styles and style-run faces separately', async () => {
    const graph = new SceneGraph()
    const manager = new FontManager()
    await manager.markLoaded('Example Sans', 'Regular', new ArrayBuffer(8), 'local')
    const node = graph.createNode('TEXT', firstPageId(graph), {
      name: 'Mixed text',
      text: 'Bold and serif',
      fontFamily: 'Example Sans',
      fontWeight: 700,
      styleRuns: [
        {
          start: 9,
          length: 5,
          style: { fontFamily: 'Missing Serif', fontWeight: 400 }
        }
      ]
    })

    const status = documentFontStatus(graph, firstPageId(graph), manager)

    expect(status.issues).toEqual([
      {
        family: 'Example Sans',
        style: 'Bold',
        name: 'Bold',
        status: 'substituted',
        source: null,
        substituteFamily: 'Example Sans',
        reason: null,
        nodeIds: [node.id],
        nodeNames: ['Mixed text']
      },
      {
        family: 'Missing Serif',
        style: 'Regular',
        name: 'Regular',
        status: 'unresolved',
        source: null,
        substituteFamily: null,
        reason: null,
        nodeIds: [node.id],
        nodeNames: ['Mixed text']
      }
    ])
  })

  test('reports why the host could not load an installed face until it loads', async () => {
    const graph = new SceneGraph()
    const manager = new FontManager()
    await manager.markLoaded('Inter', 'Regular', new ArrayBuffer(8), 'bundled')
    let host: 'unsupported' | 'failed' | 'drawable' = 'unsupported'
    manager.setHostFontLoader(async (family, style) => {
      if (host === 'unsupported') throw new UnsupportedFontFormatError(family, style)
      return host === 'drawable' ? new ArrayBuffer(8) : null
    })
    const node = graph.createNode('TEXT', firstPageId(graph), {
      name: 'Chinese label',
      text: '按钮',
      fontFamily: 'PingFang SC',
      fontWeight: 400
    })

    expect(await manager.loadLocalFont('PingFang SC', 'Regular')).toBeNull()
    expect(documentFontStatus(graph, firstPageId(graph), manager).issues).toEqual([
      {
        family: 'PingFang SC',
        style: 'Regular',
        name: 'Regular',
        status: 'substituted',
        source: null,
        substituteFamily: 'Inter',
        reason: 'unsupported-format',
        nodeIds: [node.id],
        nodeNames: ['Chinese label']
      }
    ])

    host = 'failed'
    expect(await manager.loadLocalFont('PingFang SC', 'Regular')).toBeNull()
    expect(manager.unavailableReason('PingFang SC', 'Regular')).toBe('unsupported-format')

    host = 'drawable'
    expect(await manager.loadLocalFont('PingFang SC', 'Regular')).not.toBeNull()
    expect(documentFontStatus(graph, firstPageId(graph), manager).faithful).toBe(true)
  })

  test('names faces as their text does, and keeps two faces of one weight apart', () => {
    const graph = new SceneGraph()
    // As pasted from Figma: Avenir's Roman and Book are both weight 400.
    graph.createNode('TEXT', firstPageId(graph), {
      name: 'Mixed',
      text: 'Roman then Book then Bold',
      fontFamily: 'Avenir',
      fontStyle: 'Roman',
      styleRuns: [
        { start: 10, length: 4, style: { fontStyle: 'Book' } },
        // A range from HTML sets a weight and no name, so it takes no name of the text's.
        { start: 20, length: 5, style: { fontWeight: 700 } }
      ]
    })

    const issues = documentFontStatus(graph, firstPageId(graph), new FontManager()).issues
    // Faces their weight cannot pick load by their own names.
    expect(issues.map(({ name, style }) => [name, style])).toEqual([
      ['Bold', 'Bold'],
      ['Book', 'Book'],
      ['Roman', 'Roman']
    ])
  })

  test('a named face is available once it is loaded by its name', async () => {
    const graph = new SceneGraph()
    graph.createNode('TEXT', firstPageId(graph), {
      name: 'Book',
      text: 'Book',
      fontFamily: 'Avenir',
      fontStyle: 'Book'
    })
    const manager = new FontManager()
    await manager.markLoaded('Avenir', 'Book', new ArrayBuffer(8), 'local')

    expect(documentFontStatus(graph, firstPageId(graph), manager)).toMatchObject({
      faithful: true,
      faces: [{ family: 'Avenir', name: 'Book', style: 'Book', status: 'available' }]
    })
  })
})

describe('DocumentFontUses', () => {
  test('follows a layer edited, added, moved off the page, and deleted', async () => {
    const graph = new SceneGraph()
    const manager = new FontManager()
    await manager.markLoaded('Inter', 'Regular', new ArrayBuffer(8), 'bundled')
    await manager.markLoaded('Example Sans', 'Regular', new ArrayBuffer(8), 'local')
    const page = firstPageId(graph)
    const title = graph.createNode('TEXT', page, {
      name: 'Title',
      text: 'Hello',
      fontFamily: 'Inter',
      fontWeight: 400
    })
    const uses = new DocumentFontUses(graph, page)
    const families = () => uses.status(manager).faces.map((face) => face.family)
    expect(families()).toEqual(['Inter'])

    graph.updateNode(title.id, { fontFamily: 'Example Sans' })
    uses.update(title.id)
    expect(families()).toEqual(['Example Sans'])

    const frame = graph.createNode('FRAME', page, { name: 'Frame' })
    const caption = graph.createNode('TEXT', frame.id, {
      name: 'Caption',
      text: 'Hi',
      fontFamily: 'Inter',
      fontWeight: 400
    })
    uses.update(caption.id)
    expect(families()).toEqual(['Example Sans', 'Inter'])

    const otherPage = graph.addPage('Other')
    graph.reparentNode(caption.id, otherPage.id)
    uses.update(caption.id)
    expect(families()).toEqual(['Example Sans'])

    graph.deleteNode(title.id)
    uses.remove(title.id)
    expect(families()).toEqual([])

    // A frame moved off the page takes the text it holds with it, reported as the frame.
    graph.reparentNode(frame.id, otherPage.id)
    graph.createNode('TEXT', frame.id, { text: 'Hi', fontFamily: 'Inter', fontWeight: 400 })
    uses.update(frame.id)
    expect(families()).toEqual([])
    graph.reparentNode(frame.id, page)
    uses.update(frame.id)
    expect(families()).toEqual(['Inter'])
  })

  test('skips the text under an ancestor that was deleted', async () => {
    const graph = new SceneGraph()
    const manager = new FontManager()
    await manager.markLoaded('Inter', 'Regular', new ArrayBuffer(8), 'bundled')
    const page = firstPageId(graph)
    const frame = graph.createNode('FRAME', page, { name: 'Frame' })
    graph.createNode('TEXT', frame.id, { text: 'Hi', fontFamily: 'Inter', fontWeight: 400 })
    const uses = new DocumentFontUses(graph, page)
    expect(uses.status(manager).faces).toHaveLength(1)

    graph.deleteNode(frame.id)
    uses.remove(frame.id)
    expect(uses.status(manager).faces).toEqual([])
  })
})

async function withDefaultFont(): Promise<FontManager> {
  const manager = new FontManager()
  await manager.markLoaded('Inter', 'Regular', new ArrayBuffer(8), 'bundled')
  return manager
}

describe('text drawn from its saved glyphs', () => {
  test('reports a missing face whose texts all draw saved glyphs apart from a substitution', async () => {
    const graph = new SceneGraph()
    const manager = await withDefaultFont()
    const node = graph.createNode('TEXT', firstPageId(graph), {
      name: 'Saved label',
      text: 'Hello',
      fontFamily: 'Acme Condensed',
      fontWeight: 400,
      derivedTextGlyphs: savedGlyphs('Hello')
    })

    expect(documentFontStatus(graph, firstPageId(graph), manager)).toEqual({
      faithful: false,
      faces: [expect.objectContaining({ family: 'Acme Condensed', status: 'saved-glyphs' })],
      issues: [
        {
          family: 'Acme Condensed',
          style: 'Regular',
          name: 'Regular',
          status: 'saved-glyphs',
          source: null,
          substituteFamily: 'Inter',
          reason: null,
          nodeIds: [node.id],
          nodeNames: ['Saved label']
        }
      ]
    })
  })

  test('keeps a face substituted while any of its texts lays out in the substitute', async () => {
    const graph = new SceneGraph()
    const manager = await withDefaultFont()
    graph.createNode('TEXT', firstPageId(graph), {
      text: 'Saved',
      fontFamily: 'Acme Condensed',
      fontWeight: 400,
      derivedTextGlyphs: savedGlyphs('Saved')
    })
    graph.createNode('TEXT', firstPageId(graph), {
      text: 'Typed',
      fontFamily: 'Acme Condensed',
      fontWeight: 400
    })

    const [issue] = documentFontStatus(graph, firstPageId(graph), manager).issues
    expect(issue).toMatchObject({ status: 'substituted', substituteFamily: 'Inter' })
    expect(issue.nodeIds).toHaveLength(2)
  })

  test('keeps a face substituted when its family draws the text live', async () => {
    const graph = new SceneGraph()
    const manager = await withDefaultFont()
    await manager.markLoaded('Acme Condensed', 'Regular', new ArrayBuffer(8), 'local')
    graph.createNode('TEXT', firstPageId(graph), {
      text: 'Bold',
      fontFamily: 'Acme Condensed',
      fontWeight: 700,
      derivedTextGlyphs: savedGlyphs('Bold')
    })

    expect(documentFontStatus(graph, firstPageId(graph), manager).issues).toEqual([
      expect.objectContaining({
        style: 'Bold',
        status: 'substituted',
        substituteFamily: 'Acme Condensed'
      })
    ])
  })

  const solidFill: Fill = {
    type: 'SOLID',
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true
  }
  const imageFill: Fill = {
    type: 'IMAGE',
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true
  }

  async function missingBoldStatus(fills: Fill[], onPath: boolean) {
    const graph = new SceneGraph()
    const manager = await withDefaultFont()
    await manager.markLoaded('Acme Condensed', 'Regular', new ArrayBuffer(8), 'local')
    graph.createNode('TEXT', firstPageId(graph), {
      text: 'Bold',
      fontFamily: 'Acme Condensed',
      fontWeight: 700,
      fills,
      derivedTextGlyphs: savedGlyphs('Bold'),
      textPathData: onPath
        ? {
            network: { vertices: [], segments: [], regions: [] },
            normalizedSize: { x: 1, y: 1 },
            tValue: 0,
            forward: true
          }
        : null
    })
    return documentFontStatus(graph, firstPageId(graph), manager).issues.map((issue) => [
      issue.style,
      issue.status
    ])
  }

  test('reports a missing style of a loaded family as saved glyphs on path text', async () => {
    expect(await missingBoldStatus([solidFill], true)).toEqual([['Bold', 'saved-glyphs']])
  })

  test('reports image-filled path text as saved glyphs, which it draws for every fill', async () => {
    expect(await missingBoldStatus([imageFill], true)).toEqual([['Bold', 'saved-glyphs']])
  })

  test('keeps image-filled text off a path substituted, as its image lays out live', async () => {
    expect(await missingBoldStatus([imageFill], false)).toEqual([['Bold', 'substituted']])
  })

  test('reports every face of a text drawn from saved glyphs, the loaded family too', async () => {
    const graph = new SceneGraph()
    const manager = await withDefaultFont()
    await manager.markLoaded('Example Sans', 'Regular', new ArrayBuffer(8), 'local')
    graph.createNode('TEXT', firstPageId(graph), {
      text: 'Bold and condensed',
      fontFamily: 'Example Sans',
      fontWeight: 700,
      styleRuns: [{ start: 9, length: 9, style: { fontFamily: 'Acme Condensed' } }],
      derivedTextGlyphs: savedGlyphs('Bold and condensed')
    })

    const issues = documentFontStatus(graph, firstPageId(graph), manager).issues
    expect(issues.map((issue) => [issue.family, issue.style, issue.status])).toEqual([
      ['Acme Condensed', 'Bold', 'saved-glyphs'],
      ['Example Sans', 'Bold', 'saved-glyphs']
    ])
  })

  test('reports no substitute for saved text when even the default font is missing', () => {
    const graph = new SceneGraph()
    graph.createNode('TEXT', firstPageId(graph), {
      text: 'Hello',
      fontFamily: 'Acme Condensed',
      fontWeight: 400,
      derivedTextGlyphs: savedGlyphs('Hello')
    })

    expect(documentFontStatus(graph, firstPageId(graph), new FontManager()).issues).toEqual([
      expect.objectContaining({ status: 'saved-glyphs', substituteFamily: null })
    ])
  })

  test('turns substituted once an edit drops the saved glyphs, and back on undo', async () => {
    const graph = new SceneGraph()
    const manager = await withDefaultFont()
    const glyphs = savedGlyphs('Hello')
    const node = graph.createNode('TEXT', firstPageId(graph), {
      text: 'Hello',
      fontFamily: 'Acme Condensed',
      fontWeight: 400,
      derivedTextGlyphs: glyphs
    })
    const uses = new DocumentFontUses(graph, firstPageId(graph))
    const statuses = () => uses.status(manager).issues.map((issue) => issue.status)
    expect(statuses()).toEqual(['saved-glyphs'])

    graph.updateNode(node.id, { text: 'Hello!' })
    uses.update(node.id)
    expect(graph.getNode(node.id)?.derivedTextGlyphs).toBeNull()
    expect(statuses()).toEqual(['substituted'])

    graph.updateNode(node.id, { text: 'Hello', derivedTextGlyphs: glyphs })
    uses.update(node.id)
    expect(statuses()).toEqual(['saved-glyphs'])
  })

  test('counts the text open for editing as laid out in the substitute', async () => {
    const graph = new SceneGraph()
    const manager = await withDefaultFont()
    const node = graph.createNode('TEXT', firstPageId(graph), {
      text: 'Hello',
      fontFamily: 'Acme Condensed',
      fontWeight: 400,
      derivedTextGlyphs: savedGlyphs('Hello')
    })
    const uses = new DocumentFontUses(graph, firstPageId(graph))
    const statuses = (editingTextId: string | null) =>
      uses.status(manager, 'en', editingTextId).issues.map((issue) => issue.status)

    expect(statuses(node.id)).toEqual(['substituted'])
    expect(statuses('another-text')).toEqual(['saved-glyphs'])
    expect(statuses(null)).toEqual(['saved-glyphs'])
  })
})
