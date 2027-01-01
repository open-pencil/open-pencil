import { afterEach, beforeEach, expect, test } from 'bun:test'

import { watchSlots } from '#code-components/frame/slots'
import type { SlotPlace } from '#code-components/schema'

/** What the page shows, by element `id`: a place, or null for an element that is not displayed. */
const shown = new Map<string, { x: number; y: number; visibility?: string } | null>()
let frames: (() => void)[] = []
const saved = new Map<string, PropertyDescriptor | undefined>()

const element = (id: string) => {
  const place = shown.get(id)
  if (place === undefined) return null
  return {
    id,
    getClientRects: () => (place ? [place] : []),
    getBoundingClientRect: () => place
  }
}

beforeEach(() => {
  const globals = {
    document: { getElementById: element },
    getComputedStyle: ({ id }: { id: string }) => ({
      visibility: shown.get(id)?.visibility ?? 'visible'
    }),
    requestAnimationFrame: (run: () => void) => frames.push(run),
    cancelAnimationFrame: () => {
      frames = []
    }
  }
  for (const [name, value] of Object.entries(globals)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name))
    Object.defineProperty(globalThis, name, { configurable: true, value })
  }
})

afterEach(() => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor)
    else Reflect.deleteProperty(globalThis, name)
  }
  shown.clear()
  frames = []
})

function paint(): void {
  const due = frames
  frames = []
  for (const run of due) run()
}

test('slot content is reported at first and whenever it moves, goes or comes back', () => {
  const reports: SlotPlace[][] = []
  const watch = watchSlots(
    () => ['body'],
    (places) => reports.push(places)
  )
  shown.set('body', { x: 10, y: 20 })
  watch.follow()
  watch.follow()
  paint()
  paint()
  expect(reports).toEqual([[{ id: 'body', x: 10, y: 20 }]])

  shown.set('body', { x: 10, y: 60 })
  paint()
  shown.set('body', null)
  paint()
  shown.set('body', { x: 10, y: 60, visibility: 'hidden' })
  paint()
  shown.delete('body')
  paint()
  shown.set('body', { x: 10, y: 60 })
  paint()
  expect(reports.slice(1)).toEqual([
    [{ id: 'body', x: 10, y: 60 }],
    [],
    [{ id: 'body', x: 10, y: 60 }]
  ])
})

test('nothing is read once there is nothing to follow, until there is again', () => {
  const reports: SlotPlace[][] = []
  let ids = ['body']
  const watch = watchSlots(
    () => ids,
    (places) => reports.push(places)
  )
  shown.set('body', { x: 0, y: 0 })
  watch.follow()
  paint()
  ids = []
  paint()
  expect(frames).toHaveLength(0)

  ids = ['body']
  watch.follow()
  paint()
  expect(reports).toHaveLength(2)
  watch.stop()
  expect(frames).toHaveLength(0)
})
