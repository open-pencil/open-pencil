import { describe, expect, test } from 'bun:test'

import type { VectorNetwork } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { bendClickHandles } from '#core/vector/bend-click'

const zero = { x: 0, y: 0 }
type Point = [number, number]

/** An open path through `points`, with `handles[i]` as segment i's [start, end] tangents. */
function path(points: Point[], handles: [Point, Point][] = []): VectorNetwork {
  const v = ([x, y]: Point): Vector => ({ x, y })
  return {
    vertices: points.map(v),
    segments: points.slice(1).map((_, i) => ({
      start: i,
      end: i + 1,
      tangentStart: handles[i] ? v(handles[i][0]) : zero,
      tangentEnd: handles[i] ? v(handles[i][1]) : zero
    })),
    regions: []
  }
}

/** The handles a click on `vertex` leaves, as segment i's [start, end] tangents to 3 places. */
function click(network: VectorNetwork, vertex: number) {
  const result = bendClickHandles(network, vertex)
  if (!result) return null
  const segments = structuredClone(network.segments)
  for (const h of result.handles) segments[h.segmentIndex][h.tangentField] = h.tangent
  const round = ({ x, y }: Vector) => [
    Math.round(x * 1000) / 1000 + 0,
    Math.round(y * 1000) / 1000 + 0
  ]
  return {
    segments: segments.map((s) => [round(s.tangentStart), round(s.tangentEnd)]),
    mirroring: result.mirroring
  }
}

// Figma desktop, a Bend tool click on the point at (10, 10); scratch/pr-oracle/2479/click.ts.
describe('a Bend click', () => {
  test('curves a corner across it, each handle a share of the distance to the point it faces', () => {
    expect(
      click(
        path([
          [0, 0],
          [10, 10],
          [0, 20]
        ]),
        1
      )?.segments
    ).toEqual([
      [
        [0, 0],
        [0, -5.523]
      ],
      [
        [0, 5.523],
        [0, 0]
      ]
    ])
    expect(
      click(
        path([
          [0, 0],
          [10, 10],
          [30, 10]
        ]),
        1
      )?.segments
    ).toEqual([
      [
        [0, 0],
        [-4.94, -2.47]
      ],
      [
        [6.986, 3.493],
        [0, 0]
      ]
    ])
    expect(
      click(
        path([
          [0, 0],
          [10, 10],
          [0, 40]
        ]),
        1
      )?.segments
    ).toEqual([
      [
        [0, 0],
        [-2.47, -4.94]
      ],
      [
        [5.523, 11.046],
        [0, 0]
      ]
    ])
    expect(
      click(
        path([
          [0, 0],
          [10, 10],
          [4, 0]
        ]),
        1
      )?.segments
    ).toEqual([
      [
        [0, 0],
        [-1.339, 5.358]
      ],
      [
        [1.105, -4.418],
        [0, 0]
      ]
    ])
  })

  test('leaves the far handles of a corner as they are', () => {
    const network = path(
      [
        [0, 0],
        [10, 10],
        [0, 20]
      ],
      [
        [
          [5, 0],
          [0, 0]
        ],
        [
          [0, 0],
          [5, 0]
        ]
      ]
    )
    expect(click(network, 1)?.segments).toEqual([
      [
        [5, 0],
        [0, -5.523]
      ],
      [
        [0, 5.523],
        [5, 0]
      ]
    ])
  })

  test('curves a corner of a closed shape', () => {
    const square = path([
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20]
    ])
    square.segments.push({ start: 3, end: 0, tangentStart: zero, tangentEnd: zero })
    expect(click(square, 2)?.segments.slice(1, 3)).toEqual([
      [
        [0, 0],
        [5.523, -5.523]
      ],
      [
        [-5.523, 5.523],
        [0, 0]
      ]
    ])
  })

  test('curves a corner of any size', () => {
    const big = click(
      path([
        [-2_000_000, 0],
        [0, 0],
        [0, 2_000_000]
      ]),
      1
    )?.segments
    expect(big?.[0][1][0]).toBeCloseTo(-552_284.7, 0)
    expect(big?.[0][1][1]).toBeCloseTo(-552_284.7, 0)
  })

  test('leaves a point in a straight line', () => {
    expect(
      click(
        path([
          [0, 10],
          [10, 10],
          [20, 10]
        ]),
        1
      )
    ).toBeNull()
  })

  test('makes a curved point a corner', () => {
    expect(
      click(
        path(
          [
            [0, 0],
            [10, 10],
            [0, 20]
          ],
          [
            [
              [0, 0],
              [0, -5]
            ],
            [
              [0, 5],
              [0, 0]
            ]
          ]
        ),
        1
      )
    ).toEqual({
      segments: [
        [
          [0, 0],
          [0, 0]
        ],
        [
          [0, 0],
          [0, 0]
        ]
      ],
      mirroring: 'NONE'
    })
    expect(
      click(
        path(
          [
            [0, 0],
            [10, 10],
            [30, 10]
          ],
          [
            [
              [0, 0],
              [0, -3]
            ],
            [
              [3, 0],
              [0, 0]
            ]
          ]
        ),
        1
      )?.segments
    ).toEqual([
      [
        [0, 0],
        [0, 0]
      ],
      [
        [0, 0],
        [0, 0]
      ]
    ])
  })

  test('gives a point with one handle out the mirror of it', () => {
    expect(
      click(
        path(
          [
            [0, 0],
            [10, 10],
            [30, 10]
          ],
          [
            [
              [0, 0],
              [0, -5]
            ]
          ]
        ),
        1
      )
    ).toEqual({
      segments: [
        [
          [0, 0],
          [0, -5]
        ],
        [
          [0, 5],
          [0, 0]
        ]
      ],
      mirroring: 'ANGLE_AND_LENGTH'
    })
  })

  test('points an end toward its neighbour, or mirrors the far handle across the segment', () => {
    expect(
      click(
        path([
          [0, 0],
          [10, 10]
        ]),
        1
      )?.segments
    ).toEqual([
      [
        [0, 0],
        [-3.905, -3.905]
      ]
    ])
    expect(
      click(
        path([
          [0, 0],
          [20, 0]
        ]),
        1
      )?.segments
    ).toEqual([
      [
        [0, 0],
        [-7.81, 0]
      ]
    ])
    expect(
      click(
        path(
          [
            [0, 0],
            [10, 10]
          ],
          [
            [
              [5, 0],
              [0, 0]
            ]
          ]
        ),
        1
      )?.segments
    ).toEqual([
      [
        [5, 0],
        [0, -5]
      ]
    ])
    expect(
      click(
        path(
          [
            [0, 0],
            [10, 10]
          ],
          [
            [
              [0, 6],
              [0, 0]
            ]
          ]
        ),
        1
      )?.segments
    ).toEqual([
      [
        [0, 6],
        [-6, 0]
      ]
    ])
    expect(
      click(
        path(
          [
            [0, 0],
            [20, 0]
          ],
          [
            [
              [8, 0],
              [0, 0]
            ]
          ]
        ),
        1
      )?.segments
    ).toEqual([
      [
        [8, 0],
        [-8, 0]
      ]
    ])
  })

  test('makes a curved end a corner', () => {
    expect(
      click(
        path(
          [
            [0, 0],
            [10, 10]
          ],
          [
            [
              [0, 0],
              [0, -5]
            ]
          ]
        ),
        1
      )?.segments
    ).toEqual([
      [
        [0, 0],
        [0, 0]
      ]
    ])
  })
})
