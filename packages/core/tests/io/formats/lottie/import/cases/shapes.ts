import {
  bezier,
  BLUE,
  boxLayer,
  composition,
  type Composition,
  fixed,
  moving,
  RED,
  transform
} from './helpers'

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
  ]),
  'an ellipse that moves along a curve': composition([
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
                  {
                    t: 0,
                    s: [-50, 20],
                    o: { x: 0.4, y: 0 },
                    i: { x: 0.6, y: 1 },
                    to: [0, -80],
                    ti: [0, -80]
                  },
                  { t: 60, s: [50, 20] }
                ]
              },
              s: fixed([20, 20])
            },
            { ty: 'fl', c: fixed(RED), o: fixed(100), r: 1 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ]),
  'an open path whose two ends start at one place': composition([
    {
      ...boxLayer(1, BLUE, { p: fixed([60, 40]) }),
      shapes: [
        {
          ty: 'gr',
          it: [
            {
              ty: 'sh',
              ks: {
                a: 1,
                k: [
                  {
                    t: 0,
                    s: [
                      {
                        c: false,
                        v: [
                          [0, 0],
                          [40, 0],
                          [0, 0]
                        ],
                        i: [
                          [0, 0],
                          [0, 0],
                          [0, 0]
                        ],
                        o: [
                          [0, 0],
                          [0, 0],
                          [0, 0]
                        ]
                      }
                    ],
                    o: { x: 0.4, y: 0 },
                    i: { x: 0.6, y: 1 }
                  },
                  {
                    t: 60,
                    s: [
                      {
                        c: false,
                        v: [
                          [0, 0],
                          [40, 0],
                          [0, 40]
                        ],
                        i: [
                          [0, 0],
                          [0, 0],
                          [0, 0]
                        ],
                        o: [
                          [0, 0],
                          [0, 0],
                          [0, 0]
                        ]
                      }
                    ]
                  }
                ]
              }
            },
            { ty: 'st', c: fixed(BLUE), o: fixed(100), w: fixed(4), lc: 2, lj: 2 },
            { ty: 'tr', ...transform() }
          ]
        }
      ]
    }
  ])
}
