import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import { GeometryCommand, readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import type { Color } from '@open-pencil/scene-graph/primitives'

export interface PixsoLayer {
  id: string
  parent: string | undefined
  position: string
  kind: string
  raw: RuntimeMessage
  authoredText?: RuntimeMessage
}

// RuntimeMessage describes present values, but a sparse wire record can omit a field.
export function fieldValue(row: RuntimeMessage, key: string): RuntimeValue | undefined {
  return row[key]
}

export function record(value: RuntimeValue | undefined): RuntimeMessage | undefined {
  return value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !(value instanceof Uint8Array)
    ? value
    : undefined
}

export function list(value: RuntimeValue | undefined): RuntimeValue[] {
  return Array.isArray(value) ? value : []
}

export function number(value: RuntimeValue | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export function string(value: RuntimeValue | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function guid(value: RuntimeValue | undefined): string | undefined {
  const entry = record(value)
  const session = number(entry?.sessionID),
    local = number(entry?.localID)
  if (
    session === undefined ||
    local === undefined ||
    !Number.isInteger(session) ||
    !Number.isInteger(local) ||
    session < 0 ||
    local < 0
  )
    return undefined
  return guidToString({ sessionID: session, localID: local })
}

export function color(value: RuntimeValue | undefined): Color | undefined {
  const c = record(value)
  const r = number(c?.r),
    g = number(c?.g),
    b = number(c?.b),
    a = number(c?.a)
  if (
    r === undefined ||
    g === undefined ||
    b === undefined ||
    a === undefined ||
    [r, g, b, a].some((v) => v < 0 || v > 255)
  )
    return undefined
  return { r: r / 255, g: g / 255, b: b / 255, a: a / 255 }
}

export function clipsChildren(raw: RuntimeMessage): boolean {
  // Paired exports omit false on clipping frames and symbols but not on instances.
  const defaultClip = raw.type === 'FRAME' || raw.type === 'SYMBOL'
  return (
    raw.frameMaskDisabled === false || (!Object.hasOwn(raw, 'frameMaskDisabled') && defaultClip)
  )
}

export function validPath(bytes: Uint8Array, requireClosed = false): boolean {
  const path = { consumed: 0, valid: true, open: false }
  readGeometryBlob(bytes, (command, coords, offset) => {
    path.consumed = offset + coords.length * 4
    path.valid &&= coords.every(Number.isFinite)
    if (requireClosed) {
      if (command === GeometryCommand.MOVE) path.valid &&= !path.open
      else path.valid &&= path.open
      path.open = command !== GeometryCommand.CLOSE
    }
  })
  return bytes.length > 0 && path.consumed === bytes.length && path.valid && !path.open
}

export function blob(
  blobs: readonly RuntimeValue[],
  index: RuntimeValue | undefined
): Uint8Array | undefined {
  const value = typeof index === 'number' ? record(blobs[index])?.bytes : undefined
  return value instanceof Uint8Array ? value : undefined
}
