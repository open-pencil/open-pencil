import { describe, expect, test } from 'bun:test'

import { materializeDocument } from '@open-pencil/fig'
import type { GUID, Matrix, Vector } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'

const COMPONENT_SIZE = { x: 1920, y: 1080 }
const LOCKED_WIDTH_AT_768 = (768 * COMPONENT_SIZE.x) / COMPONENT_SIZE.y

interface SavedInstance {
  name: string
  locked: boolean
  size: Vector
  savedRect: { size: Vector; transform?: Matrix }
  figmaRect: Rect
}

const at = (x: number, y: number): Matrix => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })

function lockedInstance(size: Vector): SavedInstance {
  return {
    name: `Locked ${size.x}x${size.y}`,
    locked: true,
    size,
    savedRect: { size },
    figmaRect: { x: 0, y: 0, width: size.x, height: size.y }
  }
}

function unlockedInstance(size: Vector): SavedInstance {
  const x = (size.x - COMPONENT_SIZE.x) / 2
  return {
    name: `Unlocked ${size.x}x${size.y}`,
    locked: false,
    size,
    savedRect: { size: { x: COMPONENT_SIZE.x, y: size.y }, transform: at(x, 0) },
    figmaRect: { x, y: 0, width: COMPONENT_SIZE.x, height: size.y }
  }
}

const LOCKED_X_AT_768 = (1280 - LOCKED_WIDTH_AT_768) / 2

const FIGMA_SAVED_INSTANCES: SavedInstance[] = [
  lockedInstance({ x: 1600, y: 900 }),
  lockedInstance({ x: 2560, y: 1440 }),
  lockedInstance({ x: 3840, y: 2160 }),
  {
    name: 'Locked 1280x768',
    locked: true,
    size: { x: 1280, y: 768 },
    savedRect: { size: { x: LOCKED_WIDTH_AT_768, y: 768 }, transform: at(LOCKED_X_AT_768, 0) },
    figmaRect: { x: LOCKED_X_AT_768, y: 0, width: LOCKED_WIDTH_AT_768, height: 768 }
  },
  unlockedInstance({ x: 1600, y: 900 }),
  unlockedInstance({ x: 2560, y: 1440 }),
  unlockedInstance({ x: 3840, y: 2160 }),
  unlockedInstance({ x: 1280, y: 768 })
]

class RecordIds {
  private next = 0

  guid() {
    this.next += 1
    return { sessionID: 1, localID: this.next }
  }
}

function componentRecords(ids: RecordIds, page: GUID, locked: boolean, position: string) {
  const component = ids.guid()
  const frame = ids.guid()
  const rect = ids.guid()
  const records: NodeChange[] = [
    {
      guid: component,
      type: 'SYMBOL',
      name: locked ? 'Locked' : 'Unlocked',
      size: COMPONENT_SIZE,
      transform: at(0, 0),
      parentIndex: { guid: page, position }
    },
    {
      guid: frame,
      type: 'FRAME',
      size: COMPONENT_SIZE,
      transform: at(0, 0),
      frameMaskDisabled: false,
      horizontalConstraint: 'SCALE',
      verticalConstraint: 'SCALE',
      parentIndex: { guid: component, position: '!' }
    },
    {
      guid: rect,
      type: 'ROUNDED_RECTANGLE',
      size: COMPONENT_SIZE,
      transform: at(0, 0),
      horizontalConstraint: 'CENTER',
      verticalConstraint: 'SCALE',
      ...(locked ? { targetAspectRatio: { value: COMPONENT_SIZE } } : {}),
      parentIndex: { guid: frame, position: '!' }
    }
  ]
  return { records, component, frame, rect }
}

function lockedCenterDocument(): NodeChange[] {
  const ids = new RecordIds()
  const document = ids.guid()
  const page = ids.guid()
  const locked = componentRecords(ids, page, true, '!')
  const unlocked = componentRecords(ids, page, false, '"')
  const records: NodeChange[] = [
    { guid: document, type: 'DOCUMENT' },
    { guid: page, type: 'CANVAS', parentIndex: { guid: document, position: '!' } },
    ...locked.records,
    ...unlocked.records
  ]
  FIGMA_SAVED_INSTANCES.forEach((saved, index) => {
    const component = saved.locked ? locked : unlocked
    const holder = ids.guid()
    records.push(
      {
        guid: holder,
        type: 'FRAME',
        name: saved.name,
        size: saved.size,
        transform: at(0, (index + 2) * 2500),
        parentIndex: { guid: page, position: String.fromCharCode(35 + index) }
      },
      {
        guid: ids.guid(),
        type: 'INSTANCE',
        size: saved.size,
        transform: at(0, 0),
        horizontalConstraint: 'SCALE',
        verticalConstraint: 'SCALE',
        parentIndex: { guid: holder, position: '!' },
        symbolData: { symbolID: component.component },
        derivedSymbolData: [
          { guidPath: { guids: [component.frame] }, size: saved.size },
          { guidPath: { guids: [component.frame, component.rect] }, ...saved.savedRect }
        ]
      }
    )
  })
  return records
}

