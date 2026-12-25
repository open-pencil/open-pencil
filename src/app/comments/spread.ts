import { clamp } from 'es-toolkit'

import type { Size, Vector } from '@open-pencil/scene-graph/primitives'

import { COMMENT_PIN_SIZE } from '@/theme/comments'

const PIN_SPACING = COMMENT_PIN_SIZE + 8

/** When rings would hide pins, stagger rows along the longer side of the canvas. */
function spreadRows(count: number, center: Vector, { width, height }: Size): Vector[] {
  if (height > width) {
    return spreadRows(count, { x: center.y, y: center.x }, { width: height, height: width }).map(
      ({ x, y }) => ({ x: y, y: x })
    )
  }
  const rows = height < 2 * COMMENT_PIN_SIZE ? 1 : Math.ceil(Math.sqrt((count * height) / width))
  const columns = Math.ceil(count / rows)
  const span = columns - 1 + (rows > 1 ? 0.5 : 0)
  const dx = Math.min(PIN_SPACING, (width - COMMENT_PIN_SIZE) / span)
  const dy = rows === 1 ? 0 : Math.min(PIN_SPACING, (height - COMMENT_PIN_SIZE) / (rows - 1))
  const half = COMMENT_PIN_SIZE / 2
  const left = clamp(center.x - (span * dx) / 2, half, width - half - span * dx)
  const top = clamp(center.y - ((rows - 1) * dy) / 2, half, height - half - (rows - 1) * dy)
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns)
    return { x: left + ((i % columns) + (row % 2) / 2) * dx, y: top + row * dy }
  })
}

/** Ring n fits 6n pins. Share the pins across rings in proportion to circumference. */
export function spreadPins(count: number, center: Vector, canvas: Size): Vector[] {
  let rings = 1
  while (3 * rings * (rings + 1) < count) rings++
  const desired = rings === 1 ? PIN_SPACING / (2 * Math.sin(Math.PI / count)) : rings * PIN_SPACING
  const available = Math.min(canvas.width, canvas.height) / 2
  const radius = Math.min(desired, Math.max(0, available - COMMENT_PIN_SIZE / 2))
  if (available >= COMMENT_PIN_SIZE / 2 && radius < Math.min(desired, rings * COMMENT_PIN_SIZE)) {
    return spreadRows(count, center, canvas)
  }
  const margin = Math.min(available, radius + COMMENT_PIN_SIZE / 2)
  const cx = clamp(center.x, margin, canvas.width - margin)
  const cy = clamp(center.y, margin, canvas.height - margin)
  const points: Vector[] = []
  for (let ring = 1; ring <= rings; ring++) {
    const end = Math.round((count * ring * (ring + 1)) / (rings * (rings + 1)))
    const distance = (radius * ring) / rings
    const length = end - points.length
    for (let i = 0; i < length; i++) {
      const angle = (2 * Math.PI * i) / length
      points.push({ x: cx + Math.sin(angle) * distance, y: cy - Math.cos(angle) * distance })
    }
  }
  return points
}
