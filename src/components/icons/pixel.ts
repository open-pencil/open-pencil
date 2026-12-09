import { maskIcon } from './mask'

/**
 * A pixel-art heart, the icon of a pixel document, as cells of a 7 by 7 grid; no icon set has one
 * drawn in square pixels.
 */
const HEART = ['.##.##.', '#..#..#', '#.....#', '#.....#', '.#...#.', '..#.#..', '...#...']

/**
 * One cell in lucide's 24px box, from a whole unit, so a tab's 12px icon on a 2x display draws
 * every cell on exact device pixels.
 */
const CELL = 3
const OFFSET = Math.floor((24 - HEART.length * CELL) / 2)

function cellsSVG(rows: string[]): string {
  const cells = rows.flatMap((row, y) =>
    row
      .split('')
      .flatMap((cell, x) =>
        cell === '#' ? [`M${OFFSET + x * CELL} ${OFFSET + y * CELL}h${CELL}v${CELL}h-${CELL}z`] : []
      )
  )
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" shape-rendering="crispEdges"><path d="${cells.join('')}"/></svg>`
}

export const PixelHeartIcon = maskIcon(cellsSVG(HEART))
