import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'
import { decodeRGBAPNG, encodeRGBAPNG } from '@open-pencil/sprite'

/** A pixel's color, red, green, blue, and alpha, 0–255 each. */
export type PixelColor = readonly [number, number, number, number]

export const CLEAR: PixelColor = [0, 0, 0, 0]

/**
 * One layer's pixels spread over the whole sprite, which a tool draws into: a cel is placed
 * where it sits, and only what is not clear is kept when the drawing becomes a cel again.
 */
export class PixelCanvas {
  readonly pixels: Uint8Array

  constructor(
    readonly width: number,
    readonly height: number
  ) {
    this.pixels = new Uint8Array(width * height * 4)
  }

  /** A canvas holding the cel `png`, placed at `at`; what lies past the canvas is cut off. */
  static fromCel(width: number, height: number, png: Uint8Array | null, at: Vector): PixelCanvas {
    const canvas = new PixelCanvas(width, height)
    if (!png) return canvas
    const cel = decodeRGBAPNG(png)
    for (let y = 0; y < cel.height; y++) {
      for (let x = 0; x < cel.width; x++) {
        const from = (y * cel.width + x) * 4
        canvas.set(at.x + x, at.y + y, [
          cel.pixels[from] ?? 0,
          cel.pixels[from + 1] ?? 0,
          cel.pixels[from + 2] ?? 0,
          cel.pixels[from + 3] ?? 0
        ])
      }
    }
    return canvas
  }

  contains(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height
  }

  get(x: number, y: number): PixelColor {
    if (!this.contains(x, y)) return CLEAR
    const at = (y * this.width + x) * 4
    const { pixels } = this
    return [pixels[at] ?? 0, pixels[at + 1] ?? 0, pixels[at + 2] ?? 0, pixels[at + 3] ?? 0]
  }

  set(x: number, y: number, color: PixelColor): void {
    if (!this.contains(x, y)) return
    this.pixels.set(color, (y * this.width + x) * 4)
  }

  /** Sets every pixel on the line from `from` to `to`, both ends included, as Bresenham steps. */
  line(from: Vector, to: Vector, color: PixelColor): void {
    let { x, y } = from
    const dx = Math.abs(to.x - x)
    const dy = -Math.abs(to.y - y)
    const stepX = x < to.x ? 1 : -1
    const stepY = y < to.y ? 1 : -1
    let error = dx + dy
    for (;;) {
      this.set(x, y, color)
      if (x === to.x && y === to.y) return
      const doubled = 2 * error
      if (doubled >= dy) {
        error += dy
        x += stepX
      }
      if (doubled <= dx) {
        error += dx
        y += stepY
      }
    }
  }

  /**
   * Fills the pixels of one color that touch `start` side by side with `color`, as a bucket fills.
   * Returns whether any pixel changed.
   */
  fill(start: Vector, color: PixelColor): boolean {
    const area = this.fillArea(start, color)
    if (!area) return false
    for (let index = 0; index < area.length; index++) {
      if (area[index]) this.pixels.set(color, index * 4)
    }
    return true
  }

  /**
   * The pixels `fill` would set, one byte each in rows, 1 for a pixel it sets: those of the start
   * pixel's color joined to it by their sides. Null when the fill would change nothing, outside
   * the canvas or on a pixel of `color` already.
   */
  fillArea(start: Vector, color: PixelColor): Uint8Array | null {
    if (!this.contains(start.x, start.y)) return null
    const target = this.get(start.x, start.y)
    if (target.every((channel, index) => channel === color[index])) return null
    const area = new Uint8Array(this.width * this.height)
    const matches = (x: number, y: number) =>
      this.contains(x, y) &&
      area[y * this.width + x] === 0 &&
      this.get(x, y).every((channel, index) => channel === target[index])
    const pending: Vector[] = [start]
    for (let point = pending.pop(); point; point = pending.pop()) {
      if (!matches(point.x, point.y)) continue
      area[point.y * this.width + point.x] = 1
      pending.push(
        { x: point.x + 1, y: point.y },
        { x: point.x - 1, y: point.y },
        { x: point.x, y: point.y + 1 },
        { x: point.x, y: point.y - 1 }
      )
    }
    return area
  }

  /** The smallest rectangle holding every pixel that is not clear, or null when all are. */
  bounds(): Rect | null {
    let minX = this.width
    let minY = this.height
    let maxX = -1
    let maxY = -1
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if ((this.pixels[(y * this.width + x) * 4 + 3] ?? 0) === 0) continue
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
    }
    if (maxX < 0) return null
    return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
  }

  /** The pixels inside `bounds` as the PNG a cel keeps. */
  crop(bounds: Rect): Uint8Array {
    const pixels = new Uint8Array(bounds.width * bounds.height * 4)
    for (let y = 0; y < bounds.height; y++) {
      const from = ((bounds.y + y) * this.width + bounds.x) * 4
      pixels.set(this.pixels.subarray(from, from + bounds.width * 4), y * bounds.width * 4)
    }
    return encodeRGBAPNG({ width: bounds.width, height: bounds.height, pixels })
  }
}
