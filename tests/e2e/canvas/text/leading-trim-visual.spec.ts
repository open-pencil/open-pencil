import type { Page } from '@playwright/test'
import { deflateSync } from 'fflate'

import { writeFigArchive } from '@open-pencil/fig'
import {
  createNodeChangesMessage,
  encodeMessage,
  getSchemaBytes,
  initCodec,
  type NodeChange
} from '@open-pencil/kiwi/fig/codec'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'
import { waitForSettledScene } from '#tests/helpers/canvas/page-scene'

interface DrawnSample {
  x: number
  text: string
  fontSize: number
  lineHeight: number
  trim: 'CAP_HEIGHT' | 'NONE'
}

interface ImportedSample {
  x: number
  imported: string
}

type Sample = DrawnSample | ImportedSample

interface DrawnBox {
  height: number
  leadingTrim: string
}

/**
 * Lays each sample out in a tinted frame that hugs it on a white card, so the text's box shows
 * against its ink. An imported sample moves the text of that name from the opened `.fig` into its
 * frame.
 */
async function drawSamples(
  page: Page,
  card: { width: number; height: number },
  samples: Sample[],
  figBytes: number[] = []
): Promise<DrawnBox[]> {
  await page.goto('/?test&no-chrome&no-rulers')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  const boxes = await page.evaluate(
    async ({ card, samples, figBytes }) => {
      const store = window.openPencil?.getStore?.()
      if (!store) throw new Error('Editor unavailable')
      if (figBytes.length > 0) {
        await store.openFigFile(new File([new Uint8Array(figBytes)], 'Leading-trim.fig'))
        store.pan(-store.state.panX, -store.state.panY)
        store.setZoomAroundPoint(1, 0, 0)
      }
      const solid = (r: number, g: number, b: number) => ({
        type: 'SOLID' as const,
        color: { r, g, b, a: 1 },
        visible: true,
        opacity: 1
      })
      const frame = store.graph.createNode('FRAME', store.state.currentPageId, {
        name: 'Card',
        ...card,
        fills: [solid(1, 1, 1)]
      })
      const placeSample = (sample: Sample, boxId: string) => {
        if ('imported' in sample) {
          const text = store.graph
            .getChildren(store.state.currentPageId)
            .find((node) => node.name === sample.imported)
          if (!text) throw new Error(`Imported text ${sample.imported} unavailable`)
          store.graph.reparentNode(text.id, boxId)
          return text.id
        }
        return store.graph.createNode('TEXT', boxId, {
          name: sample.text,
          text: sample.text,
          width: 40,
          height: 30,
          fontFamily: 'Inter',
          fontSize: sample.fontSize,
          lineHeight: { value: sample.lineHeight, unit: 'PIXELS' },
          leadingTrim: sample.trim,
          textAutoResize: 'WIDTH_AND_HEIGHT',
          fills: [solid(0.1, 0.1, 0.1)]
        }).id
      }
      const placed = samples.map((sample) => {
        const box = store.graph.createNode('FRAME', frame.id, {
          name: 'imported' in sample ? sample.imported : sample.trim,
          x: sample.x,
          y: 20,
          width: 40,
          height: 40,
          layoutMode: 'VERTICAL',
          primaryAxisSizing: 'HUG',
          counterAxisSizing: 'HUG',
          fills: [solid(0.85, 0.92, 1)]
        })
        return { box: box.id, text: placeSample(sample, box.id) }
      })
      await store.loadFontsForNodes([frame.id])
      store.requestRender()
      return placed.map(({ box, text }) => {
        const textNode = store.graph.getNode(text)
        return {
          height: store.graph.getNode(box)?.height ?? 0,
          leadingTrim: textNode?.type === 'TEXT' ? textNode.leadingTrim : ''
        }
      })
    },
    { card, samples, figBytes }
  )
  await canvas.waitForRender()
  return boxes
}

const guid = (localID: number) => ({ sessionID: 1, localID })
const under = (parent: number, position: string) => ({ guid: guid(parent), position })

const INK = [{ type: 'SOLID', color: { r: 0.1, g: 0.1, b: 0.1, a: 1 }, opacity: 1, visible: true }]

const STYLED_TEXT = {
  type: 'TEXT',
  fontName: { family: 'Inter', style: 'Regular', postscript: '' },
  fontSize: 24,
  lineHeight: { value: 30, units: 'PIXELS' }
} satisfies Partial<NodeChange>

