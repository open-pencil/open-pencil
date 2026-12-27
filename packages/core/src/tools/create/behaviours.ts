import * as v from 'valibot'

import { behaviourSpecSchema } from '@open-pencil/scene-graph/behaviours'

import { OpenPencilAPI } from '#core/openpencil-api'
import { LISTING_ROLES } from '#core/openpencil-api/behaviours'
import { defineTool, toolFailure } from '#core/tools/schema'

export const setBehaviour = defineTool({
  name: 'set_behaviour',
  description:
    'Make a main component or set behave as a Reka UI control in preview and code, by its own ' +
    'property and slot names: e.g. { kind: "switch", values: { value: "State" }, parts: { thumb: ' +
    '"Thumb" }, states: "Interaction" }. On/off variant values are guessed from names like On and ' +
    'Off unless given as { property, on, off }. transition: { duration, easing } eases state ' +
    'changes in preview and code: seconds or { variable: "Duration/Fast" }, a CSS easing such ' +
    'as "ease-out" or { variable: "Easing/Standard" }. null removes it. Returns the behaviour ' +
    'and what it still misses; get_behaviour lists every kind.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    id: v.pipe(
      v.string(),
      v.description('Main component or component set ID; a variant uses its set')
    ),
    behaviour: v.pipe(
      v.nullable(behaviourSpecSchema),
      v.description('The behaviour by property and slot names, or null to remove it')
    )
  }),
  execute: (figma, { id, behaviour }) => {
    try {
      const openpencil = new OpenPencilAPI(figma)
      if (behaviour) return openpencil.setBehaviour(id, behaviour).toJSON()
      openpencil.getBehaviour(id)?.remove()
      return { ok: true }
    } catch (error) {
      return toolFailure(error)
    }
  }
})

export const createSlot = defineTool({
  name: 'create_slot',
  description:
    'Make a frame inside a main component a slot, as Create slot does: instances can then hold ' +
    'their own content in it, and a behaviour can bind it as a part. Returns the slot name.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Frame ID inside a main component'))
  }),
  execute: (figma, { id }) => {
    try {
      return { slot: new OpenPencilAPI(figma).createSlot(id) }
    } catch (error) {
      return toolFailure(error)
    }
  }
})

export const getBehaviour = defineTool({
  name: 'get_behaviour',
  description:
    'Read the behaviour of a main component, component set, or variant by property and slot ' +
    'names, with the required values and parts still missing and the optional parts still ' +
    'recommended, such as a dialog title. A dropdown menu or select with its listing slot ' +
    'bound also returns listing: its entries in order, each { id, name, role } with role item, ' +
    'group, label, or separator, a group with labelledBy and its own entries (set them with ' +
    'set_listing_role). Without an ID, list every behaviour kind with the values and parts it ' +
    'binds.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({
    id: v.optional(v.pipe(v.string(), v.description('Component, set, or variant ID')))
  }),
  execute: (figma, { id }) => {
    const openpencil = new OpenPencilAPI(figma)
    if (!id) return { kinds: openpencil.behaviourKinds }
    try {
      return openpencil.getBehaviour(id)?.toJSON() ?? { behaviour: null }
    } catch (error) {
      return toolFailure(error)
    }
  }
})

export const setListingRole = defineTool({
  name: 'set_listing_role',
  description:
    'Mark a layer of a dropdown menu or select as an item, group, label, or separator, after ' +
    "Reka UI's and Radix's parts. The layer must be a child of the slot the control lists its " +
    'items in, or of a group there, inside the main component; unmarked layers are items, and a ' +
    "group's children are items, labels, and separators again.",
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Layer ID inside the menu or select listing')),
    role: v.pipe(v.picklist(LISTING_ROLES), v.description('What the layer is in the listing'))
  }),
  execute: (figma, { id, role }) => {
    try {
      new OpenPencilAPI(figma).setListingRole(id, role)
      return { id, role }
    } catch (error) {
      return toolFailure(error)
    }
  }
})
