import { clamp } from 'es-toolkit'

import type { Size, Vector } from '@open-pencil/scene-graph/primitives'

import { COMMENT_PIN_SIZE } from '@/theme/comments'

const PIN_SPACING = COMMENT_PIN_SIZE + 8

/** Ring n fits 6n pins. Share the pins across rings in proportion to circumference. */
export function spreadPins(count: number, center: Vector, canvas: Size): Vector[] {
  let rings = 1
  while (3 * rings * (rings + 1) < count) rings++
  const desired = rings === 1 ? PIN_SPACING / (2 * Math.sin(Math.PI / count)) : rings * PIN_SPACING
  const available = Math.min(canvas.width, canvas.height) / 2
  const radius = Math.min(desired, Math.max(0, available - COMMENT_PIN_SIZE / 2))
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