function placedRects(graph: SceneGraph): Record<string, Rect> {
  const rects: Record<string, Rect> = {}
  for (const instance of graph.getAllNodes()) {
    const holder = instance.parentId ? graph.getNode(instance.parentId) : undefined
    if (instance.type !== 'INSTANCE' || !holder) {
      continue
    }
    const [frame] = graph.getChildren(instance.id)
    const [rect] = frame ? graph.getChildren(frame.id) : []
    if (rect) {
      rects[holder.name] = { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    }
  }
  return rects
}

function expectFigmaPlacement(graph: SceneGraph) {
  const rects = placedRects(graph)
  expect(Object.keys(rects).sort()).toEqual(FIGMA_SAVED_INSTANCES.map(({ name }) => name).sort())
  for (const { name, figmaRect } of FIGMA_SAVED_INSTANCES) {
    const rect = rects[name]
    expect(rect.x, name).toBeCloseTo(figmaRect.x, 2)
    expect(rect.y, name).toBeCloseTo(figmaRect.y, 2)
    expect(rect.width, name).toBeCloseTo(figmaRect.width, 2)
    expect(rect.height, name).toBeCloseTo(figmaRect.height, 2)
  }
}

describe('constraints in a resized instance keep a locked aspect ratio', () => {
  for (const derivedBounds of [false, true]) {
    test(`places both rows where Figma does (derivedBounds ${derivedBounds})`, () => {
      const { graph } = materializeDocument(lockedCenterDocument(), [], { derivedBounds })
      expectFigmaPlacement(graph)
    })
  }
})

function lockedGroupDocument(group: Pick<NodeChange, 'type' | 'resizeToFit'>): NodeChange[] {
  const ids = new RecordIds()
  const document = ids.guid()
  const page = ids.guid()
  const component = ids.guid()
  const groupId = ids.guid()
  return [
    { guid: document, type: 'DOCUMENT' },
    { guid: page, type: 'CANVAS', parentIndex: { guid: document, position: '!' } },
    {
      guid: component,
      type: 'SYMBOL',
      size: { x: 100, y: 100 },
      parentIndex: { guid: page, position: '!' }
    },
    {
      guid: groupId,
      ...group,
      size: { x: 100, y: 100 },
      transform: at(0, 0),
      horizontalConstraint: 'CENTER',
      verticalConstraint: 'SCALE',
      targetAspectRatio: { value: { x: 1, y: 1 } },
      parentIndex: { guid: component, position: '!' }
    },
    {
      guid: ids.guid(),
      type: 'RECTANGLE',
      size: { x: 50, y: 50 },
      transform: at(0, 0),
      parentIndex: { guid: groupId, position: '!' }
    },
    {
      guid: ids.guid(),
      type: 'INSTANCE',
      size: { x: 100, y: 200 },
      parentIndex: { guid: page, position: '"' },
      symbolData: { symbolID: component }
    }
  ]
}

describe("a resized instance leaves a locked group's layers in place", () => {
  const groups = {
    'a group record': { type: 'GROUP' },
    'a frame that fits its layers': { type: 'FRAME', resizeToFit: true }
  } as const
  for (const [name, group] of Object.entries(groups)) {
    test(name, () => {
      const { graph } = materializeDocument(lockedGroupDocument(group))
      const instance = [...graph.getAllNodes()].find((node) => node.type === 'INSTANCE')
      if (!instance) {
        throw new Error('Missing instance')
      }
      const [placed] = graph.getChildren(instance.id)
      const [layer] = graph.getChildren(placed.id)
      const origin = graph.getAbsolutePosition(instance.id)
      const position = graph.getAbsolutePosition(layer.id)
      expect({ x: position.x - origin.x, y: position.y - origin.y }).toEqual({ x: 0, y: 0 })
      expect({ x: placed.x, width: placed.width, height: placed.height }).toEqual({
        x: 0,
        width: 100,
        height: 200
      })
    })
  }
})
