import {
  BLUE,
  boxLayer,
  composition,
  type Composition,
  fixed,
  moving,
  nullLayer,
  RED,
  transform
} from './helpers'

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

export * from './helpers'
export { SHAPES } from './shapes'
