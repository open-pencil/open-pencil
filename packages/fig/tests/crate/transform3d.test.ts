import { expect, test } from 'bun:test'

import { expectSameFields, readFieldsWithBoth } from '#fig-tests/helpers/fig-crate'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import {
  layerDifferences,
  readerLayers,
  readLayersWithCrate
} from '#fig-tests/helpers/scene-graph-crate/layers'
import { CARD, FACE, fixedOrder, FREEFORM, scene, turnedCard } from '#fig-tests/helpers/transform3d'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'

const ORIGIN: NodeChange['transformOrigin'] = {
  x: { value: 10, units: 'PIXELS' },
  y: { value: 25, units: 'PERCENT' }
}

/** A turned component and an instance of it, scaled, that turns a layer inside it its own way. */
const scaled = (claim: Partial<NodeChange>) =>
  turnedCard(
    {
      transform3d: fixedOrder({ rotateY: 0.3, translateZ: 7 }),
      scene3d: scene({ perspective: 400, perspectiveOrigin: ORIGIN })
    },
    { transform3d: FREEFORM, transformOrigin: ORIGIN },
    {
      size: { x: 300, y: 180 },
      symbolData: {
        symbolID: guid(CARD),
        uniformScaleFactor: 1.5,
        symbolOverrides: [{ guidPath: { guids: [guid(FACE)] }, ...claim }]
      }
    } as Partial<NodeChange>
  )

test.each([
  ['a layer its component turned', {}],
  ['a turn of its own', { transform3d: fixedOrder({ rotateX: 0.1, translateZ: 3.3 }) }],
  ['a layer back in the plane', { transform3d: { type: 'NONE', value: {} } }]
] satisfies [string, Partial<NodeChange>][])(
  'the crates read a scaled instance with %s as the reader does',
  async (_, claim) => {
    const file = new Uint8Array(await figArchiveOf(scaled(claim)))
    expectSameFields(await readFieldsWithBoth(file))
    const { compared, differences } = layerDifferences(
      readerLayers(file),
      await readLayersWithCrate(file)
    )
    expect(differences).toEqual([])
    expect(compared).toBeGreaterThan(0)
  }
)
