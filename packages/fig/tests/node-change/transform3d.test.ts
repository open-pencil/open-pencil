import { describe, expect, test } from 'bun:test'

import {
  CARD,
  FACE,
  fixedOrder,
  FREEFORM,
  PLACED,
  scene,
  THIRTY_DEGREES,
  turnedCard
} from '#fig-tests/helpers/transform3d'
import { materializeDocument } from '#fig/document/materialize'
import { symbolDataOf } from '#fig/instance-overrides/types'
import { nodeChangeToProps } from '#fig/node-change/index'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'
import { layerRecord } from '@open-pencil/test-support/fig/export'
import { guid } from '@open-pencil/test-support/fig/guid'

const depthOf = ({ transform3d, transformOrigin, scene3d }: NodeChange) => ({
  transform3d,
  transformOrigin,
  scene3d
})

/** The 3D fields a frame read from `fields` is saved with again. */
function savedAgain(fields: Partial<NodeChange>) {
  const record: NodeChange = { guid: guid(2), type: 'FRAME', size: { x: 80, y: 60 }, ...fields }
  const graph = new SceneGraph()
  const { nodeType: _, ...props } = nodeChangeToProps(record, [])
  return depthOf(layerRecord(graph, graph.createNode('FRAME', graph.getPages()[0].id, props)))
}

describe('a layer turned in 3D', () => {
  test('reads its angles in degrees and its origin as it was set', () => {
    const { graph, sources } = materializeDocument(
      turnedCard(
        {
          transform3d: { ...fixedOrder({ rotateY: THIRTY_DEGREES }), backfaceHidden: true },
          transformOrigin: { x: { value: 10, units: 'PIXELS' }, y: { value: 0, units: 'PERCENT' } },
          scene3d: scene({ perspective: 800, preserve3d: true })
        },
        {}
      )
    )
    const card = expectDefined(graph.getNode(sources.get(`1:${CARD}`) ?? ''))
    expect(card.transform3d).toMatchObject({
      type: 'FIXED_ORDER',
      rotateX: 0,
      rotateY: expect.closeTo(30, 5),
      backfaceVisible: false,
      visible: true
    })
    expect(card.transformOrigin).toEqual({
      x: { unit: 'PIXELS', value: 10 },
      y: { unit: 'PERCENT', value: 0 }
    })
    expect(card.scene3d).toEqual({
      perspective: 800,
      perspectiveOrigin: null,
      preserve3d: true,
      visible: true
    })
  })

  test('is saved as Figma writes it', () => {
    const fields = {
      transform3d: fixedOrder({ translateZ: 40, rotateX: 0.5, rotateZ: -7 }),
      transformOrigin: { x: { value: 10, units: 'PIXELS' }, y: { value: 0, units: 'PERCENT' } },
      scene3d: scene({ perspective: 800 })
    } satisfies Partial<NodeChange>
    expect(savedAgain(fields)).toEqual(fields)
  })

  test('keeps an imported transform and where its viewer looks from', () => {
    const fields = {
      transform3d: FREEFORM,
      scene3d: scene({
        perspectiveOrigin: { x: { value: 25, units: 'PERCENT' }, y: { value: 9, units: 'PIXELS' } }
      })
    } satisfies Partial<NodeChange>
    expect(savedAgain(fields)).toEqual({ ...fields, transformOrigin: undefined })
  })

  test('saves nothing for a layer in the plane', () => {
    const flat: NodeChange['transform3d'] = { type: 'NONE', value: {}, visible: true }
    expect(savedAgain({ transform3d: flat, scene3d: scene({}) })).toEqual({
      transform3d: undefined,
      transformOrigin: undefined,
      scene3d: undefined
    })
  })
})

describe('an instance of a component turned in 3D', () => {
  test('scales depths in its layers with its own scale, and takes its own as saved', () => {
    const { graph, sources } = materializeDocument(
      turnedCard(
        { scene3d: scene({ perspective: 400 }) },
        {
          transform3d: fixedOrder({ translateZ: 20 }),
          transformOrigin: { x: { value: 10, units: 'PIXELS' }, y: { value: 50, units: 'PERCENT' } }
        },
        {
          scene3d: scene({ perspective: 800 }),
          size: { x: 400, y: 240 },
          symbolData: { symbolID: guid(CARD), uniformScaleFactor: 2 }
        } as Partial<NodeChange>
      )
    )
    const placed = expectDefined(graph.getNode(sources.get(`1:${PLACED}`) ?? ''))
    const face = expectDefined(graph.getNode(placed.childIds[0]))
    expect(placed.scene3d?.perspective).toBe(800)
    expect(face.transform3d).toMatchObject({ translateZ: 40 })
    expect(face.transformOrigin?.x).toEqual({ unit: 'PIXELS', value: 20 })
  })

  test('stays in the plane when it was turned back into it', () => {
    const { graph, sources } = materializeDocument(
      turnedCard(
        {
          transform3d: fixedOrder({ rotateY: 1 }),
          transformOrigin: {
            x: { value: 10, units: 'PIXELS' },
            y: { value: 50, units: 'PERCENT' }
          },
          scene3d: scene({ perspective: 400 })
        },
        {}
      )
    )
    const placed = expectDefined(graph.getNode(sources.get(`1:${PLACED}`) ?? ''))
    expect(placed.transform3d).not.toBeNull()
    graph.updateNode(placed.id, { transform3d: null, transformOrigin: null, scene3d: null })
    recordInstanceOverride(graph, placed.id, ['transform3d', 'transformOrigin', 'scene3d'])

    // Each claim is what Figma writes for the same edit (live).
    const claims = symbolDataOf(layerRecord(graph, placed))?.symbolOverrides ?? []
    const claim: Partial<NodeChange> = Object.assign({}, ...claims)
    expect(depthOf(claim as NodeChange)).toEqual({
      transform3d: { type: 'NONE', value: {}, backfaceHidden: false, visible: true },
      transformOrigin: { x: { value: 50, units: 'PERCENT' }, y: { value: 50, units: 'PERCENT' } },
      scene3d: scene({})
    })

    const again = materializeDocument(
      turnedCard({ transform3d: fixedOrder({ rotateY: 1 }) }, {}, {
        symbolData: {
          symbolID: guid(CARD),
          symbolOverrides: [
            { guidPath: { guids: [guid(CARD)] }, ...depthOf(claim as NodeChange) },
            { guidPath: { guids: [guid(FACE)] }, transform3d: fixedOrder({ rotateX: 1 }) }
          ]
        }
      } as Partial<NodeChange>)
    )
    const reread = expectDefined(again.graph.getNode(again.sources.get(`1:${PLACED}`) ?? ''))
    expect(reread.transform3d).toBeNull()
    expect([...reread.instanceOverrides.self.keys()]).toContain('transform3d')
    expect(again.graph.getNode(reread.childIds[0])?.transform3d).not.toBeNull()
  })
})
