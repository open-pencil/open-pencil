import { describe, expect, test } from 'bun:test'

import type { SavedLayerStatus } from '#cloud/contract'
import { layerStatusChanges } from '#cloud/server/webhooks/statuses'

const READY = { id: 'ready', name: 'Ready for dev' }
const REVIEW = { id: 'review', name: 'In review' }

function layer(id: string, status: SavedLayerStatus['status']): SavedLayerStatus {
  return { id, name: `Layer ${id}`, status }
}

describe('layer status changes', () => {
  test('names layers that gained, changed, or lost a status, and no others', () => {
    const previous = [layer('1:1', REVIEW), layer('1:2', READY), layer('1:3', REVIEW)]
    const next = [layer('1:1', READY), layer('1:2', READY), layer('1:4', REVIEW)]
    expect(layerStatusChanges(previous, next)).toEqual([
      { id: '1:1', name: 'Layer 1:1', status: READY, previousStatus: REVIEW },
      { id: '1:4', name: 'Layer 1:4', status: REVIEW, previousStatus: null },
      { id: '1:3', name: 'Layer 1:3', status: null, previousStatus: REVIEW }
    ])
  })

  test('a status only renamed in the workflow changes nothing', () => {
    expect(
      layerStatusChanges([layer('1:1', READY)], [layer('1:1', { id: 'ready', name: 'Approved' })])
    ).toEqual([])
  })
})
