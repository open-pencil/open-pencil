import { afterEach, describe, expect, test } from 'bun:test'

import { getTool, setupToolTest } from '#core-tests/helpers/tools'
import { fromUint8Array, toUint8Array } from 'js-base64'

import type { FigmaAPI } from '@open-pencil/core/figma-api'
import {
  GenerationRefusedError,
  setImageGenerationProvider,
  type ImageGenerationRequest
} from '@open-pencil/core/tools'
import { expectDefined } from '@open-pencil/test-support/assert'

/** A 1 × 1 PNG. */
const PNG = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
)
const PREVIEW = new Uint8Array([1, 2, 3])
/** A 16 × 16 GIF: a readable picture the backend never answers with. */
const GIF = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x10, 0x00, 0x10, 0x00, 0x3b])
/** The proxy fills a paint out with Figma's defaults, so the fill is matched in part. */
const IMAGE_FILL = { type: 'IMAGE', imageHash: expect.any(String), scaleMode: 'FILL' }
const WIDE = '\nAspect ratio: 16:9, landscape (horizontal) canvas.'

interface Result {
  id?: unknown
  name?: unknown
  width?: unknown
  height?: unknown
  mimeType?: unknown
  base64?: unknown
  byteLength?: unknown
  placement?: unknown
  error?: unknown
}

function result(value: unknown): Result {
  return typeof value === 'object' && value !== null ? value : {}
}

afterEach(() => setImageGenerationProvider(null))

/** A graph, its API, and a provider that records requests and answers `generate`. */
function setup(generate: () => Promise<Uint8Array> = async () => PNG) {
  const { graph, figma } = setupToolTest()
  const requests: ImageGenerationRequest[] = []
  setImageGenerationProvider({
    async generate(request) {
      requests.push(request)
      return generate()
    }
  })
  return { graph, figma, requests }
}

function rectangle(figma: FigmaAPI, width = 400, height = 200) {
  const node = figma.createRectangle()
  node.resize(width, height)
  return node
}

function generate(figma: FigmaAPI, args: Record<string, unknown>) {
  return getTool('generate_image_with_chatgpt').execute(figma, args)
}

/** The layer the call created, which `createRectangle` appends last. */
function created(figma: FigmaAPI) {
  return expectDefined(figma.currentPage.children.at(-1), 'the created layer')
}

