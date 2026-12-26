import { test, expect } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { pngHeader } from '@open-pencil/test-support/png'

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
  cache.requestDemands(graph, 'first', [
    { hash: 'a', edge: 128, priority: 0, area: 1 },
    { hash: 'a', edge: 256, priority: 1, area: 1 }
  ])
  expect(calls).toBe(2)
  pending.shift()?.(preview())
  await tick()
  expect(cache.select(graph, 'a', 256)?.key).toBe('a:preview:128')
  pending.shift()?.(preview(7))
  await tick()
  expect(cache.bytes).toBe(7)
  expect(cache.select(graph, 'a', 256)?.key).toBe('a:preview:256')
  expect([...source]).toEqual([1, 2, 3])
  expect(ready).toEqual([
    ['a', 'a:preview:128'],
    ['a', 'a:preview:256']
  ])
  cache.requestDemands(graph, 'second', [{ hash: 'a', edge: 512, priority: 1, area: 1 }])
  cache.destroy()
  expect(cache.enabled).toBe(false)
  pending.shift()?.(preview())
  await tick()
  expect(ready).toHaveLength(2)
  expect(stopped).toBe(1)
  expect(cache.bytes).toBe(0)
  expect(cache.select(graph, 'a', 128)).toBeUndefined()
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
  cache.requestDemands(a, 'first', [{ hash: 'same', edge: 128, priority: 0, area: 1 }])
  await tick()
  cache.requestDemands(a, 'first', [{ hash: 'same', edge: 128, priority: 0, area: 1 }])
  expect(calls).toBe(1)
  cache.requestDemands(a, 'second', [{ hash: 'same', edge: 256, priority: 1, area: 1 }])
  cache.requestDemands(b, 'other-document', [{ hash: 'same', edge: 128, priority: 0, area: 1 }])
  // Document a's decode finishes after b replaced it, and is discarded.
  resolvers[0]?.(preview())
  await tick()
  expect(ready).toBe(0)
  resolvers[1]?.(preview())
  await tick()
  expect(ready).toBe(1)
  expect(cache.select(b, 'same', 128)?.preview.bytes.length).toBe(5)
  cache.destroy()
})
test('large readonly documents select viewport previews and scale tiers include DPR', () => {
  const small = new SceneGraph(),
    large = new SceneGraph()
  for (let n = 0; n < 129; n++) large.images.set(String(n), new Uint8Array(1))
  expect(needsImagePreviews(small)).toBe(false)
  expect(needsImagePreviews(large)).toBe(true)
  expect(previewEdge({ width: 200, height: 100 }, 1, 2)).toBe(512)
  expect(previewEdge({ width: 10000, height: 100 }, 1)).toBe(4096)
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
  cache.requestDemands(
    graph,
    'pending',
    Array.from({ length: 100 }, (_, i) => ({
      hash: String(i),
      edge: 128,
      priority: 0 as const,
      area: 100 - i
    }))
  )
  for (let i = 0; i < 64; i++) {
    complete(preview(20))
    await tick()
  }
  expect(calls).toBe(64)
  expect(cache.bytes).toBeLessThanOrEqual(10)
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
  cache.requestDemands(
    graph,
    'parallel',
    Array.from({ length: 10 }, (_, i) => ({
      hash: String(i),
      edge: 128,
      priority: 0 as const,
      area: 10 - i
    }))
  )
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
  cache.requestDemands(before, 'before', [{ hash: 'a', edge: 128, priority: 0, area: 1 }])
  await tick()
  expect(cache.bytes).toBe(5)

  cache.release()
  expect(cache.bytes).toBe(0)
  expect(cache.enabled).toBe(true)

  const after = new SceneGraph()
  after.images.set('b', new Uint8Array([2]))
  cache.requestDemands(after, 'after', [{ hash: 'b', edge: 128, priority: 0, area: 1 }])
  await tick()
  expect(calls).toBe(2)
  expect(cache.select(after, 'b', 128)?.key).toBe('b:preview:128')
  cache.destroy()
})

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

