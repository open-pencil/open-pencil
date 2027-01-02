import { expect, test } from 'bun:test'

import type { Easing } from '@open-pencil/scene-graph'
import { asDouble } from '@open-pencil/test-support/doubles'

import { dragHandle } from '@/components/variables/easing/drag'

class Handle extends EventTarget {
  captured: number | null = null
  setPointerCapture(id: number) {
    this.captured = id
  }
}

function pointer(type: string, clientX = 0): PointerEvent {
  return asDouble<PointerEvent>(Object.assign(new Event(type), { clientX }))
}

/** What a drag of a handle by 50 pixels reports when it ends with `ending`. */
function drag(ending: string) {
  const handle = new Handle()
  const said: string[] = []
  const easing = (x1: number): Easing => ({
    easing: 'CUSTOM_CUBIC',
    bezier: { x1, y1: 0, x2: 1, y2: 1 }
  })
  dragHandle(asDouble<HTMLElement>(handle), 1, {
    movedTo: (event) => easing(event.clientX / 100),
    preview: (next) => said.push(`preview ${next.bezier?.x1}`),
    update: (next) => said.push(`update ${next.bezier?.x1}`),
    cancel: () => said.push('cancel'),
    done: () => said.push('done')
  })
  handle.dispatchEvent(pointer('pointermove', 50))
  handle.dispatchEvent(pointer(ending))
  handle.dispatchEvent(pointer('pointermove', 80))
  handle.dispatchEvent(pointer('pointerup'))
  return said
}

test('a released handle updates the easing once with where it was dragged to', () => {
  expect(drag('pointerup')).toEqual(['preview 0.5', 'update 0.5', 'done'])
})

test('a drag the system cancels updates nothing', () => {
  expect(drag('pointercancel')).toEqual(['preview 0.5', 'cancel', 'done'])
})