describe('generate_image_with_chatgpt tool', () => {
  test('fills the target with the picture and returns it for the model', async () => {
    const { figma, requests } = setup()
    const target = rectangle(figma)

    const placed = result(await generate(figma, { prompt: 'A lighthouse at dusk', id: target.id }))

    expect(placed).toEqual({
      id: target.id,
      name: target.name,
      width: 1,
      height: 1,
      mimeType: 'image/png',
      base64: fromUint8Array(PNG),
      byteLength: PNG.length,
      placement: 'fill'
    })
    expect(target.fills).toMatchObject([IMAGE_FILL])
    expect(requests).toEqual([
      { prompt: 'A lighthouse at dusk' + WIDE, background: 'auto', references: [] }
    ])
  })

  test('creates a rectangle at the asked ratio and position when no target is named', async () => {
    const { figma, requests } = setup()

    const placed = result(
      await generate(figma, {
        prompt: 'A paper plane',
        aspect_ratio: '16:9',
        width: 640,
        x: 10,
        y: 20,
        name: 'Hero'
      })
    )

    const node = created(figma)
    expect(node.type).toBe('RECTANGLE')
    expect([node.width, node.height, node.x, node.y, node.name]).toEqual([640, 360, 10, 20, 'Hero'])
    expect(node.fills).toMatchObject([IMAGE_FILL])
    expect(placed.placement).toBe('new')
    expect(placed.id).toBe(node.id)
    expect(requests[0]?.prompt).toBe('A paper plane' + WIDE)
  })

  test('creates the rectangle at the picture size when no size is given', async () => {
    const { figma, requests } = setup()

    const placed = result(await generate(figma, { prompt: 'A paper plane' }))

    const node = created(figma)
    expect([node.width, node.height]).toEqual([1, 1])
    expect(placed.placement).toBe('new')
    expect(requests[0]?.prompt).toBe('A paper plane\nAspect ratio: 1:1, square canvas.')
  })

  test('sends each reference as a PNG export, and the model a preview of the placed layer', async () => {
    const { figma, requests } = setup()
    const a = rectangle(figma, 3000, 1000)
    const b = rectangle(figma, 100, 100)
    const target = rectangle(figma, 2000, 1000)
    const exports: Array<{ ids: string[]; options: { scale?: number; format?: string } }> = []
    const answers = [PNG, PNG, PREVIEW]
    figma.exportImage = async (ids, options) => {
      exports.push({ ids, options })
      return answers.shift() ?? new Uint8Array()
    }

    const placed = result(
      await generate(figma, {
        prompt: 'A watercolour lighthouse',
        id: target.id,
        reference_ids: [a.id, b.id]
      })
    )

    expect(exports).toEqual([
      { ids: [a.id], options: { format: 'PNG', scale: 0.256 } },
      { ids: [b.id], options: { format: 'PNG', scale: 1 } },
      { ids: [target.id], options: { format: 'PNG', scale: 0.64 } }
    ])
    expect(requests[0]?.references).toEqual([
      { data: PNG, mediaType: 'image/png' },
      { data: PNG, mediaType: 'image/png' }
    ])
    expect(placed.base64).toBe(fromUint8Array(PREVIEW))
    expect(placed.byteLength).toBe(PNG.length)
  })

  test("refuses a library's own layer before generating", async () => {
    const { graph, figma, requests } = setup()
    const target = rectangle(figma)
    graph.updateNode(target.id, {
      librarySource: {
        identity: { libraryId: 'design-system', assetKey: 'hero', revisionId: 'r1' },
        sourceNodeId: 'source',
        readOnly: true
      }
    })

    const refused = result(await generate(figma, { prompt: 'A lighthouse', id: target.id }))

    expect(refused.error).toEqual(expect.stringContaining('belongs to library design-system'))
    expect(requests).toEqual([])
  })

  test('refuses an unsuitable target, a missing reference, an empty export, and a sixth reference before generating', async () => {
    const { figma, requests } = setup()
    const text = figma.createText()
    const target = rectangle(figma)

    const problem = result(await generate(figma, { prompt: 'A lighthouse', id: text.id }))
    expect(problem.error).toEqual(expect.stringContaining('is not a suitable image target'))

    const missing = result(
      await generate(figma, { prompt: 'A lighthouse', id: target.id, reference_ids: ['0:404'] })
    )
    expect(missing.error).toBe('Reference "0:404" not found')

    figma.exportImage = async () => new Uint8Array()
    const hidden = rectangle(figma)
    hidden.name = 'Hidden'
    const empty = result(
      await generate(figma, { prompt: 'A lighthouse', id: target.id, reference_ids: [hidden.id] })
    )
    expect(empty.error).toBe('"Hidden" could not be exported as a reference')

    expect(() =>
      generate(figma, {
        prompt: 'A lighthouse',
        id: target.id,
        reference_ids: ['a', 'b', 'c', 'd', 'e', 'f']
      })
    ).toThrow()

    const parent = result(await generate(figma, { prompt: 'A lighthouse', parent_id: '0:404' }))
    expect(parent.error).toBe('Parent 0:404 not found')

    const textParent = result(await generate(figma, { prompt: 'A lighthouse', parent_id: text.id }))
    expect(textParent.error).toBe(
      `Parent ${text.id} (TEXT) cannot hold layers; use a frame, group, or page`
    )

    expect(requests).toEqual([])
    expect(figma.currentPage.children.map((node) => node.id)).toEqual([
      text.id,
      target.id,
      hidden.id
    ])
  })

  test('refuses references past the byte limit before generating', async () => {
    const { figma, requests } = setup()
    const target = rectangle(figma)
    const references = [rectangle(figma), rectangle(figma), rectangle(figma)].map((node) => node.id)
    figma.exportImage = async () => new Uint8Array(3 * 1024 * 1024)

    const placed = result(
      await generate(figma, { prompt: 'A lighthouse', id: target.id, reference_ids: references })
    )

    expect(placed.error).toEqual(expect.stringContaining('at most 8 MB'))
    expect(requests).toEqual([])
  })

  test('tells the model how to set it up when there is no provider', async () => {
    const { figma } = setup()
    setImageGenerationProvider(null)

    expect(await generate(figma, { prompt: 'A lighthouse' })).toEqual({
      error:
        'Image generation is not set up. Ask the user to sign in to ChatGPT with a paid plan ' +
        'and to use a ChatGPT model as the Design model.'
    })
  })

  test("passes a provider's refusal on, and hides any other failure's details", async () => {
    const refusal = setup(async () => {
      throw new GenerationRefusedError('Your plan does not include image generation.')
    })
    expect(await generate(refusal.figma, { prompt: 'A lighthouse' })).toEqual({
      error: 'Your plan does not include image generation.'
    })

    const failure = setup(async () => {
      throw new Error('socket hang up')
    })
    expect(await generate(failure.figma, { prompt: 'A lighthouse' })).toEqual({
      error: 'The image could not be generated.'
    })
    expect([refusal.graph.images.size, failure.graph.images.size]).toEqual([0, 0])
  })

  test('places the picture where the target was, when the target vanished while generating', async () => {
    const { figma } = setup()
    const target = rectangle(figma)
    target.x = 50
    target.y = 80
    setImageGenerationProvider({
      async generate() {
        target.remove()
        return PNG
      }
    })

    const placed = result(await generate(figma, { prompt: 'A lighthouse', id: target.id }))

    const node = created(figma)
    expect(figma.currentPage.children.map((child) => child.id)).toEqual([node.id])
    expect(node.type).toBe('RECTANGLE')
    expect([node.width, node.height, node.x, node.y]).toEqual([400, 200, 50, 80])
    expect(node.fills).toMatchObject([IMAGE_FILL])
    expect(placed.placement).toBe('new')
    expect(placed.id).toBe(node.id)
  })

  test('puts the picture on the page when its parent vanished while generating', async () => {
    const { figma } = setup()
    const parent = figma.createFrame()
    parent.x = 300
    parent.y = 300
    parent.resize(500, 400)
    setImageGenerationProvider({
      async generate() {
        parent.remove()
        return PNG
      }
    })

    const placed = result(
      await generate(figma, {
        prompt: 'A lighthouse',
        parent_id: parent.id,
        width: 640,
        height: 360,
        x: 10,
        y: 20
      })
    )

    const node = created(figma)
    expect(figma.currentPage.children.map((child) => child.id)).toEqual([node.id])
    expect([node.width, node.height, node.x, node.y]).toEqual([640, 360, 10, 20])
    expect(node.fills).toMatchObject([IMAGE_FILL])
    expect(placed.placement).toBe('new')
    expect(placed.id).toBe(node.id)
  })

  test('refuses before generating when the target goes while its references are exported', async () => {
    const { figma, requests } = setup()
    const target = rectangle(figma)
    const reference = rectangle(figma)
    figma.exportImage = async () => {
      target.remove()
      return PNG
    }

    const placed = result(
      await generate(figma, {
        prompt: 'A lighthouse',
        id: target.id,
        reference_ids: [reference.id]
      })
    )

    expect(placed).toEqual({ error: 'Not found' })
    expect(requests).toEqual([])
    expect(figma.currentPage.children.map((child) => child.id)).toEqual([reference.id])
  })

  test('scales a reference by what it draws, which can exceed its box', async () => {
    const { figma } = setup()
    const frame = figma.createFrame()
    frame.resize(100, 100)
    frame.clipsContent = false
    const child = rectangle(figma, 4000, 2000)
    frame.appendChild(child)
    const scales: number[] = []
    figma.exportImage = async (_ids, options) => {
      scales.push(expectDefined(options.scale))
      return PNG
    }

    await generate(figma, { prompt: 'A lighthouse', reference_ids: [frame.id] })

    expect(scales[0]).toBe(768 / 4000)
  })

  test("scales the model's preview by the layer as it is then, not as it was", async () => {
    const { figma } = setup()
    const target = rectangle(figma, 100, 100)
    setImageGenerationProvider({
      async generate() {
        target.resize(4000, 2000)
        return PNG
      }
    })
    const scales: number[] = []
    figma.exportImage = async (_ids, options) => {
      scales.push(expectDefined(options.scale))
      return PREVIEW
    }

    const placed = result(await generate(figma, { prompt: 'A lighthouse', id: target.id }))

    expect(scales).toEqual([1280 / 4000])
    expect(placed.base64).toBe(fromUint8Array(PREVIEW))
  })

  test('keeps to the page the call started on, though the person moves to another page', async () => {
    const { figma } = setup()
    const started = figma.currentPage
    const other = figma.createPage()
    setImageGenerationProvider({
      async generate() {
        await figma.setCurrentPageAsync(other)
        return PNG
      }
    })

    const placed = result(
      await generate(figma, { prompt: 'A lighthouse', width: 100, height: 100 })
    )

    const node = expectDefined(figma.getNodeById(String(placed.id)))
    expect(started.children.map((child) => child.id)).toEqual([node.id])
    expect(other.children).toEqual([])
  })

  test("puts the picture on the document's first page when the page it was asked for goes", async () => {
    const { figma } = setup()
    const first = figma.currentPage
    const other = figma.createPage()
    figma.currentPage = figma.wrapNode(other.id)
    const parent = figma.createFrame()
    setImageGenerationProvider({
      async generate() {
        other.remove()
        return PNG
      }
    })

    const placed = result(
      await generate(figma, {
        prompt: 'A lighthouse',
        parent_id: parent.id,
        width: 640,
        height: 360
      })
    )

    const node = expectDefined(figma.getNodeById(String(placed.id)))
    expect(first.children.map((child) => child.id)).toEqual([node.id])
    expect([node.width, node.height]).toEqual([640, 360])
    expect(node.fills).toMatchObject([IMAGE_FILL])
    expect(placed.placement).toBe('new')
  })

  test('refuses a picture that is not a PNG, storing nothing', async () => {
    const { graph, figma } = setup(async () => GIF)
    const before = graph.nodes.size

    const refused = result(await generate(figma, { prompt: 'A lighthouse' }))

    expect(refused).toEqual({ error: 'The image could not be generated.' })
    expect(figma.currentPage.children).toEqual([])
    expect(graph.nodes.size).toBe(before)
  })
})
