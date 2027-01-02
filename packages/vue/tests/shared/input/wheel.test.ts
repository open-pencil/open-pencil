import { describe, expect, test } from 'bun:test'

import {
  createWheelSteps,
  isWheelZoom,
  PINCH_SCALE_EXPONENT,
  wheelPanDelta,
  type WheelInput,
  type WheelStep
} from '#vue/shared/input/wheel'

function wheelInput(
  deltaX: number,
  deltaY: number,
  options: { deltaMode?: number; shiftKey?: boolean } = {}
) {
  return {
    deltaX,
    deltaY,
    deltaMode: options.deltaMode ?? 0,
    shiftKey: options.shiftKey ?? false
  }
}

describe('wheel navigation', () => {
  test('preserves ordinary vertical and horizontal movement', () => {
    expect(wheelPanDelta(wheelInput(0, 24))).toEqual({ dx: 0, dy: 24 })
    expect(wheelPanDelta(wheelInput(18, 3))).toEqual({ dx: 18, dy: 3 })
  })

  test('converts a vertical Shift+wheel gesture to horizontal movement', () => {
    expect(wheelPanDelta(wheelInput(0, 24, { shiftKey: true }))).toEqual({ dx: 24, dy: 0 })
    expect(wheelPanDelta(wheelInput(2, -16, { shiftKey: true }))).toEqual({ dx: -16, dy: 0 })
  })

  test('keeps native horizontal Shift+trackpad movement horizontal', () => {
    expect(wheelPanDelta(wheelInput(20, 2, { shiftKey: true }))).toEqual({ dx: 20, dy: 2 })
    expect(wheelPanDelta(wheelInput(-12, 0, { shiftKey: true }))).toEqual({ dx: -12, dy: 0 })
  })

  test('normalizes line and page delta modes before axis mapping', () => {
    expect(wheelPanDelta(wheelInput(0, 2, { deltaMode: 1, shiftKey: true }))).toEqual({
      dx: 80,
      dy: 0
    })
    expect(wheelPanDelta(wheelInput(1, 0, { deltaMode: 2 }))).toEqual({ dx: 800, dy: 0 })
  })

  test('gives Ctrl and Meta zoom precedence independently of Shift', () => {
    expect(isWheelZoom({ ctrlKey: true, metaKey: false })).toBeTrue()
    expect(isWheelZoom({ ctrlKey: false, metaKey: true })).toBeTrue()
    expect(isWheelZoom({ ctrlKey: false, metaKey: false })).toBeFalse()
  })
})

function event(deltaY: number, options: Partial<WheelInput> = {}): WheelInput {
  return {
    deltaX: 0,
    deltaY,
    deltaMode: 0,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    timeStamp: 0,
    ...options
  }
}

function notch(timeStamp: number, options: Partial<WheelInput> = {}): WheelInput {
  return event(100, { wheelDeltaX: 0, wheelDeltaY: -120, timeStamp, ...options })
}

function panY(step: WheelStep): number {
  if (step.kind !== 'pan') throw new Error(`expected a pan, got ${step.kind}`)
  return step.dy
}

function zoomScale(step: WheelStep): number {
  if (step.kind !== 'zoom') throw new Error(`expected a zoom, got ${step.kind}`)
  return step.scale
}

