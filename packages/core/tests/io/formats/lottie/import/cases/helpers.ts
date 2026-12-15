/**
 * Small Lottie animations, each about one thing the import maps, written as files write them,
 * for the import tests to compare with Skottie.
 */

/** A property that keeps `k`. */
export const fixed = (k: unknown) => ({ a: 0, k })

/** A property that goes from `from` to `to` over the second, eased by `out` and `into`. */
export const moving = (
  from: unknown,
  to: unknown,
  out = { x: 0.4, y: 0 },
  into = { x: 0.2, y: 1 }
) => ({
  a: 1,
  k: [
    { t: 0, s: from, o: out, i: into },
    { t: 60, s: to }
  ]
})

/** A transform: anchor, position, scale, rotation, and opacity, with `fields` over the rest. */
export const transform = (fields: Record<string, unknown> = {}) => ({
  a: fixed([0, 0]),
  p: fixed([0, 0]),
  s: fixed([100, 100]),
  r: fixed(0),
  o: fixed(100),
  ...fields
})

/** A shape layer of a `w` × `h` box filled with `color`, centred on its own origin. */
export function boxLayer(
  ind: number,
  color: number[],
  ks: Record<string, unknown>,
  extra: Record<string, unknown> = {},
  [w, h] = [20, 14]
) {
  return {
    ty: 4,
    ind,
    ip: 0,
    op: 60,
    st: 0,
    nm: `Box ${ind}`,
    ks: transform(ks),
    ...extra,
    shapes: [
      {
        ty: 'gr',
        it: [
          { ty: 'rc', p: fixed([0, 0]), s: fixed([w, h]), r: fixed(0) },
          { ty: 'fl', c: fixed(color), o: fixed(100), r: 1 },
          { ty: 'tr', ...transform() }
        ]
      }
    ]
  }
}

/** A null layer, which only moves the layers that follow it. */
export const nullLayer = (
  ind: number,
  ks: Record<string, unknown>,
  extra: Record<string, unknown> = {}
) => ({
  ty: 3,
  ind,
  ip: 0,
  op: 60,
  st: 0,
  nm: `Null ${ind}`,
  ks: transform(ks),
  ...extra
})

/** A composition as a file holds it, as much of it as the cases write. */
export interface Composition {
  v: string
  fr: number
  ip: number
  op: number
  w: number
  h: number
  assets: unknown[]
  layers: unknown[]
}

/** A 160 × 120 composition a second long at 60 frames a second. */
export const composition = (layers: unknown[], assets: unknown[] = []): Composition => ({
  v: '5.7.0',
  fr: 60,
  ip: 0,
  op: 60,
  w: 160,
  h: 120,
  assets,
  layers
})

export const RED = [0.9, 0.2, 0.2]

/** A Lottie path through `v`, with each point's incoming and outgoing handles. */
export const bezier = (v: number[][], i: number[][], o: number[][], c: boolean) => ({ c, v, i, o })
export const BLUE = [0.2, 0.3, 0.9]
