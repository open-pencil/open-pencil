/** Bytes an object, array, or string takes before what it holds, and each slot of one. */
const HEADER_BYTES = 32
const SLOT_BYTES = 8

/**
 * Roughly how many bytes of memory `value` keeps, for plain data such as an undo change: an
 * estimate that follows how much it holds, not a measurement of the JavaScript heap.
 */
export function retainedSize(value: unknown): number {
  if (typeof value === 'string') return HEADER_BYTES + value.length
  if (typeof value !== 'object' || value === null) return 0
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return HEADER_BYTES + value.byteLength
  }
  let size = HEADER_BYTES
  if (Array.isArray(value) || value instanceof Set) {
    for (const item of value) size += SLOT_BYTES + retainedSize(item)
  } else if (value instanceof Map) {
    for (const [key, item] of value) size += 2 * SLOT_BYTES + retainedSize(key) + retainedSize(item)
  } else {
    // Keys are shared between objects, so only their slots count.
    for (const item of Object.values(value)) size += SLOT_BYTES + retainedSize(item)
  }
  return size
}
