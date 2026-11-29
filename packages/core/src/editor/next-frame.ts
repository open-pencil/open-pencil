/** How long a frame lasts where the host draws none of its own, as a headless one: 60 a second. */
const FALLBACK_FRAME_MS = 16

/** Runs `callback` before the next frame, or soon where there are no frames. */
export function nextFrame(callback: () => void): () => void {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(callback)
    return () => cancelAnimationFrame(id)
  }
  const id = setTimeout(callback, FALLBACK_FRAME_MS)
  return () => clearTimeout(id)
}
