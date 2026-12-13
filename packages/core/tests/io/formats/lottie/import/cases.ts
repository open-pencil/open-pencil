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

const RED = [0.9, 0.2, 0.2]

/** A Lottie path through `v`, with each point's incoming and outgoing handles. */
const bezier = (v: number[][], i: number[][], o: number[][], c: boolean) => ({ c, v, i, o })
const BLUE = [0.2, 0.3, 0.9]

/** Layers that follow others: transforms passed down, opacity and in and out points not. */
export const PARENTING: Record<string, Composition> = {
  'a scaled parent': composition([
    boxLayer(2, RED, { p: fixed([30, 0]) }, { parent: 1 }),
    boxLayer(1, BLUE, { p: fixed([60, 60]), s: fixed([50, 50]) })
  ]),
  'a parent turned at rest about its anchor': composition([
    boxLayer(2, RED, { p: fixed([30, 0]) }, { parent: 1 }),
    boxLayer(1, BLUE, { p: fixed([80, 60]), a: fixed([20, 10]), r: fixed(30) })
  ]),
  'a parent that turns and scales': composition([
    boxLayer(2, RED, { p: fixed([30, 0]) }, { parent: 1 }),
    boxLayer(1, BLUE, { p: fixed([80, 60]), r: moving([0], [90]), s: moving([100, 100], [60, 60]) })
  ]),
  'a hidden null parented to a hidden solid': composition([
    boxLayer(3, RED, { p: fixed([130, 60]), a: fixed([70, 70]) }, { parent: 2 }),
    nullLayer(
      2,
      { p: fixed([130, 60]), a: fixed([60, 60]), r: fixed(-90), o: fixed(0) },
      { parent: 1 }
    ),
    {
      ty: 1,
      ind: 1,
      ip: 0,
      op: 60,
      st: 0,
      nm: 'Solid',
      sw: 120,
      sh: 120,
      sc: '#000000',
      ks: transform({
        p: fixed([80, 60]),
        a: fixed([60, 60]),
        s: fixed([36, 36]),
        r: fixed(-111),
        o: fixed(0)
      })
    }
  ]),
  'a parent listed above the layer that follows it': composition([
    boxLayer(1, BLUE, { p: fixed([80, 60]) }, {}, [60, 40]),
    boxLayer(2, RED, { p: fixed([10, 0]) }, { parent: 1 })
  ]),
  'a parent stretched unevenly around a turned child': composition([
    boxLayer(2, RED, { p: fixed([10, 5]), r: fixed(90) }, { parent: 1 }, [30, 10]),
    nullLayer(1, { p: fixed([80, 60]), s: fixed([200, 100]) })
  ]),
  'a follower listed apart from its parent, in a family all follow one layer': composition([
    nullLayer(1, { p: fixed([0, 0]) }),
    boxLayer(3, RED, { p: fixed([10, 0]) }, { parent: 4 }),
    boxLayer(2, [0.2, 0.8, 0.3], { p: fixed([80, 60]) }, { parent: 1 }, [60, 30]),
    boxLayer(4, BLUE, { p: fixed([70, 60]) }, { parent: 1 })
  ]),
  'followers stacked apart from their parent': composition([
    boxLayer(3, RED, { p: fixed([10, 0]) }, { parent: 1 }),
    boxLayer(2, [0.2, 0.8, 0.3], { p: fixed([70, 60]) }, {}, [60, 30]),
    boxLayer(1, BLUE, { p: moving([60, 60], [90, 60]) })
  ])
}

/** How a layer moves: easings, holds, curved paths, moving anchors, and in and out points. */
export const TIMING: Record<string, Composition> = {
  'a curved motion path': composition([
    boxLayer(1, BLUE, {
      p: {
        a: 1,
        k: [
          {
            t: 0,
            s: [20, 100],
            o: { x: 0.3, y: 0 },
            i: { x: 0.7, y: 1 },
            to: [0, -120],
            ti: [0, -120]
          },
          { t: 60, s: [140, 100] }
        ]
      }
    })
  ]),
  'a hold': composition([
    boxLayer(1, BLUE, {
      p: {
        a: 1,
        k: [
          { t: 0, s: [30, 60], h: 1 },
          { t: 30, s: [120, 60] }
        ]
      }
    })
  ]),
  'a moving anchor': composition([
    boxLayer(1, BLUE, { p: fixed([80, 60]), a: moving([0, 0], [30, 20]), r: fixed(20) })
  ]),
  'a layer that fades between its in and out points': composition([
    boxLayer(1, BLUE, { p: fixed([80, 60]), o: moving([100], [20]) }, { ip: 12, op: 48 })
  ]),
  'a layer that fades out as the composition ends': composition([
    boxLayer(1, BLUE, { p: fixed([80, 60]), o: moving([100], [0]) }, { ip: 12, op: 60 })
  ]),
  'a layer gone before the composition starts': composition([
    boxLayer(2, RED, { p: fixed([40, 60]) }, { ip: -30, op: 0 }),
    boxLayer(1, BLUE, { p: fixed([120, 60]) })
  ]),
  'a precomposition starting late': composition(
    [
      {
        ty: 0,
        ind: 1,
        ip: 0,
        op: 60,
        st: 15,
        nm: 'Comp',
        refId: 'inner',
        w: 160,
        h: 120,
        ks: transform()
      }
    ],
    [{ id: 'inner', layers: [boxLayer(1, RED, { p: moving([20, 60], [140, 60]) })] }]
  )
}

