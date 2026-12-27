import { randomIndex } from '@open-pencil/std/random'

/** Short, distinct names that are easy to say: "ask Fern to align the cards". */
const CALLSIGNS = [
  'Fern',
  'Orbit',
  'Pixel',
  'Juniper',
  'Comet',
  'Maple',
  'Nova',
  'Pebble',
  'Quill',
  'Sable',
  'Tango',
  'Willow',
  'Echo',
  'Indigo',
  'Kite',
  'Lumen',
  'Mosaic',
  'Nimbus',
  'Opal',
  'Pico',
  'Rune',
  'Sorrel',
  'Tidal',
  'Vesper',
  'Wren',
  'Zephyr',
  'Atlas',
  'Basil',
  'Cinder',
  'Dune',
  'Ember',
  'Flint'
] as const

/** A callsign not in `taken`, picked at random so peers rarely choose the same one. */
export function pickCallsign(taken: ReadonlySet<string>): string {
  const free = CALLSIGNS.filter((name) => !taken.has(name))
  if (free.length > 0) return free[randomIndex(free.length)] ?? CALLSIGNS[0]
  // Every callsign is taken: number the first one.
  return numberedName(CALLSIGNS[0], taken, Infinity)
}

/**
 * `name` if it is not in `taken`, or else numbered to be: "Reviewer 2". The name gives way to its
 * number, so the result is never longer than `maxLength`.
 */
export function numberedName(name: string, taken: ReadonlySet<string>, maxLength: number): string {
  if (!taken.has(name)) return name
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`
    const numbered = `${name.slice(0, maxLength - suffix.length).trimEnd()}${suffix}`
    if (!taken.has(numbered)) return numbered
  }
}
