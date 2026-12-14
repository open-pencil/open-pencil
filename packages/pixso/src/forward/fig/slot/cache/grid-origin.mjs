import { isDeepStrictEqual } from 'node:util'

import { slotGuidKey as key } from '../guid.mjs'

const gridFields = [
  'gridRows',
  'gridColumns',
  'gridRowGap',
  'gridColumnGap',
  'gridRowsSizing',
  'gridColumnsSizing',
  'gridAutoTracks',
  'gridReflowEnabled'
]

export function sameGrid(master, current) {
  return gridFields.every((field) => isDeepStrictEqual(master[field], current[field]))
}

function firstTrack(tracks, anchor) {
  const id = key(anchor)
  const entries = tracks?.entries
  if (!id || !Array.isArray(entries)) return false
  const first = entries.find((track) => key(track.id) === id)
  return (
    typeof first?.position === 'string' &&
    entries.every(
      (track) =>
        track === first ||
        (key(track.id) &&
          key(track.id) !== id &&
          typeof track.position === 'string' &&
          track.position > first.position)
    )
  )
}

function startsAtOrigin(parent, child) {
  const t = child.transform
  const left = parent.stackHorizontalPadding ?? parent.stackPadding ?? 0
  const top = parent.stackVerticalPadding ?? parent.stackPadding ?? 0
  const bottom = parent.stackPaddingBottom ?? parent.stackPadding ?? 0
  return (
    t?.m00 === 1 &&
    t.m11 === 1 &&
    t.m01 === 0 &&
    t.m10 === 0 &&
    t.m02 === left &&
    t.m12 === top &&
    child.size.y === parent.size.y - top - bottom &&
    firstTrack(parent.gridRows, child.gridRowAnchor) &&
    firstTrack(parent.gridColumns, child.gridColumnAnchor)
  )
}

// A width change cannot move the leading edge of a start-aligned first cell.
// This proves only translation; the occurrence must independently supply its size.
export function pinnedGridOrigin(parent, child) {
  return (
    parent.stackMode === 'GRID' &&
    !parent.gridReflowEnabled &&
    !parent.pluginData &&
    !parent.variableConsumptionMap &&
    (!parent.bordersTakeSpace || parent.strokeWeight === 0) &&
    child.visible !== false &&
    child.type === 'FRAME' &&
    child.stackChildPrimaryGrow === 1 &&
    (child.gridColumnSpan ?? 1) === 1 &&
    (child.gridRowSpan ?? 1) === 1 &&
    ['AUTO', 'MIN'].includes(child.gridChildHorizontalAlign ?? 'AUTO') &&
    ['AUTO', 'MIN'].includes(child.gridChildVerticalAlign ?? 'AUTO') &&
    startsAtOrigin(parent, child)
  )
}
