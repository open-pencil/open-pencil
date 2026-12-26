import { afterAll, beforeAll, expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { usePinDrag } from '@/components/comments/usePinDrag'

/** The element class a press checks its pin against, put back after the suite. */
class PinElement extends EventTarget {
  captured: number | null = null
  setPointerCapture(id: number) {
    this.captured = id
  }
}
const saved = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement')

beforeAll(() => {
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: PinElement })
})

afterAll(() => {
  if (saved) Object.defineProperty(globalThis, 'HTMLElement', saved)
  else Reflect.deleteProperty(globalThis, 'HTMLElement')
})

function pointer(clientX: number): PointerEvent {
  return asDouble<PointerEvent>({
    button: 0,
    pointerId: 1,
    clientX,
    clientY: 0,
    currentTarget: new PinElement()
  })
}

function pinDrag() {
  const drops: number[] = []
  const clicks: string[] = []
  const drag = usePinDrag({
    zoom: () => 2,
    onDrop: (_id, at) => drops.push(at.x),
    onClick: (id) => clicks.push(id)
  })
  return { drag, drops, clicks }
}

test('a pin dropped after a drag moves in canvas units, and the click that follows opens nothing', () => {
  const { drag, drops, clicks } = pinDrag()
  drag.start(pointer(0), 'pin', { x: 10, y: 0 })
  drag.move(pointer(40))
  drag.end()
  drag.click('pin')
  expect(drops).toEqual([30])
  expect(clicks).toEqual([])
})

test('a drag the system cancels leaves the pin where it was, and the next click opens it', () => {
  const { drag, drops, clicks } = pinDrag()
  drag.start(pointer(0), 'pin', { x: 10, y: 0 })
  drag.move(pointer(40))
  drag.cancel()
  // The browser then releases the captured pointer.
  drag.end()
  expect(drag.draggedTo('pin')).toBeNull()
  expect(drops).toEqual([])
  drag.click('pin')
  expect(clicks).toEqual(['pin'])
})
