import { useEventListener } from '@vueuse/core'
import type { Ref } from 'vue'

import type { Editor } from '@open-pencil/core'
import { IS_WEBKITGTK } from '@open-pencil/core/constants'
import { emitNavigationTrace } from '@open-pencil/core/profiler'

import { useNavigationSettle } from '#vue/shared/input/navigation-settle'
import { createRafScheduler } from '#vue/shared/input/raf-scheduler'

const WHEEL_DELTA_LINE = 1
const WHEEL_DELTA_PAGE = 2

/*
 * Wheel navigation follows Figma's, measured in Figma 126 with real trackpad recordings and its
 * own wheel handler. Every event pans twice its delta, at most 120 px. Ctrl+wheel, which is how
 * Chromium reports a touchpad pinch (deltaY = -100 ln scale), zooms by 2^(-deltaY / 50); a
 * mouse wheel zoom (Meta+wheel, or Ctrl with a wheel notch) zooms by e^(-0.005 deltaY).
 */
const PAN_SCALE = 2
const MAX_PAN_PER_EVENT = 120
const PINCH_ZOOM_PER_DELTA = Math.LN2 / 50
const WHEEL_ZOOM_PER_DELTA = 0.005
const MAX_ZOOM_STEP = Math.log(10)

/*
 * One wheel tick is 120 legacy wheelDelta units. Figma moves 8 units per notch and
 * multiplies the step by 2.5 for each notch that follows within 50 ms in the same direction, up
 * to 120 units, or 40 while zooming, so a slow turn moves 16 px and a fast spin speeds up.
 */
const WHEEL_NOTCH = 120
const MIN_WHEEL_NOTCH = 99
const NOTCH_STEP = 8
const NOTCH_ACCELERATION = 2.5
const NOTCH_ACCELERATION_WINDOW_MS = 50
const MAX_NOTCH_PAN = 120
const MAX_NOTCH_ZOOM = 40
/** Chromium on Windows scrolls 100 px for the default three lines per notch. */
const WINDOWS_PIXELS_PER_LINE = 100 / 3
/** Float error left in a wheelDelta worked out from a pixel delta. */
const WHEEL_DELTA_EPSILON = 0.01

/**
 * Chromium encodes a pinch as Ctrl+wheel with deltaY = -100 ln(scale), while WebKit reports the
 * gesture's scale. Raising the scale to this power zooms a WebKit pinch as far as the same pinch
 * zooms in Chromium.
 */
export const PINCH_SCALE_EXPONENT = 100 * PINCH_ZOOM_PER_DELTA

type WheelAccum = {
  deltaX: number
  deltaY: number
  zoomScale: number
  zoomCenterX: number
  zoomCenterY: number
  hasZoom: boolean
}

type WheelPanInput = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>
type WheelModifierInput = Pick<WheelEvent, 'ctrlKey' | 'metaKey'>

/** The wheel event fields navigation reads, including the engines' legacy notch fields. */
export type WheelInput = WheelPanInput &
  WheelModifierInput &
  Pick<WheelEvent, 'timeStamp'> & { wheelDeltaX?: number; wheelDeltaY?: number }

export type WheelPanDelta = { dx: number; dy: number }
export type WheelPlatform = 'mac' | 'windows' | 'webkitgtk' | 'other'
export type WheelStep = { kind: 'pan'; dx: number; dy: number } | { kind: 'zoom'; scale: number }

export function currentWheelPlatform(): WheelPlatform {
  if (typeof navigator === 'undefined') return 'other'
  if (/Mac|iPhone|iPad|iPod/.test(navigator.platform)) return 'mac'
  if (/Win/.test(navigator.platform)) return 'windows'
  if (IS_WEBKITGTK) return 'webkitgtk'
  return 'other'
}

function normalizedWheelDelta(event: WheelPanInput): WheelPanDelta {
  let { deltaX, deltaY } = event
  if (event.deltaMode === WHEEL_DELTA_LINE) {
    deltaX *= 40
    deltaY *= 40
  } else if (event.deltaMode === WHEEL_DELTA_PAGE) {
    deltaX *= 800
    deltaY *= 800
  }
  return { dx: deltaX, dy: deltaY }
}

export function isWheelZoom(event: WheelModifierInput): boolean {
  return event.ctrlKey || event.metaKey
}

function shiftToHorizontal(delta: WheelPanDelta, shiftKey: boolean): WheelPanDelta {
  if (!shiftKey || Math.abs(delta.dx) >= Math.abs(delta.dy)) return delta
  return { dx: delta.dy, dy: 0 }
}

export function wheelPanDelta(event: WheelPanInput): WheelPanDelta {
  return shiftToHorizontal(normalizedWheelDelta(event), event.shiftKey)
}

