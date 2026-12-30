import { beforeAll, expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { fontManager } from '@open-pencil/core/text'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(async () => {
  await initCodec()
  const inter = expectDefined(
    await fontManager.fetchBundledFont('/InterVariable.ttf'),
    'bundled Inter font'
  )
  await fontManager.markLoaded('Inter', 'Regular', inter)
})

test('a link follows later font changes while an adjacent bold range keeps its weight', async () => {
  let graph = new SceneGraph()
  const hyperlink = { type: 'URL' as const, value: 'https://example.org/' }
  const label = graph.createNode('TEXT', graph.getPages()[0].id, {
    text: 'Read more',
    fontFamily: 'Inter',
    fontStyle: 'Regular',
    styleRuns: [
      { start: 0, length: 4, style: { hyperlink } },
      { start: 5, length: 4, style: { fontWeight: 700 } }
    ]
  })
  for (const fontFamily of ['Inter', 'Roboto']) {
    graph.updateNode(label.id, { fontFamily })
    graph = await parseFigFile((await exportFigFile(graph)).slice().buffer)
    const text = expectDefined(graph.getNode(label.id))
    expect(text.fontFamily).toBe(fontFamily)
    expect(text.styleRuns[0]).toEqual({ start: 0, length: 4, style: { hyperlink } })
    const bold = text.styleRuns[1].style
    expect(bold.fontFamily ?? text.fontFamily).toBe(fontFamily)
    expect(bold).toEqual({ fontWeight: 700 })
  }
})

test('keeps auto line height on text that mixes font sizes', async () => {
  const graph = new SceneGraph()
  graph.createNode('TEXT', graph.getPages()[0].id, {
    text: 'Small large\nSecond line',
    fontFamily: 'Inter',
    fontSize: 24,
    lineHeight: null,
    width: 300,
    height: 73,
    textAutoResize: 'WIDTH_AND_HEIGHT',
    styleRuns: [
      { start: 6, length: 5, style: { fontSize: 36 } },
      { start: 12, length: 6, style: { textDecoration: 'UNDERLINE' } }
    ]
  })

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const text = expectDefined(
    [...reopened.getAllNodes()].find((node) => node.type === 'TEXT'),
    'reopened text'
  )
  // Its lines differ in height; fixing both at the first one's cut off the second.
  expect(text.lineHeight).toBeNull()
})

test('keeps its own line height on text whose first line is a range with another', async () => {
  const graph = new SceneGraph()
  for (const lineHeight of [pixelLength(20), null]) {
    graph.createNode('TEXT', graph.getPages()[0].id, {
      text: 'First\nSecond',
      fontFamily: 'Inter',
      fontSize: 24,
      lineHeight: pixelLength(40),
      width: 300,
      height: 60,
      textAutoResize: 'WIDTH_AND_HEIGHT',
      styleRuns: [{ start: 0, length: 6, style: { lineHeight } }]
    })
  }

  const reopened = await parseFigFile((await exportFigFile(graph)).slice().buffer)
  const texts = [...reopened.getAllNodes()].filter((node) => node.type === 'TEXT')
  // Each first line was laid out at its range's line height; the second one has the text's.
  expect(texts.map((text) => [text.lineHeight, text.styleRuns[0]?.style.lineHeight])).toEqual([
    [pixelLength(40), pixelLength(20)],
    [pixelLength(40), null]
  ])
})
