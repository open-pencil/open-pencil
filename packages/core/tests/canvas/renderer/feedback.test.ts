import { afterEach, expect, mock, spyOn, test } from 'bun:test'

import { createFeedbackMarks, hasActiveFlashes } from '#core/canvas/renderer/state'
import { AI_DONE_DURATION_MS } from '#core/constants'

afterEach(() => {
  // The clock spy outlives the file otherwise.
  mock.restore()
})

test('a timed flash ends with its time even on a canvas that never draws it', () => {
  const renderer = { feedback: createFeedbackMarks() }
  renderer.feedback.aiDone.push({ nodeId: 'hero', startTime: 1000 })
  renderer.feedback.flashes.push({ nodeId: 'card', startTime: 1000 })
  const clock = spyOn(performance, 'now').mockReturnValue(1000 + AI_DONE_DURATION_MS / 2)
  expect(hasActiveFlashes(renderer)).toBe(true)

  clock.mockReturnValue(1000 + 10_000)
  expect(hasActiveFlashes(renderer)).toBe(false)
  expect(renderer.feedback.aiDone).toEqual([])
  expect(renderer.feedback.flashes).toEqual([])
})

test('a pulse lasts until it is cleared, however long the edit takes', () => {
  const renderer = { feedback: createFeedbackMarks() }
  renderer.feedback.aiActive.add('hero')
  spyOn(performance, 'now').mockReturnValue(10 * 60_000)
  expect(hasActiveFlashes(renderer)).toBe(true)
})
