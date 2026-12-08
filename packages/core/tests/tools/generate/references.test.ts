import { describe, expect, test } from 'bun:test'

import { setupToolTest } from '#core-tests/helpers/tools'
import { toUint8Array } from 'js-base64'

import { imageSize } from '@open-pencil/scene-graph/images'

import { graphOf } from '#core/figma-api/graph'
import { exportReference } from '#core/tools/generate/references'

type TestFigma = ReturnType<typeof setupToolTest>['figma']

/** A 1×1 PNG. */
const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
)

/** The 1×1 PNG with a header that says `width` × `height`, as far as a size read looks. */
function pngSized(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(PNG)
  const header = new DataView(bytes.buffer)
  header.setUint32(16, width)
  header.setUint32(20, height)
  return bytes
}

/** A frame that hugs its one child, a `width` px square. */
function huggingRow(figma: TestFigma, width: number) {
  const row = figma.createFrame()
  row.layoutMode = 'HORIZONTAL'
  row.primaryAxisSizingMode = 'AUTO'
  row.counterAxisSizingMode = 'AUTO'
  const child = figma.createRectangle()
  child.resize(width, width)
  row.appendChild(child)
  return { row, child }
}

describe('reference export', () => {
  test('scales the layer by its render bounds and keeps its longest edge within 768 px', async () => {
    const { figma } = setupToolTest()
    const reference = figma.createRectangle()
    reference.resize(300, 1536)
    const exports: Array<[string[], number | undefined]> = []
    const drawn = pngSized(150, 768)
    figma.exportImage = async (ids, options) => {
      exports.push([ids, options.scale])
      return drawn
    }

    const data = await exportReference(figma, reference.id)

    expect(exports).toEqual([[[reference.id], 0.5]])
    expect(data).toBe(drawn)
  })

  test('measures the layer after the edits the page has not laid out yet', async () => {
    const { figma } = setupToolTest()
    const { row, child } = huggingRow(figma, 100)
    expect(row.width).toBe(100)
    // A script makes the child wider and fails before its tool lays the edit out.
    child.resize(4000, 100)
    expect(graphOf(figma).getNode(row.id)?.width).toBe(100)
    const scales: Array<number | undefined> = []
    figma.exportImage = async (_ids, { scale }) => {
      scales.push(scale)
      return PNG
    }

    await exportReference(figma, row.id)

    // The row as laid out is 4000 px wide; at the 100 px it still held, it would be drawn at 1.
    expect(scales).toEqual([0.192])
  })

  test('draws the layer again when it comes out larger than its scale was set for', async () => {
    const { figma } = setupToolTest()
    const reference = figma.createRectangle()
    reference.resize(1024, 512)
    const scales: Array<number | undefined> = []
    figma.exportImage = async (_ids, { scale }) => {
      scales.push(scale)
      // The first export loads the reference's fonts and lays the page out, and the layer comes
      // out twice as wide as it measured; the second draws the size its scale was corrected to.
      return pngSized(scale === 0.75 ? 1536 : 768, scale === 0.75 ? 768 : 384)
    }

    const data = await exportReference(figma, reference.id)

    expect(scales).toEqual([0.75, 0.375])
    expect(imageSize(data)).toEqual({ width: 768, height: 384 })
  })

  test('fails for a layer that is missing, draws nothing, or cannot be exported', async () => {
    const { figma } = setupToolTest()
    const rectangle = figma.createRectangle()
    const invisible = figma.createRectangle()
    invisible.fills = []

    const failure = (promise: Promise<unknown>) =>
      promise.then(
        () => 'exported',
        (error: unknown) => (error instanceof Error ? error.message : String(error))
      )

    // Without a host that exports, no layer can be drawn.
    expect(await failure(exportReference(figma, rectangle.id))).toBe(
      '"Rectangle" could not be exported as a reference'
    )
    figma.exportImage = async () => PNG
    expect(await failure(exportReference(figma, rectangle.id))).toBe('exported')
    expect(await failure(exportReference(figma, '0:404'))).toBe('Reference "0:404" not found')
    expect(await failure(exportReference(figma, invisible.id))).toBe(
      '"Rectangle" could not be exported as a reference'
    )
  })
})