describe('wheel steps', () => {
  test('pans twice the touchpad delta, at most 120 px along the movement', () => {
    const step = createWheelSteps('mac')
    expect(step(event(4))).toEqual({ kind: 'pan', dx: 0, dy: 8 })
    expect(step(event(400))).toEqual({ kind: 'pan', dx: 0, dy: 120 })
    const diagonal = step(event(100, { deltaX: 100 }))
    if (diagonal.kind !== 'pan') throw new Error('expected a pan')
    expect(diagonal.dx).toBeCloseTo(84.85, 2)
    expect(diagonal.dy).toBeCloseTo(84.85, 2)
  })

  test('zooms a Ctrl+wheel pinch by 2^(-deltaY / 50) on every platform', () => {
    expect(zoomScale(createWheelSteps('mac')(event(50, { ctrlKey: true })))).toBeCloseTo(0.5)
    expect(zoomScale(createWheelSteps('windows')(event(-4.5, { ctrlKey: true })))).toBeCloseTo(
      2 ** (4.5 / 50)
    )
  })

  test('zooms a Meta+wheel turn more gently and limits one event to 10x', () => {
    const step = createWheelSteps('mac')
    expect(zoomScale(step(event(10, { metaKey: true })))).toBeCloseTo(Math.exp(-0.05))
    expect(zoomScale(step(event(1000, { ctrlKey: true })))).toBeCloseTo(0.1)
  })

  test('scales each zoom by the zoom speed and still limits one event to 10x', () => {
    let speed = 0.25
    const step = createWheelSteps('other', () => speed)
    // A pinch with deltaY 20.5 zooms by 2^(-20.5 / 50) at full speed.
    expect(zoomScale(step(event(20.5, { ctrlKey: true })))).toBeCloseTo(2 ** (-0.25 * 0.41))
    expect(zoomScale(step(event(10, { metaKey: true })))).toBeCloseTo(Math.exp(-0.0125))
    speed = 2
    expect(zoomScale(step(event(-1000, { metaKey: true })))).toBeCloseTo(10)
  })

  test('leaves panning at the same rate whatever the zoom speed', () => {
    expect(createWheelSteps('mac', () => 0.25)(event(4))).toEqual({ kind: 'pan', dx: 0, dy: 8 })
  })

  test('moves 16 px per Windows wheel notch and speeds up when notches come within 50 ms', () => {
    const step = createWheelSteps('windows')
    expect(panY(step(notch(0)))).toBe(16)
    expect(panY(step(notch(30)))).toBe(40)
    expect(panY(step(notch(60)))).toBe(100)
    expect(panY(step(notch(90)))).toBe(120)
    expect(panY(step(notch(200)))).toBe(16)
  })

  test('restarts the notch step when the direction changes', () => {
    const step = createWheelSteps('windows')
    expect(panY(step(notch(0)))).toBe(16)
    expect(panY(step(notch(20, { deltaY: -100, wheelDeltaY: 120 })))).toBe(-16)
  })

  test('zooms a Ctrl+notch on Windows like a mouse wheel zoom', () => {
    const step = createWheelSteps('windows')
    expect(zoomScale(step(notch(0, { ctrlKey: true })))).toBeCloseTo(Math.exp(-0.04))
  })

  test.each([
    ['one line per notch in Windows settings', 100 / 3, -120],
    ['five lines per notch in Windows settings', 500 / 3, -120],
    ['a browser zoomed to 110%', 100 / 1.1, -109],
    ['a browser zoomed to 125%', 80, -96],
    ['a browser zoomed to 150%', 100 / 1.5, -80]
  ])('zooms a Ctrl+notch on Windows as gently with %s', (_, deltaY, wheelDeltaY) => {
    const step = createWheelSteps('windows')
    const scale = zoomScale(step(event(deltaY, { ctrlKey: true, wheelDeltaY })))
    expect(scale).toBeCloseTo(Math.exp((0.04 * wheelDeltaY) / 120))
  })

  test('zooms a high-resolution Windows wheel by the part of a notch each event turns', () => {
    const step = createWheelSteps('windows')
    const quarter = (timeStamp: number) =>
      zoomScale(step(event(25, { ctrlKey: true, wheelDeltaY: -30, timeStamp })))
    expect(quarter(0)).toBeCloseTo(Math.exp(-0.01))
    // Four quarters in quick succession speed up as much as one notch after another does.
    for (const time of [10, 20, 30]) quarter(time)
    expect(quarter(40)).toBeCloseTo(Math.exp(-0.025))
    // At full speed four quarters together reach the same zoom limit as one whole notch.
    for (let time = 50; time < 200; time += 10) quarter(time)
    expect(quarter(200)).toBeCloseTo(Math.exp(-0.2 / 4), 10)
  })

  test.each([50, 120])('matches slow Windows zoom at %i ms per notch for quarter turns', (ms) => {
    const whole = createWheelSteps('windows')
    const quarter = createWheelSteps('windows')
    for (let time = 0; time < 4 * ms; time += ms) {
      let scale = 1
      for (let part = 0; part < 4; part++) {
        const timeStamp = time + (part * ms) / 4
        scale *= zoomScale(quarter(event(25, { ctrlKey: true, wheelDeltaY: -30, timeStamp })))
      }
      expect(scale).toBeCloseTo(zoomScale(whole(notch(time, { ctrlKey: true }))), 10)
    }
  })

  test('keeps pinches on Windows on the pinch curve, however far one event zooms', () => {
    // A pinch reports wheelDelta 120 whatever its delta, so the two match no scroll setting.
    for (const [deltaY, wheelDeltaY] of [
      [0.8, -120],
      [4.5, -120],
      [31.7, -120],
      [58.3, -120],
      [142.0066375732422, -120],
      [4.5 / 1.5, -80]
    ]) {
      const step = createWheelSteps('windows')
      expect(zoomScale(step(event(deltaY, { ctrlKey: true, wheelDeltaY })))).toBeCloseTo(
        2 ** (-deltaY / 50)
      )
    }
  })

  test('pans a fast Windows wheel by whole notches, however small their wheelDelta', () => {
    const step = createWheelSteps('windows')
    for (const [timeStamp, distance] of [
      [0, 13.6],
      [20, 34],
      [40, 85]
    ]) {
      const pan = step(event(85, { wheelDeltaX: 0, wheelDeltaY: -102, timeStamp }))
      expect(pan.kind === 'pan' ? Math.abs(pan.dy) : null).toBeCloseTo(distance)
    }
  })

  test('tells a Windows notch from a pinch that zooms about as far', () => {
    const scale = (deltaY: number) =>
      zoomScale(createWheelSteps('windows')(event(deltaY, { ctrlKey: true, wheelDeltaY: -120 })))
    expect(scale(100 / 3)).toBeCloseTo(Math.exp(-0.04))
    for (const pinch of [33.3, 33.5]) expect(scale(pinch)).toBeCloseTo(2 ** (-pinch / 50))
  })

  test('uses the WebKitGTK tick rather than the pixel delta for Ctrl+wheel zoom', () => {
    const step = createWheelSteps('webkitgtk')
    const down = event(72.0999984741211, { ctrlKey: true, wheelDeltaY: -84 })
    const up = { ...down, deltaY: -down.deltaY, wheelDeltaY: 84, timeStamp: 20 }
    expect(zoomScale(step(down))).toBeCloseTo(0.9724, 4)
    expect(zoomScale(step(up))).toBeCloseTo(1.0284, 4)
    // A notch re-dispatched by a canvas overlay carries ticks derived from its pixel delta.
    expect(zoomScale(step({ ...up, wheelDeltaY: 72, timeStamp: 100 }))).toBeCloseTo(1.0243, 4)
  })

  test('keeps plain WebKitGTK wheel panning unchanged', () => {
    expect(panY(createWheelSteps('webkitgtk')(event(40, { wheelDeltaY: -120 })))).toBe(80)
  })

  test('zooms by wheelDelta notches for whole-pixel Ctrl+wheel events on Linux', () => {
    const step = createWheelSteps('other')
    // One notch in Chromium (120 px) and Firefox (138 px); a fast spin merged into one event.
    expect(zoomScale(step(event(120, { ctrlKey: true, wheelDeltaY: -120 })))).toBeCloseTo(
      Math.exp(-0.04)
    )
    const firefox = event(-138, { ctrlKey: true, wheelDeltaY: 120, timeStamp: 100 })
    expect(zoomScale(step(firefox))).toBeCloseTo(Math.exp(0.04))
    const spin = event(600, { ctrlKey: true, wheelDeltaY: -600, timeStamp: 200 })
    expect(zoomScale(step(spin))).toBeCloseTo(Math.exp(-0.2))
    const lines = event(3, { ctrlKey: true, deltaMode: 1, timeStamp: 300 })
    expect(zoomScale(step(lines))).toBeCloseTo(Math.exp(-0.04))
  })

  test('keeps pinches merged on a busy page on the pinch curve', () => {
    // A Chromium pinch is fractional and always reports wheelDelta 120, even merged to 142 px.
    for (const platform of ['mac', 'other'] as const) {
      const step = createWheelSteps(platform)
      const merged = event(142.0066375732422, { ctrlKey: true, wheelDeltaY: -120 })
      expect(zoomScale(step(merged))).toBeCloseTo(2 ** (-142.0066375732422 / 50))
    }
  })

  test('treats fractional Windows deltas and other platforms as touchpad movement', () => {
    expect(panY(createWheelSteps('windows')(event(4.5, { wheelDeltaY: -120 })))).toBe(9)
    expect(panY(createWheelSteps('mac')(notch(0)))).toBe(120)
  })

  test('keeps panning a bounded step through a long fast spin', () => {
    const step = createWheelSteps('windows')
    let last = 0
    for (let index = 0; index < 1000; index++) last = panY(step(notch(index * 10)))
    expect(last).toBe(120)
  })

  test('zooms a WebKit pinch as far as the same pinch zooms in Chromium', () => {
    // Chromium reports a pinch that doubles the finger spread as Ctrl+wheel with -100 ln 2.
    const chromium = zoomScale(createWheelSteps('mac')(event(-100 * Math.LN2, { ctrlKey: true })))
    expect(chromium).toBeCloseTo(2.61, 2)
    expect(2 ** PINCH_SCALE_EXPONENT).toBeCloseTo(chromium)
  })
})
