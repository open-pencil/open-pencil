import * as v from 'valibot'

import { graphOf } from '#core/figma-api/graph'
import { defineTool } from '#core/tools/schema'

import { findModeId } from './modes'

export const listCollections = defineTool({
  name: 'list_collections',
  description: 'List all variable collections.',
  execution: { kind: 'sync', mutation: 'none' },
  input: v.strictObject({}),
  execute: (figma) => {
    const collections = graphOf(figma).getLiveCollections()
    return { count: collections.length, collections }
  }
})

export const getCollection = defineTool({
  name: 'get_collection',
  description: 'Get a variable collection by ID.',
  execution: { kind: 'sync', mutation: 'none' },
  exposure: { webmcp: false },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Collection ID'))
  }),
  execute: (figma, { id }) => {
    const collection = graphOf(figma).variableCollections.get(id)
    if (!collection) return { error: `Collection "${id}" not found` }
    return collection
  }
})

export const createCollection = defineTool({
  name: 'create_collection',

  description: 'Create a new variable collection.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    name: v.pipe(v.string(), v.description('Collection name'))
  }),
  execute: (figma, { name }) => {
    return graphOf(figma).variableCollections.get(figma.variables.createVariableCollection(name).id)
  }
})

const modeRefSchema = v.pipe(v.string(), v.description('Mode ID or name, such as "Dark"'))

export const updateCollection = defineTool({
  name: 'update_collection',

  description:
    'Rename a variable collection, or add, rename, and delete its modes, such as a Dark mode. Returns its modes with their IDs. A new mode starts with the default mode’s values; deleting the default mode makes the next one the default.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Collection ID')),
    name: v.optional(v.pipe(v.string(), v.description('New collection name'))),
    add_modes: v.optional(v.pipe(v.array(v.string()), v.description('Names of modes to add')), []),
    rename_modes: v.optional(
      v.pipe(
        v.array(
          v.strictObject({
            mode: modeRefSchema,
            name: v.pipe(v.string(), v.description('New mode name'))
          })
        ),
        v.description('Modes to rename')
      ),
      []
    ),
    delete_modes: v.optional(
      v.pipe(
        v.array(modeRefSchema),
        v.description('Modes to delete, with their values; a collection keeps at least one')
      ),
      []
    )
  }),
  execute: (figma, { id, name, add_modes, rename_modes, delete_modes }) => {
    const collection = figma.variables.getVariableCollectionById(id)
    const stored = graphOf(figma).variableCollections.get(id)
    if (!collection || !stored) return { error: `Collection "${id}" not found` }
    if (name?.trim() === '') return { error: 'Collection name cannot be empty' }
    if ([...add_modes, ...rename_modes.map((rename) => rename.name)].some((mode) => !mode.trim()))
      return { error: 'Mode name cannot be empty' }

    // Every mode is found by the name it has now, before any of them changes.
    const renames: Array<[string, string]> = []
    for (const rename of rename_modes) {
      const modeId = findModeId(stored, rename.mode)
      if (typeof modeId !== 'string') return modeId
      renames.push([modeId, rename.name])
    }
    const deleted = new Set<string>()
    for (const ref of delete_modes) {
      const modeId = findModeId(stored, ref)
      if (typeof modeId !== 'string') return modeId
      deleted.add(modeId)
    }
    if (deleted.size === stored.modes.length + add_modes.length)
      return { error: 'A collection keeps at least one mode; add another with add_modes' }

    if (name !== undefined) collection.name = name
    for (const mode of add_modes) collection.addMode(mode)
    for (const [modeId, mode] of renames) collection.renameMode(modeId, mode)
    for (const modeId of deleted) collection.removeMode(modeId)
    return {
      id,
      name: collection.name,
      modes: collection.modes,
      defaultModeId: collection.defaultModeId
    }
  }
})

export const deleteCollection = defineTool({
  name: 'delete_collection',

  description: 'Delete a variable collection and all its variables.',
  execution: { kind: 'sync', mutation: 'document' },
  input: v.strictObject({
    id: v.pipe(v.string(), v.description('Collection ID'))
  }),
  execute: (figma, { id }) => {
    const collection = figma.variables.getVariableCollectionById(id)
    if (!collection) return { error: `Collection "${id}" not found` }
    collection.remove()
    return { deleted: id }
  }
})
