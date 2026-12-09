import { afterEach, describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph, type NodeType } from '@open-pencil/scene-graph'
import { copyFills } from '@open-pencil/scene-graph/copy'

import { forgetFoundPhotos } from '#core/tools/stock-photo/found'
import { placePhotos } from '#core/tools/stock-photo/place'
import {
  registerStockPhotoProvider,
  setActiveStockPhotoProvider,
  unregisterStockPhotoProvider,
  type StockPhotoProvider
} from '#core/tools/stock-photo/providers'
import { searchPhotos } from '#core/tools/stock-photo/search'

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PHOTO_URL = `data:image/png;base64,${PNG_BYTES.toBase64()}`

/** A service with one photo, recording each size the photo was downloaded at. */
function createProvider(sizes: number[], onDownload?: (size: number) => void): StockPhotoProvider {
  return {
    name: 'test',
    label: 'Test',
    siteURL: 'https://example.com',
    async search() {
      return [
        {
          imageURL: (size) => {
            sizes.push(size)
            onDownload?.(size)
            return PHOTO_URL
          },
          description: 'A test photo',
          thumbnailURL: PHOTO_URL,
          width: 1600,
          height: 900,
          photographer: 'Test Photographer',
          photographerURL: 'https://example.com/photographer',
          pageURL: 'https://example.com/photo-1',
          sourceId: 'photo-1'
        }
      ]
    }
  }
}

/** Searches `provider`, then places its photo on each layer, as an agent does. */
async function place(figma: FigmaAPI, provider: StockPhotoProvider, ids: string[]) {
  registerStockPhotoProvider(provider)
  const { searches } = await searchPhotos(provider, [{ query: 'photo' }], 1)
  const photo = searches[0]?.photos[0]?.id
  if (!photo) throw new Error('The search found nothing')
  return placePhotos(
    figma,
    ids.map((id) => ({ id, photo }))
  )
}

afterEach(() => {
  forgetFoundPhotos()
  unregisterStockPhotoProvider('test')
  setActiveStockPhotoProvider(null)
})

function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  if (!page) throw new Error('Expected default page')
  return { graph, page, figma: new FigmaAPI(graph) }
}

const AREA_TARGET_TYPES = [
  'FRAME',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'ELLIPSE',
  'STAR',
  'POLYGON',
  'COMPONENT',
  'INSTANCE'
] as const satisfies readonly NodeType[]

const UNSUITABLE_TARGET_TYPES = [
  'CANVAS',
  'GROUP',
  'TEXT',
  'LINE',
  'SECTION',
  'COMPONENT_SET',
  'CONNECTOR',
  'SHAPE_WITH_TEXT'
] as const satisfies readonly NodeType[]

