import { expect, test } from 'bun:test'

import { effectScope, ref, shallowRef } from 'vue'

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

/** A drag of a stop that starts at `position`, which every move puts where the pointer is. */
function stopDrag(position: number) {
  const bar = new Bar()
  const positions = [position]
  const count = ref(3)
  const scope = effectScope()
  const drag = scope.run(() =>
    useStopDrag(shallowRef(asDouble<HTMLElement>(bar)), {
      count: () => count.value,
      position: () => positions[positions.length - 1],
      select: () => undefined,
      drag: (_, moved) => positions.push(moved)
    })
  )
  if (!drag) throw new Error('No drag')
  return { bar, count, drag, positions, scope }
}

test.each([
  ['pointerup', [0.5, 0.25]],
  ['pointercancel', [0.5, 0.25, 0.5]]
])('a stop follows the pointer until %s', (ending, expected) => {
  const { bar, drag, positions, scope } = stopDrag(0.5)
  drag.stopPointerDown(1, pointer('pointerdown'))
  bar.dispatchEvent(pointer('pointermove', 50))
  expect(drag.draggingIndex.value).toBe(1)
  bar.dispatchEvent(pointer(ending))
  expect(drag.draggingIndex.value).toBeNull()
  bar.dispatchEvent(pointer('pointermove', 100))
  expect(positions).toEqual(expected)
  scope.stop()
})

test('a press the system cancels before it moves changes nothing', () => {
  const { bar, drag, positions, scope } = stopDrag(0.5)
  drag.stopPointerDown(1, pointer('pointerdown'))
  bar.dispatchEvent(pointer('pointercancel'))
  expect(positions).toEqual([0.5])
  scope.stop()
})

test('a drag ends when a stop is removed, so a cancel moves no other stop', () => {
  const { bar, count, drag, positions, scope } = stopDrag(0.5)
  drag.stopPointerDown(1, pointer('pointerdown'))
  bar.dispatchEvent(pointer('pointermove', 50))
  count.value = 2
  expect(drag.draggingIndex.value).toBeNull()
  bar.dispatchEvent(pointer('pointercancel'))
  expect(positions).toEqual([0.5, 0.25])
  scope.stop()
})
