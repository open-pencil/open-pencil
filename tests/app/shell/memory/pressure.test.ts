import { afterEach, expect, test } from 'bun:test'

import { nextTick } from 'vue'

import { memoryPressure, whenMemoryShort } from '@/app/shell/memory/pressure'

afterEach(() => {
  memoryPressure.value = 'normal'
})

test('memory is given back as it gets shorter, not as it eases', async () => {
  const released: string[] = []
  const stop = whenMemoryShort((level) => released.push(level))

  memoryPressure.value = 'warning'
  await nextTick()
  memoryPressure.value = 'critical'
  await nextTick()
  // Easing from critical to a warning, or back to normal, leaves nothing new to give back.
  memoryPressure.value = 'warning'
  await nextTick()
  memoryPressure.value = 'normal'
  await nextTick()
  memoryPressure.value = 'warning'
  await nextTick()

  expect(released).toEqual(['warning', 'critical', 'warning'])
  stop()
})
