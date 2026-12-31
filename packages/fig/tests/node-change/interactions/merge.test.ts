import { expect, test } from 'bun:test'

import { mergedInteractionRecords } from '#fig/node-change/interactions/merge'

const id = (localID: number) => ({ sessionID: 5, localID })
const link = (localID: number, target: number) => ({
  id: id(localID),
  event: { interactionType: 'ON_CLICK' },
  actions: [{ connectionType: 'INTERNAL_NODE', transitionNodeID: id(target) }]
})
const retarget = (localID: number, target: number) => ({
  id: id(localID),
  event: {},
  actions: [{ transitionNodeID: id(target) }]
})

test('claims change, replace, remove, and add a layer’s interactions by id', () => {
  const layer = [link(1, 80), link(2, 80), link(3, 80), link(4, 80)]
  const claims = [
    retarget(1, 90),
    link(2, 91),
    link(5, 92),
    // The layer has no such interaction to change.
    retarget(7, 90),
    { id: id(3), isDeleted: true }
  ]
  expect(mergedInteractionRecords(layer, claims)).toEqual([
    link(1, 90),
    link(2, 91),
    link(4, 80),
    link(5, 92)
  ])
})
