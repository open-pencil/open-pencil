import { expect, test } from 'bun:test'

import { documentRecords, PAGE } from '#fig-tests/helpers/bindings/locked-ratio'
import { boxOutline } from '#fig-tests/helpers/box-outline'
import { figArchiveOf } from '#fig-tests/helpers/fig-fixtures'
import { instanceOf } from '#fig-tests/helpers/scene-graph-crate/documents'
import { expectSameShown } from '#fig-tests/helpers/scene-graph-crate/shown'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { GeometryPath, SceneNode } from '@open-pencil/scene-graph'
import { geometryBlobBounds } from '@open-pencil/scene-graph/geometry'
import { guid } from '@open-pencil/test-support/fig/guid'

const COMPONENT = guid(50)
const SHAPE = guid(51)
const [FILL, STROKE, PLACED] = [0, 1, 2]

const outline = (commandsBlob: number) => [{ windingRule: 'NONZERO' as const, commandsBlob }]

/**
 * The shape both readers show in an instance, 300 by 100 at twice its component's scale: a 40 by
 * 20 shape that scales with its component, 100 by 50.
 */
async function shapeInInstance(
  type: string,
  derived: Partial<NodeChange> = {}
): Promise<SceneNode> {
  const records: NodeChange[] = [
    ...documentRecords({}),
    {
      guid: COMPONENT,
      type: 'SYMBOL',
      name: 'Component',
      parentIndex: { guid: PAGE, position: 'a' },
      size: { x: 100, y: 50 }
    },
    {
      guid: SHAPE,
      type,
      name: 'Shape',
      parentIndex: { guid: COMPONENT, position: 'a' },
      size: { x: 40, y: 20 },
      horizontalConstraint: 'SCALE',
      verticalConstraint: 'SCALE',
      fillGeometry: outline(FILL),
      strokeGeometry: outline(STROKE)
    },
    {
      guid: guid(60),
      type: 'INSTANCE',
      name: 'Instance',
      parentIndex: { guid: PAGE, position: 'b' },
      size: { x: 300, y: 100 },
      ...instanceOf(COMPONENT.localID, { uniformScaleFactor: 2 }),
      derivedSymbolData: [{ guidPath: { guids: [SHAPE] }, ...derived }]
    }
  ]
  const blobs = [
    boxOutline({ x: 0, y: 0, width: 40, height: 20 }),
    boxOutline({ x: -1, y: -1, width: 42, height: 22 }),
    boxOutline({ x: 0, y: 0, width: 120, height: 40 })
  ]
  const { shown } = await expectSameShown(new Uint8Array(await figArchiveOf(records, blobs)))
  const shape = shown.find((layer) => layer.name === 'Shape' && layer.id.startsWith('I'))
  if (!shape) throw new Error('The instance shows no shape')
  return shape
}

const widthOf = (outlines: GeometryPath[]) => geometryBlobBounds(outlines)?.width

test('a vector in an instance draws its outlines at the size it has in both readers', async () => {
  const vector = await shapeInInstance('VECTOR')
  expect(vector.width).toBe(120)
  expect(widthOf(vector.fillGeometry)).toBe(120)
  expect(widthOf(vector.strokeGeometry)).toBe(126)
})

test('an outline Figma saved for the placed vector stays as it is in both readers', async () => {
  const vector = await shapeInInstance('VECTOR', { fillGeometry: outline(PLACED) })
  expect(widthOf(vector.fillGeometry)).toBe(120)
  expect(widthOf(vector.strokeGeometry)).toBe(126)
})

test('another shape in an instance keeps the outlines it was saved with in both readers', async () => {
  const shape = await shapeInInstance('ROUNDED_RECTANGLE')
  expect(shape.width).toBe(120)
  expect(widthOf(shape.fillGeometry)).toBe(40)
})