function capLength(delta: WheelPanDelta, max: number): WheelPanDelta {
  const length = Math.hypot(delta.dx, delta.dy)
  if (length <= max) return delta
  return { dx: (delta.dx * max) / length, dy: (delta.dy * max) / length }
}

/** Whole wheel notches in deltaY's direction, when this Windows event is a mouse wheel notch. */
function windowsNotches(event: WheelInput): WheelPanDelta | null {
  if (!Number.isInteger(event.deltaX) || !Number.isInteger(event.deltaY)) return null
  const notches =
    event.wheelDeltaX !== undefined && event.wheelDeltaY !== undefined
      ? { dx: -event.wheelDeltaX, dy: -event.wheelDeltaY }
      : normalizedWheelDelta(event)
  if (Math.abs(notches.dx) < MIN_WHEEL_NOTCH && Math.abs(notches.dy) < MIN_WHEEL_NOTCH) return null
  return { dx: notches.dx / WHEEL_NOTCH, dy: notches.dy / WHEEL_NOTCH }
}

/**
 * The notches a Ctrl+wheel event turned on Windows, whole or not, or null for a touchpad pinch.
 * Chromium scrolls each notch by the whole number of lines set in Windows and divides both the
 * pixel delta and wheelDelta by the browser's zoom, dropping wheelDelta's fraction. So a mouse
 * wheel's two deltas always agree on a number of lines, whatever the zoom, the setting, or the
 * part of a notch a high-resolution wheel reports.
 *
 * A pinch reports one notch whatever its delta, so one whose delta falls on a number of lines
 * reads as a notch: nothing in the event tells them apart. A wheelDelta of exactly one notch almost
 * always lost no fraction, so there only an exact number of lines counts, and the rare part of a
 * notch that a zoomed browser cuts down to one zooms as a pinch. In a zoomed browser the lost
 * fraction leaves about 0.3 px per line, above each number of lines, where a pinch reads as one.
 */
function windowsZoomNotches(event: WheelInput): WheelPanDelta | null {
  const whole = windowsNotches(event)
  if (whole) return whole
  const wheelDelta = Math.abs(event.wheelDeltaY ?? 0)
  if (event.deltaMode !== 0 || wheelDelta === 0) return null
  const oneLine = (Math.abs(event.deltaY) / WINDOWS_PIXELS_PER_LINE) * WHEEL_NOTCH
  const lines = Math.max(1, Math.round(oneLine / wheelDelta))
  const dropped = oneLine / lines - wheelDelta
  const mostDropped = wheelDelta === WHEEL_NOTCH ? WHEEL_DELTA_EPSILON : 1
  if (dropped < -WHEEL_DELTA_EPSILON || dropped >= mostDropped) return null
  return { dx: 0, dy: (Math.sign(event.deltaY) * wheelDelta) / WHEEL_NOTCH }
}

/** WebKitGTK exposes wheel ticks separately from pixel distance, including fractional ticks. */
function webkitGtkNotches(event: WheelInput): WheelPanDelta | null {
  const x = event.wheelDeltaX ?? 0
  const y = event.wheelDeltaY ?? 0
  if (!x && !y) return null
  return { dx: -x / WHEEL_NOTCH, dy: -y / WHEEL_NOTCH }
}

/**
 * Chromium and Firefox on Linux report a Ctrl+wheel notch as whole pixels or lines and count it
 * in wheelDelta, 120 per notch. A Chromium pinch is never a whole number of pixels, even when a
 * busy page merges its updates into one large event.
 */
function ctrlWheelNotches(event: WheelInput): WheelPanDelta | null {
  const lines = event.deltaMode === WHEEL_DELTA_LINE || event.deltaMode === WHEEL_DELTA_PAGE
  if (!lines && (!Number.isInteger(event.deltaX) || !Number.isInteger(event.deltaY))) return null
  const x = event.wheelDeltaX ?? 0
  const y = event.wheelDeltaY ?? 0
  if (x || y) return { dx: -x / WHEEL_NOTCH, dy: -y / WHEEL_NOTCH }
  return { dx: Math.sign(event.deltaX), dy: Math.sign(event.deltaY) }
}

function zoomStep(delta: number, perDelta: number): WheelStep {
  const exponent = Math.max(-MAX_ZOOM_STEP, Math.min(MAX_ZOOM_STEP, -delta * perDelta))
  return { kind: 'zoom', scale: Math.exp(exponent) }
}

/**
 * Turns wheel events into pan and zoom steps. It keeps the last mouse wheel notch so a fast spin
 * accelerates, so each canvas uses its own. `zoomSpeed` multiplies how far each event zooms.
 */
