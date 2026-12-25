import { expect, test } from 'bun:test'

import { effectScope, shallowRef } from 'vue'

import { asDouble } from '@open-pencil/test-support/doubles'

import { useStopDrag } from '#vue/primitives/GradientEditor/useStopDrag'

/** A 200 px bar that captures pointers, as the browser's element does. */
class Bar extends EventTarget {
  #captured = new Set<number>()
  setPointerCapture(id: number) {
    this.#captured.add(id)
  }
  hasPointerCapture(id: number) {
    return this.#captured.has(id)
  }
  getBoundingClientRect() {
    return { left: 0, width: 200 }
  }
}

function pointer(type: string, clientX = 0): PointerEvent {
  return asDouble<PointerEvent>(Object.assign(new Event(type), { pointerId: 1, clientX }))
}

test.each(['pointerup', 'pointercancel'])('a stop follows the pointer until %s', (ending) => {
  const bar = new Bar()
  const positions: number[] = []
  const scope = effectScope()
  const drag = scope.run(() =>
    useStopDrag(shallowRef(asDouble<HTMLElement>(bar)), {
      select: () => undefined,
      drag: (_, position) => positions.push(position)
    })
  )
  if (!drag) throw new Error('No drag')

  drag.stopPointerDown(1, pointer('pointerdown'))
  bar.dispatchEvent(pointer('pointermove', 50))
  expect(drag.draggingIndex.value).toBe(1)
  bar.dispatchEvent(pointer(ending))
  expect(drag.draggingIndex.value).toBeNull()
  bar.dispatchEvent(pointer('pointermove', 100))
  expect(positions).toEqual([0.25])
  scope.stop()
})