/** A page with two texts on text styles: one style trims to the cap height, one saves no trim. */
async function styledTextsArchive(): Promise<number[]> {
  const records = [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', parentIndex: under(0, '!') },
    { guid: guid(2), type: 'CANVAS', parentIndex: under(0, '"'), internalOnly: true },
    {
      ...STYLED_TEXT,
      guid: guid(3),
      parentIndex: under(2, '!'),
      styleType: 'TEXT',
      leadingTrim: 'CAP_HEIGHT'
    },
    { ...STYLED_TEXT, guid: guid(4), parentIndex: under(2, '"'), styleType: 'TEXT' },
    {
      ...STYLED_TEXT,
      guid: guid(5),
      name: 'Style trim',
      parentIndex: under(1, '!'),
      textData: { characters: 'H8' },
      textAutoResize: 'WIDTH_AND_HEIGHT',
      fillPaints: INK,
      styleIdForText: { guid: guid(3) }
    },
    {
      ...STYLED_TEXT,
      guid: guid(6),
      name: 'Untrimmed style',
      parentIndex: under(1, '"'),
      textData: { characters: 'H8' },
      textAutoResize: 'WIDTH_AND_HEIGHT',
      fillPaints: INK,
      leadingTrim: 'CAP_HEIGHT',
      styleIdForText: { guid: guid(4) }
    }
  ] as NodeChange[]
  await initCodec()
  const archive = writeFigArchive({
    schemaDeflated: deflateSync(getSchemaBytes()),
    kiwiData: encodeMessage(createNodeChangesMessage(0, 0, records)),
    thumbnailPNG: new Uint8Array(),
    metaJSON: '{}'
  })
  return [...archive]
}

test('a cap-height trimmed text ends its box at the last baseline, as Figma does', async ({
  page
}) => {
  // Figma makes the box the trimmed height to the nearest pixel, and the cap height overhangs it.
  await drawSamples(page, { width: 420, height: 120 }, [
    { x: 10, text: 'H8', fontSize: 24, lineHeight: 30, trim: 'CAP_HEIGHT' },
    { x: 70, text: 'H8\nH8', fontSize: 24, lineHeight: 30, trim: 'CAP_HEIGHT' },
    { x: 130, text: 'Hg', fontSize: 23, lineHeight: 30, trim: 'CAP_HEIGHT' },
    { x: 190, text: 'H8', fontSize: 30, lineHeight: 30, trim: 'CAP_HEIGHT' },
    { x: 260, text: 'H8', fontSize: 24, lineHeight: 30, trim: 'NONE' }
  ])
  const canvas = new CanvasHelper(page)
  expect(await canvas.screenshotCanvasRegion(420, 120)).toMatchSnapshot('leading-trim.png')
})

test('a trimmed text steps a fractional line height onto whole pixels of its box', async ({
  page
}) => {
  // Figma desktop 126 makes four lines of 23 px Inter at 30.6 px 109 px tall trimmed, with
  // baselines on whole pixels from the cap height, and 123 px untrimmed.
  const text = 'H8\nH8\nH8\nH8'
  const boxes = await drawSamples(page, { width: 160, height: 160 }, [
    { x: 10, text, fontSize: 23, lineHeight: 30.6, trim: 'CAP_HEIGHT' },
    { x: 80, text, fontSize: 23, lineHeight: 30.6, trim: 'NONE' }
  ])
  expect(boxes.map((box) => box.height)).toEqual([109, 123])
  const canvas = new CanvasHelper(page)
  expect(await canvas.screenshotCanvasRegion(160, 160)).toMatchSnapshot(
    'leading-trim-fractional.png'
  )
})

test('an imported text takes its leading trim from its text style, not its own value', async ({
  page
}) => {
  const boxes = await drawSamples(
    page,
    { width: 260, height: 120 },
    [
      { x: 10, text: 'H8', fontSize: 24, lineHeight: 30, trim: 'CAP_HEIGHT' },
      { x: 70, text: 'H8', fontSize: 24, lineHeight: 30, trim: 'NONE' },
      { x: 130, imported: 'Style trim' },
      { x: 190, imported: 'Untrimmed style' }
    ],
    await styledTextsArchive()
  )
  expect(boxes.map((box) => box.leadingTrim)).toEqual(['CAP_HEIGHT', 'NONE', 'CAP_HEIGHT', 'NONE'])
  expect(boxes[2].height).toBe(boxes[0].height)
  expect(boxes[3].height).toBe(boxes[1].height)
  await waitForSettledScene(page)
  const canvas = new CanvasHelper(page)
  expect(await canvas.screenshotCanvasRegion(260, 120)).toMatchSnapshot('leading-trim-style.png')
})
