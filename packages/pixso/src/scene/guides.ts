import { importCanvasGuides } from '@open-pencil/fig/node-change'
import { guidToString, UNSET_GUID } from '@open-pencil/kiwi/fig/guid'
import type { RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { LayoutGrid } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import type { Color } from '@open-pencil/scene-graph/primitives'

import type { NoteLoss } from './fields'
import { guid, list, number, record } from './wire'

const UNSET_GUID_KEY = guidToString(UNSET_GUID)

// PIX names the direction of the line, FIG the coordinate it fixes. Only the
// zero-offset representation has a verified owner-local distance.
export function readRulerGuides(value: RuntimeValue | undefined, note: NoteLoss) {
  const guides = []
  for (const item of list(value)) {
    const entry = record(item)
    const axis = entry?.axis
    const distance = number(entry?.distance)
    if (
      !entry ||
      (axis !== 'X' && axis !== 'Y') ||
      distance === undefined ||
      (Object.hasOwn(entry, 'offset') && entry.offset !== 0)
    ) {
      note('unsupported-ruler-guide')
      continue
    }
    const id = guid(entry.guid)
    guides.push({
      axis: axis === 'X' ? 'Y' : 'X',
      offset: distance,
      guid: id && id !== '0:0' && id !== UNSET_GUID_KEY ? entry.guid : undefined
    })
  }
  return importCanvasGuides(guides)
}

export function readLayoutGrids(
  value: RuntimeValue | undefined,
  rgba: (value: RuntimeValue | undefined) => Color | undefined,
  note: NoteLoss
): LayoutGrid[] {
  const grids: LayoutGrid[] = []
  for (const item of list(value)) {
    const entry = record(item)
    const type = entry?.type
    if (!entry || (type !== 'MIN' && type !== 'CENTER' && type !== 'MAX' && type !== 'STRETCH')) {
      note('invalid-layout-grid-alignment')
      continue
    }
    const grid: LayoutGrid = {
      type,
      visible: entry.visible !== false,
      color: rgba(entry.color) ?? { ...TRANSPARENT },
      numSections: number(entry.numSections),
      offset: number(entry.offset),
      sectionSize: number(entry.sectionSize),
      gutterSize: number(entry.gutterSize)
    }
    if (entry.axis === 'X' || entry.axis === 'Y') grid.axis = entry.axis
    const pattern = entry.pattern
    if (pattern === 'GRID' || pattern === 'STRIPES' || pattern === 'ROWS' || pattern === 'COLUMNS')
      grid.pattern = pattern
    else if (Object.hasOwn(entry, 'pattern')) {
      note('unsupported-layout-grid-pattern')
      continue
    }
    grids.push(grid)
  }
  return grids
}