describe('placePhotos', () => {
  for (const type of AREA_TARGET_TYPES) {
    test(`applies a photo to an empty ${type}`, async () => {
      const { graph, page, figma } = setup()
      const node = graph.createNode(type, page.id, {
        name: `${type} target`,
        x: 12,
        y: 24,
        width: 320,
        height: 180
      })
      const sizes: number[] = []

      const [result] = await place(figma, createProvider(sizes), [node.id])

      expect(result.error).toBeUndefined()
      expect(result.photo).toEqual({
        id: 'test:photo-1',
        description: 'A test photo',
        width: 1600,
        height: 900,
        thumbnailURL: PHOTO_URL,
        photographer: 'Test Photographer',
        photographerURL: 'https://example.com/photographer',
        pageURL: 'https://example.com/photo-1',
        service: { name: 'test', label: 'Test', siteURL: 'https://example.com' }
      })
      // Sized for the layer's longer side.
      expect(sizes).toEqual([320])
      expect(node.fills[0]).toMatchObject({
        type: 'IMAGE',
        imageScaleMode: 'FILL'
      })
      expect(graph.images.size).toBe(1)
      expect({
        x: node.x,
        y: node.y,
        width: node.width,
        height: node.height
      }).toEqual({
        x: 12,
        y: 24,
        width: 320,
        height: 180
      })
    })
  }

  test('applies a photo to closed vector geometry', async () => {
    const { graph, page, figma } = setup()
    const vector = graph.createNode('VECTOR', page.id, {
      name: 'Closed vector',
      width: 100,
      height: 100,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 }
        ],
        segments: [
          {
            start: 0,
            end: 1,
            tangentStart: { x: 0, y: 0 },
            tangentEnd: { x: 0, y: 0 }
          },
          {
            start: 1,
            end: 2,
            tangentStart: { x: 0, y: 0 },
            tangentEnd: { x: 0, y: 0 }
          },
          {
            start: 2,
            end: 3,
            tangentStart: { x: 0, y: 0 },
            tangentEnd: { x: 0, y: 0 }
          },
          {
            start: 3,
            end: 0,
            tangentStart: { x: 0, y: 0 },
            tangentEnd: { x: 0, y: 0 }
          }
        ],
        regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] }]
      }
    })
    const sizes: number[] = []

    const [result] = await place(figma, createProvider(sizes), [vector.id])

    expect(result.error).toBeUndefined()
    expect(sizes).toHaveLength(1)
    expect(vector.fills[0]).toMatchObject({
      type: 'IMAGE',
      imageScaleMode: 'FILL'
    })
  })

  test('rejects open vector geometry before searching', async () => {
    const { graph, page, figma } = setup()
    const vector = graph.createNode('VECTOR', page.id, {
      name: 'Open vector',
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 100 }
        ],
        segments: [
          {
            start: 0,
            end: 1,
            tangentStart: { x: 0, y: 0 },
            tangentEnd: { x: 0, y: 0 }
          }
        ],
        regions: []
      }
    })
    const originalFills = copyFills(vector.fills)
    const sizes: number[] = []

    const [result] = await place(figma, createProvider(sizes), [vector.id])

    expect(result.error).toBe(
      `"${vector.name}" has no closed vector regions — use closed area geometry`
    )
    expect(sizes).toHaveLength(0)
    expect(vector.fills).toEqual(originalFills)
    expect(graph.images.size).toBe(0)
  })

  test('applies a photo to Boolean geometry with operand children', async () => {
    const { graph, page, figma } = setup()
    const operation = graph.createNode('BOOLEAN_OPERATION', page.id, {
      name: 'Combined shape',
      width: 200,
      height: 120
    })
    graph.createNode('RECTANGLE', operation.id)
    graph.createNode('ELLIPSE', operation.id)
    const sizes: number[] = []

    const [result] = await place(figma, createProvider(sizes), [operation.id])

    expect(result.error).toBeUndefined()
    expect(sizes).toHaveLength(1)
    expect(operation.fills[0]).toMatchObject({
      type: 'IMAGE',
      imageScaleMode: 'FILL'
    })
  })

  for (const type of UNSUITABLE_TARGET_TYPES) {
    test(`rejects ${type} before searching`, async () => {
      const { graph, page, figma } = setup()
      const node =
        type === 'CANVAS'
          ? page
          : graph.createNode(type, page.id, {
              name: `${type} target`,
              fills: [
                {
                  type: 'SOLID',
                  color: { r: 1, g: 0, b: 0, a: 1 },
                  opacity: 1,
                  visible: true
                }
              ]
            })
      const originalFills = copyFills(node.fills)
      const sizes: number[] = []

      const [result] = await place(figma, createProvider(sizes), [node.id])

      // A page reads as Figma's PAGE, the type the error names.
      const named = type === 'CANVAS' ? 'PAGE' : type
      expect(result.error).toContain(`(${named}) is not a suitable image target`)
      expect(sizes).toHaveLength(0)
      expect(node.fills).toEqual(originalFills)
      expect(graph.images.size).toBe(0)
    })
  }

  for (const type of ['FRAME', 'COMPONENT', 'INSTANCE'] as const satisfies readonly NodeType[]) {
    test(`rejects ${type} content containers before searching`, async () => {
      const { graph, page, figma } = setup()
      const container = graph.createNode(type, page.id, {
        name: `${type} with content`,
        fills: [
          {
            type: 'SOLID',
            color: { r: 0, g: 0, b: 1, a: 1 },
            opacity: 1,
            visible: true
          }
        ]
      })
      const child = graph.createNode('RECTANGLE', container.id)
      const originalFills = copyFills(container.fills)
      const sizes: number[] = []

      const [result] = await place(figma, createProvider(sizes), [container.id])

      expect(result.error).toBe(`"${container.name}" has children — use a leaf image placeholder`)
      expect(sizes).toHaveLength(0)
      expect(container.fills).toEqual(originalFills)
      expect(graph.getNode(child.id)).toBe(child)
      expect(graph.images.size).toBe(0)
    })
  }
})

test('leaves a target that gained children during the download, and fills the rest', async () => {
  const { graph, page, figma } = setup()
  const placeholder = graph.createNode('RECTANGLE', page.id, { width: 100, height: 100 })
  const filled = graph.createNode('FRAME', page.id, { width: 120, height: 120 })
  // Someone fills the frame with content while its photo downloads.
  const provider = createProvider([], (size) => {
    if (size === 120) graph.createNode('RECTANGLE', filled.id)
  })

  const [photo, refused] = await place(figma, provider, [placeholder.id, filled.id])

  expect(photo.error).toBeUndefined()
  expect(graph.getNode(placeholder.id)?.fills[0]?.type).toBe('IMAGE')
  expect(refused.error).toBe(`"${filled.name}" has children — use a leaf image placeholder`)
  expect(graph.getNode(filled.id)?.fills.some((fill) => fill.type === 'IMAGE')).toBe(false)
})

test('a photo no search returned is refused before anything downloads', async () => {
  const { graph, page, figma } = setup()
  const node = graph.createNode('RECTANGLE', page.id, { width: 100, height: 100 })

  const [result] = await placePhotos(figma, [{ id: node.id, photo: 'unsplash:never-found' }])

  expect(result.error).toContain('search_stock_photos first')
  expect(node.fills.some((fill) => fill.type === 'IMAGE')).toBe(false)
})

test('a search reports each query, and one that fails does not cost the others', async () => {
  const sizes: number[] = []
  const provider = createProvider(sizes)
  const search = provider.search.bind(provider)
  provider.search = async (query, options) => {
    if (query === 'nothing') return []
    if (query === 'refused') throw new Error('Unsplash 403')
    return search(query, options)
  }

  const { searches } = await searchPhotos(
    provider,
    [{ query: 'sea' }, { query: 'nothing' }, { query: 'refused' }],
    3
  )

  expect(searches.map((found) => found.photos.map((photo) => photo.id))).toEqual([
    ['test:photo-1'],
    [],
    []
  ])
  expect(searches.map((found) => found.error)).toEqual([
    undefined,
    'No photos for "nothing"',
    'Unsplash 403'
  ])
  // Searching downloads nothing.
  expect(sizes).toEqual([])
})