test('demands decode in viewport priority order and only the retained top work runs', async () => {
  const graph = new SceneGraph()
  const hashes = ['a', 'b', 'c', 'd', 'e', 'f']
  hashes.forEach((hash, index) => graph.images.set(hash, new Uint8Array([index + 1])))
  const calls: number[] = []
  const held: Array<() => void> = []
  const cache = new ImagePreviewCache(() => undefined)
  cache.setDecoder({
    decode: async (source) => {
      calls.push(source[0] ?? 0)
      await new Promise<void>((resolve) => {
        held.push(resolve)
      })
      return preview()
    },
    destroy: () => undefined
  })
  cache.requestDemands(graph, 'ranked', [
    { hash: 'a', edge: 128, priority: 2, area: 999 },
    { hash: 'b', edge: 128, priority: 1, area: 1 },
    { hash: 'c', edge: 128, priority: 1, area: 200 },
    { hash: 'd', edge: 128, priority: 0, area: 1 },
    { hash: 'e', edge: 128, priority: 0, area: 100 },
    { hash: 'f', edge: 128, priority: 1, area: 100 }
  ])
  expect(calls).toEqual([5, 4, 3, 6])
  held[0]?.()
  await tick()
  expect(calls).toEqual([5, 4, 3, 6, 2])
  cache.destroy()
})

test('navigation replaces queued demands and a stale completion cannot wake the renderer', async () => {
  const graph = new SceneGraph()
  graph.images.set('old', new Uint8Array([1]))
  graph.images.set('new', new Uint8Array([2]))
  const pending: Array<(value: ImagePreview) => void> = []
  const ready: string[] = []
  const cache = new ImagePreviewCache((hash) => ready.push(hash))
  cache.setDecoder({
    decode: async () =>
      new Promise<ImagePreview>((resolve) => {
        pending.push(resolve)
      }),
    destroy: () => undefined
  })
  cache.requestDemands(graph, 'old-viewport', [{ hash: 'old', edge: 128, priority: 0, area: 1 }])
  cache.requestDemands(graph, 'new-viewport', [{ hash: 'new', edge: 128, priority: 0, area: 1 }])
  pending[0]?.(preview())
  await tick()
  expect(ready).toEqual([])
  expect(cache.select(graph, 'old', 128)).toBeUndefined()
  pending[1]?.(preview())
  await tick()
  expect(ready).toEqual(['new'])
  expect(cache.select(graph, 'new', 128)?.key).toBe('new:preview:128')
  cache.destroy()
})

test('4096 is reserved for a settled visible viewport and guard demands stay small', async () => {
  const graph = new SceneGraph()
  graph.images.set('hero', new Uint8Array([1]))
  graph.images.set('guard', new Uint8Array([2]))
  const edges: number[] = []
  const cache = new ImagePreviewCache(() => undefined)
  cache.setDecoder({
    decode: async (_source, edge) => {
      edges.push(edge)
      return preview()
    },
    destroy: () => undefined
  })
  cache.requestDemands(
    graph,
    'settled',
    [{ hash: 'hero', edge: 4096, priority: 1, area: 1 }],
    false
  )
  await tick()
  cache.requestDemands(graph, 'moving', [{ hash: 'guard', edge: 512, priority: 2, area: 1 }], true)
  await tick()
  expect(edges).toEqual([4096])
  cache.requestDemands(
    graph,
    'moving-hero',
    [{ hash: 'hero', edge: 4096, priority: 1, area: 1 }],
    true
  )
  await tick()
  expect(edges).toEqual([4096, 2048])
  cache.destroy()
})

test('ready previews wait for bounded materialization and pressure drops unwanted levels', async () => {
  const graph = new SceneGraph()
  graph.images.set('a', new Uint8Array([1]))
  graph.images.set('b', new Uint8Array([2]))
  const cache = new ImagePreviewCache(() => undefined)
  cache.setDecoder({ decode: async () => preview(), destroy: () => undefined })
  cache.requestDemands(graph, 'a-view', [{ hash: 'a', edge: 128, priority: 0, area: 1 }])
  await tick()
  cache.requestDemands(graph, 'b-view', [{ hash: 'b', edge: 128, priority: 0, area: 1 }])
  await tick()
  expect(cache.nextReady(graph, () => false)?.key).toBe('b:preview:128')
  expect(cache.nextReady(graph, () => true)).toBeUndefined()
  expect(cache.trimUnwanted()).toBe(1)
  expect(cache.select(graph, 'a', 128)).toBeUndefined()
  expect(cache.select(graph, 'b', 128)?.key).toBe('b:preview:128')
  cache.destroy()
})