export function createWheelSteps(
  platform: WheelPlatform = currentWheelPlatform(),
  zoomSpeed: () => number = () => 1
) {
  let lastNotch = { time: Number.NEGATIVE_INFINITY, signX: 0, signY: 0, step: 0 }

  function notchStep(event: WheelInput, notches: WheelPanDelta, zoom: boolean): WheelPanDelta {
    const time = event.timeStamp
    const signX = Math.sign(notches.dx)
    const signY = Math.sign(notches.dy)
    // A quarter notch gets a quarter of both the acceleration window and the zoom limit.
    const inParts = platform === 'windows' && event.ctrlKey
    const turned = inParts ? Math.min(1, Math.hypot(notches.dx, notches.dy)) : 1
    const accelerates =
      time - lastNotch.time < NOTCH_ACCELERATION_WINDOW_MS * turned &&
      signX === lastNotch.signX &&
      signY === lastNotch.signY
    // The step stops growing at the largest movement, so a long fast spin cannot overflow it.
    const step = accelerates
      ? Math.min(lastNotch.step * NOTCH_ACCELERATION ** turned, MAX_NOTCH_PAN)
      : NOTCH_STEP
    lastNotch = { time, signX, signY, step }
    return capLength(
      { dx: notches.dx * step, dy: notches.dy * step },
      zoom ? MAX_NOTCH_ZOOM * turned : MAX_NOTCH_PAN
    )
  }

  return function wheelStep(event: WheelInput): WheelStep {
    const zoom = isWheelZoom(event)
    let notches: WheelPanDelta | null = null
    if (platform === 'windows')
      notches = event.ctrlKey ? windowsZoomNotches(event) : windowsNotches(event)
    else if (platform === 'webkitgtk' && zoom) notches = webkitGtkNotches(event)
    else if (platform === 'other' && event.ctrlKey) notches = ctrlWheelNotches(event)
    const delta = notches ? notchStep(event, notches, zoom) : normalizedWheelDelta(event)

    if (zoom) {
      const perDelta = event.ctrlKey && !notches ? PINCH_ZOOM_PER_DELTA : WHEEL_ZOOM_PER_DELTA
      return zoomStep(delta.dy, perDelta * zoomSpeed())
    }

    const pan = shiftToHorizontal(delta, event.shiftKey)
    const { dx, dy } = capLength(
      { dx: pan.dx * PAN_SCALE, dy: pan.dy * PAN_SCALE },
      MAX_PAN_PER_EVENT
    )
    return { kind: 'pan', dx, dy }
  }
}

/**
 * Wheel and pinch zoom on the canvas. `zoomSpeed` scales how far each event zooms: 1 keeps
 * Figma's rate, 0.5 zooms half as far.
 */
export function setupWheelPanZoom(
  canvasRef: Ref<HTMLCanvasElement | null>,
  editor: Editor,
  zoomSpeed: () => number = () => 1
) {
  const wheelAccum: WheelAccum = {
    deltaX: 0,
    deltaY: 0,
    zoomScale: 1,
    zoomCenterX: 0,
    zoomCenterY: 0,
    hasZoom: false
  }

  const wheelStep = createWheelSteps(currentWheelPlatform(), zoomSpeed)
  const { navigate, scheduleSettle } = useNavigationSettle(editor)

  function flushWheel() {
    emitNavigationTrace('wheel:flush', {
      deltaX: wheelAccum.deltaX,
      deltaY: wheelAccum.deltaY,
      zoomScale: wheelAccum.zoomScale,
      zoom: wheelAccum.hasZoom
    })
    editor.setHoveredNode(null)
    if (wheelAccum.hasZoom) {
      editor.setZoomAroundPoint(
        editor.state.zoom * wheelAccum.zoomScale,
        wheelAccum.zoomCenterX,
        wheelAccum.zoomCenterY
      )
    } else {
      editor.pan(wheelAccum.deltaX, wheelAccum.deltaY)
    }
    wheelAccum.deltaX = 0
    wheelAccum.deltaY = 0
    wheelAccum.zoomScale = 1
    wheelAccum.hasZoom = false
    scheduleSettle()
  }

  const wheelScheduler = createRafScheduler(flushWheel)

  function onWheel(event: WheelEvent) {
    const canvas = canvasRef.value
    if (!canvas) return

    emitNavigationTrace('wheel:received', {
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaMode: event.deltaMode,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      clientX: event.clientX,
      clientY: event.clientY,
      trusted: event.isTrusted
    })

    const step = wheelStep(event)
    navigate(step.kind, performance.now())

    if (step.kind === 'zoom') {
      const rect = canvas.getBoundingClientRect()
      wheelAccum.zoomCenterX = event.clientX - rect.left
      wheelAccum.zoomCenterY = event.clientY - rect.top
      wheelAccum.zoomScale *= step.scale
      wheelAccum.hasZoom = true
    } else {
      wheelAccum.deltaX -= step.dx
      wheelAccum.deltaY -= step.dy
    }
    wheelScheduler.schedule()
  }

  useEventListener(
    canvasRef,
    'wheel',
    (event) => {
      event.preventDefault()
      onWheel(event)
    },
    { passive: false }
  )
}
