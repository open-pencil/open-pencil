import { expect, test } from 'bun:test'

import { archiveOfRecords } from '#core-tests/helpers/fig/archive'

import { createFigDocumentSession } from '@open-pencil/fig'
import { encodePathCommandsBlob } from '@open-pencil/fig/node-change'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

import { computeAllLayouts, getTextMeasurer, setTextMeasurer } from '#core/layout'

const options = { derivedBounds: true }
const text = 'დილა'
const size = { x: 180, y: 20 }
const outlines = Array.from(text, (_, index) =>
  encodePathCommandsBlob(
    [
      { type: 'M', x: 0, y: 0 },
      { type: 'L', x: 4 + index, y: 0 },
      { type: 'L', x: 0, y: -8 },
      { type: 'Z' }
    ],
    14
  )
)

async function openDocument(withOutlines = true) {
  const instances: NodeChange[] = [5, 6].map((id) => ({
    guid: guid(id),
    type: 'INSTANCE',
    size,
    parentIndex: { guid: guid(4), position: String(id) },
    symbolData: { symbolID: guid(2) },
    derivedSymbolData: [
      {
        guidPath: { guids: [guid(3)] },
        size,
        derivedTextData: withOutlines
          ? {
              layoutSize: size,
              glyphs: Array.from(text, (_, firstCharacter) => ({
                commandsBlob: firstCharacter,
                position: { x: firstCharacter * 10, y: 14 },
                fontSize: 14,
                firstCharacter,
                advance: 10
              }))
            }
          : undefined
      }
    ]
  }))
  await initCodec()
  const bytes = archiveOfRecords(
    [
      { guid: guid(0), type: 'DOCUMENT' },
      { guid: guid(1), type: 'CANVAS', parentIndex: { guid: guid(0), position: 'a' } },
      {
        guid: guid(2),
        type: 'SYMBOL',
        stackMode: 'HORIZONTAL',
        size: { x: 120, y: 20 },
        parentIndex: { guid: guid(1), position: 'a' }
      },
      {
        guid: guid(3),
        type: 'TEXT',
        textAutoResize: 'WIDTH_AND_HEIGHT',
        parentIndex: { guid: guid(2), position: 'a' },
        size: { x: 120, y: 20 },
        fontSize: 14,
        textData: { characters: text }
      },
      { guid: guid(4), type: 'CANVAS', parentIndex: { guid: guid(0), position: 'b' } },
      ...instances
    ],
    outlines
  )
  const session = createFigDocumentSession(bytes, options)
  session.loadPage('1:1')
  return { session, bytes, graph: session.graph }
}

test.each(['fresh', 'resumed', 'renamed'])(
  'keeps instance glyphs in a %s session',
  async (mode) => {
    const { session, graph, bytes } = await openDocument()
    if (mode === 'renamed') {
      const page = graph.getPages()[0]
      const name = page.name
      graph.updateNode(page.id, { name: 'Temporary' })
      graph.updateNode(page.id, { name })
    }
    const reader =
      mode === 'resumed'
        ? createFigDocumentSession(bytes, options, { graph, checkpoint: session.checkpoint() })
        : session
    reader.loadPage('1:4')
    for (const id of ['1:5', '1:6']) {
      const label = graph.getChildren(id)[0]
      expect(label.width).toBe(180)
      expect(label.textAutoResize).toBe('WIDTH_AND_HEIGHT')
      expect(label.derivedLayout).toEqual({ width: 180, height: 20 })
      expect(label.derivedTextGlyphs?.map((glyph) => glyph.x)).toEqual([0, 10, 20, 30])
      expect(label.derivedTextGlyphs?.map((glyph) => glyph.commandsBlob)).toEqual(outlines)
    }
  }
)

test('repeated layout keeps resumed auto-width text at its saved instance size', async () => {
  const { session, graph, bytes } = await openDocument()
  const reader = createFigDocumentSession(bytes, options, {
    graph,
    checkpoint: session.checkpoint()
  })
  reader.loadPage('1:4')
  const label = graph.getChildren('1:5')[0]
  const control = graph.getChildren('1:6')[0]
  graph.updateNode(control.id, { derivedLayout: null })
  const previous = getTextMeasurer()
  try {
    setTextMeasurer(() => ({ width: 120, height: 20 }))
    computeAllLayouts(graph, '1:4')
    computeAllLayouts(graph, '1:4')
    expect(control.width).toBe(120)
    expect(control.derivedTextGlyphs).toBeNull()
    expect(label.width).toBe(180)
    expect(label.derivedTextGlyphs?.map((glyph) => glyph.commandsBlob)).toEqual(outlines)
  } finally {
    setTextMeasurer(previous)
  }
})

test('keeps the saved text layout when the file has no glyphs', async () => {
  const { session, graph, bytes } = await openDocument(false)
  createFigDocumentSession(bytes, options, { graph, checkpoint: session.checkpoint() }).loadPage(
    '1:4'
  )
  const label = graph.getChildren('1:5')[0]
  expect(label.derivedLayout).toEqual({ width: 180, height: 20 })
  expect(label.derivedTextGlyphs).toEqual([])
})

test('keeps the component’s new path lettering when restoring the instance width', async () => {
  const { session, graph, bytes } = await openDocument()
  const glyphs = outlines.map((commandsBlob, index) => ({
    commandsBlob,
    x: index * 10,
    y: 10 + index,
    fontSize: 14
  }))
  const textPathData = {
    network: { vertices: [], segments: [], regions: [] },
    normalizedSize: { x: 120, y: 20 },
    tValue: 0,
    forward: true
  }
  graph.updateNode('1:3', {
    textPathData,
    textPathBox: { x: 0, y: 0, width: 120, height: 20 },
    derivedTextGlyphs: glyphs
  })
  createFigDocumentSession(bytes, options, { graph, checkpoint: session.checkpoint() }).loadPage(
    '1:4'
  )
  const label = graph.getChildren('1:5')[0]
  expect(label.width).toBe(size.x)
  expect(label.textPathData).toEqual(textPathData)
  expect(label.derivedTextGlyphs).toEqual(glyphs)
  expect(label.derivedLayout).toBeNull()
})

test.each([
  { text: 'New' },
  { fontSize: 22 },
  { width: 135 },
  { height: 25 },
  { maxLines: 1 },
  { fontStyle: 'Condensed' },
  { textTruncation: 'ENDING' as const },
  { minWidth: 200 },
  { maxWidth: 100 }
])('discards saved outlines after a component edit %j', async (edit) => {
  const { session, graph, bytes } = await openDocument()
  graph.updateNode('1:3', edit)
  const reader = createFigDocumentSession(bytes, options, {
    graph,
    checkpoint: session.checkpoint()
  })
  reader.loadPage('1:4')
  for (const id of ['1:5', '1:6']) {
    const label = graph.getChildren(id)[0]
    expect(label).toMatchObject(edit)
    expect(label.derivedTextGlyphs).toBeNull()
    expect(label.derivedLayout).toBeNull()
  }
})
