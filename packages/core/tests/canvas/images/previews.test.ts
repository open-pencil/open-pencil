import { test, expect } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { createImageCache } from '#core/canvas/images/cache'
import {
  ImagePreviewCache,
  previewEdge,
  needsImagePreviews,
  type ImagePreview
} from '#core/canvas/images/previews'

function image(width = 4, height = 4) {
  let deleted = 0
  return {
    width: () => width,
    height: () => height,
    delete: () => {
      deleted++
    },
    deleted: () => deleted
  }
}

test('decoded images respect the mipmap budget and rejected handles remain caller-owned', () => {
  const cache = createImageCache<ReturnType<typeof image>>(172)
  const a = image(),
    b = image(),
    c = image(),
    oversized = image(20, 20)
  const insert = (key: string, value: ReturnType<typeof image>) => cache.set(key, value)
  expect(insert('a', a)).toBe(true)
  expect(insert('b', b)).toBe(true)
  expect(cache.weight).toBe(172)
  cache.get('a')
  insert('c', c)
  expect(b.deleted()).toBe(1)
  expect(a.deleted()).toBe(0)
  expect(insert('large', oversized)).toBe(false)
  expect(oversized.deleted()).toBe(0)
  expect(cache.weight).toBe(172)
  cache.clear()
  cache.clear()
  expect(a.deleted()).toBe(1)
  expect(c.deleted()).toBe(1)
  expect(cache.weight).toBe(0)
})

const tick = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })
const preview = (bytes = 5): ImagePreview => ({
  bytes: new Uint8Array(bytes),
  originalWidth: 1024,
  originalHeight: 512
})
test('preview decodes are deduplicated, run in parallel, preserve source bytes and keep old levels visible', async () => {
  const graph = new SceneGraph(),
    source = new Uint8Array([1, 2, 3])
  graph.images.set('a', source)
  const pending: Array<(value: ImagePreview) => void> = []
  const ready: string[][] = []
  let stopped = 0,
    calls = 0
  const cache = new ImagePreviewCache((hash, key) => {
    ready.push([hash, key])
  }, 10)
  expect(cache.enabled).toBe(false)
  cache.setDecoder({
    decode: async (bytes) => {
      expect(bytes).toBe(source)
      calls++
      return new Promise((resolve) => {
        pending.push(resolve)
      })
    },
    destroy: () => {
      stopped++
    }
  })
  expect(cache.enabled).toBe(true)
  cache.get(graph, 'a', 128)
  cache.get(graph, 'a', 128)
  cache.get(graph, 'a', 256)
  expect(calls).toBe(2)
  pending.shift()?.(preview())
  await tick()
  expect(cache.get(graph, 'a', 256)?.key).toBe('a:preview:128')
  pending.shift()?.(preview(7))
  await tick()
  expect(cache.bytes).toBe(7)
  expect(cache.get(graph, 'a', 256)?.key).toBe('a:preview:256')
  expect([...source]).toEqual([1, 2, 3])
  expect(ready).toEqual([
    ['a', 'a:preview:128'],
    ['a', 'a:preview:256']
  ])
  cache.get(graph, 'a', 512)
  cache.destroy()
  expect(cache.enabled).toBe(false)
  pending.shift()?.(preview())
  await tick()
  expect(ready).toHaveLength(2)
  expect(stopped).toBe(1)
  expect(cache.bytes).toBe(0)
  expect(cache.get(graph, 'a', 128)).toBeUndefined()
})
test('preview failure does not create a retry storm; document replacement discards stale completion', async () => {
  const a = new SceneGraph(),
    b = new SceneGraph()
  a.images.set('same', new Uint8Array([1]))
  b.images.set('same', new Uint8Array([2]))
  let calls = 0,
    ready = 0
  const resolvers: Array<(value: ImagePreview) => void> = []
  const cache = new ImagePreviewCache(() => {
    ready++
  })
  cache.setDecoder({
    decode: async () => {
      calls++
      if (calls === 1) throw new Error('bad image')
      return new Promise((resolve) => {
        resolvers.push(resolve)
      })
    },
    destroy: () => undefined
  })
  cache.get(a, 'same', 128)
  await tick()
  cache.get(a, 'same', 128)
  expect(calls).toBe(1)
  cache.get(a, 'same', 256)
  cache.get(b, 'same', 128)
  // Document a's decode finishes after b replaced it, and is discarded.
  resolvers[0]?.(preview())
  await tick()
  expect(ready).toBe(0)
  resolvers[1]?.(preview())
  await tick()
  expect(ready).toBe(1)
  expect(cache.get(b, 'same', 128)?.preview.bytes.length).toBe(5)
  cache.destroy()
})
test('large readonly documents select viewport previews and scale tiers include DPR', () => {
  const small = new SceneGraph(),
    large = new SceneGraph()
  for (let n = 0; n < 129; n++) large.images.set(String(n), new Uint8Array(1))
  expect(needsImagePreviews(small)).toBe(false)
  expect(needsImagePreviews(large)).toBe(true)
  expect(previewEdge({ width: 200, height: 100 }, 1, 2)).toBe(512)
  expect(previewEdge({ width: 10000, height: 100 }, 1)).toBe(2048)
})
test('pending work is bounded and oversized previews do not retry on each repaint', async () => {
  const graph = new SceneGraph()
  for (let i = 0; i < 100; i++) graph.images.set(String(i), new Uint8Array([i]))
  let calls = 0
  let complete: (value: ImagePreview) => void = () => undefined
  const cache = new ImagePreviewCache(() => undefined, 10)
  cache.setDecoder({
    decode: async () => {
      calls++
      return new Promise((resolve) => {
        complete = resolve
      })
    },
    destroy: () => undefined
  })
  for (let i = 0; i < 100; i++) cache.get(graph, String(i), 128)
  for (let i = 0; i < 64; i++) {
    complete(preview(20))
    await tick()
  }
  expect(calls).toBe(64)
  expect(cache.bytes).toBeLessThanOrEqual(10)
  // The most recently rejected level remains remembered under the entry budget.
  cache.get(graph, '63', 128)
  expect(calls).toBe(64)
  cache.destroy()
})

