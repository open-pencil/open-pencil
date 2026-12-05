import { expect, test } from 'bun:test'

import type { LineMetrics, ShapedLine } from '@open-pencil/canvaskit'

import { shapedLinesByLine } from '#core/canvas/text/layout/lines'

function metrics(index: number, baseline: number, empty = false): LineMetrics {
  const startIndex = index * 4
  const endIndex = startIndex + (empty ? 0 : 3)
  return {
    startIndex,
    endIndex,
    endExcludingWhitespaces: endIndex,
    endIncludingNewline: startIndex + 4,
    isHardBreak: true,
    ascent: 12,
    descent: 3,
    height: 15,
    width: 20,
    left: 0,
    baseline,
    lineNumber: index
  }
}

function shape(baseline: number): ShapedLine {
  return {
    baseline,
    top: baseline - 12,
    bottom: baseline + 3,
    textRange: { first: 0, last: 3 },
    runs: []
  }
}

function match(lines: LineMetrics[], shaped: ShapedLine[]) {
  return shapedLinesByLine({ getLineMetrics: () => lines, getShapedLines: () => shaped })
}

test('matches ordered fractional baselines without scanning the remaining paragraph', () => {
  const count = 128
  let baselineReads = 0
  const lines = Array.from({ length: count }, (_, index) => {
    const baseline = 15.5 + index * 17.3
    return Object.defineProperty(metrics(index, baseline), 'baseline', {
      get() {
        baselineReads++
        return baseline
      }
    })
  })
  const shaped = Array.from({ length: count }, (_, index) => shape(15.62 + index * 17.3))

  expect(match(lines, shaped)).toEqual(shaped)
  expect(baselineReads).toBeLessThan(count * 9)
})

test('skips empty lines and claims equal baselines in order', () => {
  const lines = [metrics(0, 9, true), metrics(1, 15), metrics(2, 15), metrics(3, 25)]
  const shaped = [shape(14.9), shape(15.1), shape(25)]
  const matched = match(lines, shaped)

  expect(matched[0]).toBeUndefined()
  for (const [index, line] of shaped.entries()) expect(matched[index + 1]).toBe(line)
})

test('finds later closer baselines when the metrics are unordered', () => {
  const lines = [metrics(0, 10), metrics(1, 35), metrics(2, 13)]
  const shaped = shape(14)

  expect(match(lines, [shaped])[2]).toBe(shaped)
})