/** Shapes: rectangles and ellipses that change, trims, and strokes. */
export const SHAPES: Record<string, Composition> = {
  'a rectangle that grows and rounds': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'rc', p: fixed([0, 0]), s: moving([20, 20], [80, 40]), r: moving([0], [12]) },
            { ty: 'fl', c: fixed(BLUE), o: fixed(100), r: 1 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ]),
  'an ellipse that moves and grows': composition([
    {
      ...boxLayer(1, RED, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: moving([-30, 0], [30, 0]), s: moving([20, 20], [50, 30]) },
            { ty: 'fl', c: fixed(RED), o: fixed(100), r: 1 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ]),
  'a path that changes shape, eased': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sh',
              ks: moving(
                [
                  bezier(
                    [
                      [-40, 30],
                      [0, -40],
                      [40, 30]
                    ],
                    [
                      [0, 0],
                      [-30, 0],
                      [0, 0]
                    ],
                    [
                      [0, 0],
                      [30, 0],
                      [0, 0]
                    ],
                    true
                  )
                ],
                [
                  bezier(
                    [
                      [-30, 20],
                      [0, 10],
                      [50, 40]
                    ],
                    [
                      [0, 0],
                      [-10, -20],
                      [0, 0]
                    ],
                    [
                      [0, 0],
                      [10, 20],
                      [0, 0]
                    ],
                    true
                  )
                ]
              )
            },
            { ty: 'fl', c: fixed(BLUE), o: fixed(100), r: 1 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ]),
  'a rectangle that grows beside a path': composition([
    {
      ...boxLayer(1, RED, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'rc', p: fixed([-30, 0]), s: moving([10, 10], [30, 50]), r: fixed(0) },
            { ty: 'el', p: fixed([30, 0]), s: fixed([30, 30]) },
            { ty: 'fl', c: fixed(RED), o: fixed(100), r: 1 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ]),
  'a trim after the group it shortens': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sh',
              ks: fixed({
                c: false,
                v: [
                  [-50, 20],
                  [0, -30],
                  [50, 20]
                ],
                i: [
                  [0, 0],
                  [-20, 0],
                  [0, 0]
                ],
                o: [
                  [0, 0],
                  [20, 0],
                  [0, 0]
                ]
              })
            },
            { ty: 'st', c: fixed(BLUE), o: fixed(100), w: fixed(6), lc: 2, lj: 2 },
            { ty: 'tr', ...transform() }
          ]
        },
        { ty: 'tm', s: fixed(0), e: moving([10], [90]), o: fixed(0), m: 1 }
      ]
    }
  ]),
  'an ellipse that holds its place while it grows': composition([
    {
      ...boxLayer(1, RED, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'el',
              p: {
                a: 1,
                k: [
                  { t: 0, s: [-30, 0], h: 1 },
                  { t: 30, s: [30, 0] }
                ]
              },
              s: moving([20, 20], [50, 30])
            },
            { ty: 'fl', c: fixed(RED), o: fixed(100), r: 1 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ]),
  'a gradient that fades out along its length': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'rc', p: fixed([0, 0]), s: fixed([120, 60]), r: fixed(0) },
            {
              ty: 'gf',
              t: 1,
              s: fixed([-60, 0]),
              e: fixed([60, 0]),
              o: fixed(100),
              r: 1,
              g: { p: 2, k: fixed([0, 0.9, 0.2, 0.2, 1, 0.2, 0.3, 0.9, 0, 1, 1, 0]) }
            },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ]),
  'two strokes on one path, one of them growing': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: fixed([0, 0]), s: fixed([70, 70]) },
            { ty: 'st', c: fixed(RED), o: fixed(100), w: fixed(3), lc: 2, lj: 2 },
            { ty: 'st', c: fixed(BLUE), o: fixed(100), w: moving([4], [16]), lc: 2, lj: 2 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ]),
  'a stroke scaled with its group': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            { ty: 'el', p: fixed([0, 0]), s: fixed([30, 30]) },
            { ty: 'st', c: fixed(BLUE), o: fixed(100), w: fixed(3), lc: 1, lj: 1 },
            { ty: 'tr', ...transform({ s: fixed([200, 200]) }) }
          ]
        }
      ]
    }
  ]),
  'a moving group inside a still one that moves and fades it': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([60, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'gr',
              it: [
                { ty: 'rc', p: fixed([0, 0]), s: fixed([30, 16]), r: fixed(0) },
                { ty: 'fl', c: fixed(RED), o: fixed(100), r: 1 },
                { ty: 'tr', ...transform({ r: moving([0], [90]) }) }
              ]
            },
            { ty: 'tr', ...transform({ p: fixed([40, 0]), o: fixed(50) }) }
          ]
        }
      ]
    }
  ]),
  'paths in a moving group painted by the group around it': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'gr',
              it: [
                { ty: 'rc', p: fixed([0, 0]), s: fixed([30, 16]), r: fixed(0) },
                { ty: 'tr', ...transform({ r: moving([0], [90]) }) }
              ]
            },
            { ty: 'fl', c: fixed(BLUE), o: fixed(100), r: 1 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ]),
  'a star that turns about its centre': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([80, 60]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sr',
              sy: 1,
              pt: fixed(5),
              p: fixed([0, 0]),
              r: moving([0], [144]),
              or: fixed(40),
              ir: fixed(18),
              os: fixed(0),
              is: fixed(0)
            },
            { ty: 'fl', c: fixed(BLUE), o: fixed(100), r: 1 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ])
}