test('adding images after first render enables the large-document policy', () => {
  const graph = new SceneGraph()
  expect(needsImagePreviews(graph)).toBe(false)
  graph.images.set('large', new Uint8Array(33 * 1024 * 1024))
  expect(needsImagePreviews(graph)).toBe(true)
})

test('at most four previews decode at once', () => {
  const graph = new SceneGraph()
  for (let i = 0; i < 10; i++) graph.images.set(String(i), new Uint8Array([i]))
  let running = 0
  const held: Array<(value: ImagePreview) => void> = []
  const cache = new ImagePreviewCache(() => undefined)
  cache.setDecoder({
    decode: async () => {
      running++
      return new Promise<ImagePreview>((resolve) => {
        held.push(resolve)
      })
    },
    destroy: () => undefined
  })
  for (let i = 0; i < 10; i++) cache.get(graph, String(i), 128)
  expect(running).toBe(4)
  cache.destroy()
})

test('releasing a document drops its previews and image bytes but keeps decoding', async () => {
  const before = new SceneGraph()
  before.images.set('a', new Uint8Array([1]))
  let calls = 0
  const cache = new ImagePreviewCache(() => undefined)
  cache.setDecoder({
    decode: async () => {
      calls++
      return preview()
    },
    destroy: () => undefined
  })
  cache.get(before, 'a', 128)
  await tick()
  expect(cache.bytes).toBe(5)

  cache.release()
  expect(cache.bytes).toBe(0)
  expect(cache.enabled).toBe(true)

  const after = new SceneGraph()
  after.images.set('b', new Uint8Array([2]))
  cache.get(after, 'b', 128)
  await tick()
  expect(calls).toBe(2)
  expect(cache.get(after, 'b', 128)?.key).toBe('b:preview:128')
  cache.destroy()
})

function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33)
  const view = new DataView(bytes.buffer)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  view.setUint32(8, 13)
  bytes.set(new TextEncoder().encode('IHDR'), 12)
  view.setUint32(16, width)
  view.setUint32(20, height)
  bytes.set([8, 6], 24)
  return bytes
}

function graphWith(images: Uint8Array[]): SceneGraph {
  const graph = new SceneGraph()
  images.forEach((bytes, n) => graph.images.set(String(n), bytes))
  return graph
}

test('a few large images that compress well select previews by their decoded size', () => {
  const screenshots = Array.from({ length: 40 }, () => pngHeader(4096, 2731))
  expect(needsImagePreviews(graphWith(screenshots))).toBe(true)
})

test('many small images stay under the decoded size budget', () => {
  const icons = Array.from({ length: 100 }, () => pngHeader(512, 512))
  expect(needsImagePreviews(graphWith(icons))).toBe(false)
})

test('decoded size adds up across large and small images, and unreadable bytes count only by size', () => {
  const large = Array.from({ length: 5 }, () => pngHeader(4096, 2731))
  const small = Array.from({ length: 50 }, () => pngHeader(256, 256))
  const unreadable = Array.from({ length: 20 }, () => new Uint8Array(64))
  expect(needsImagePreviews(graphWith([...large, ...small, ...unreadable]))).toBe(false)
  expect(needsImagePreviews(graphWith([...large, ...large, ...small, ...unreadable]))).toBe(true)
})
