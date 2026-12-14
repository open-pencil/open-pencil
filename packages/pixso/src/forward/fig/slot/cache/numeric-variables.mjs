import { figInterchange } from '@open-pencil/fig/instance-overrides'
import { resolveVariableInModes } from '@open-pencil/scene-graph/variables'

import { slotGuidKey as key } from '../guid.mjs'

function isLibraryReference(asset) {
  if (typeof asset?.key !== 'string' || !asset.key) return false
  if (!Object.hasOwn(asset, 'version')) return Object.keys(asset).length === 1
  return (
    typeof asset.version === 'string' && asset.version.length > 0 && Object.keys(asset).length === 2
  )
}

export function createNumericVariableResolver(nodes, byId) {
  let resolveAsset
  function localReference(reference, collection) {
    if (reference && Object.keys(reference).length === 1) {
      if (key(reference.guid)) return key(reference.guid)
      const asset = reference.assetRef
      const library = isLibraryReference(asset)
      // A different library key excludes this collection even without a revision.
      if (library && collection && asset.key !== collection.key) return undefined
      if (library && asset.version) {
        resolveAsset ??= figInterchange.createResourceResolver(
          nodes.filter((n) => n.type === 'VARIABLE' || n.type === 'VARIABLE_SET')
        )
        // 0.16 rejects duplicates while indexing; 0.18 exposes all candidates.
        const ids = resolveAsset.candidates?.(reference) ?? [resolveAsset(reference)]
        if (ids.length === 1 && ids[0]) return ids[0]
      }
    }
    throw new Error('Geometry variables require an exact local reference')
  }
  function resolveNumericVariable(data, modeRecords) {
    const graph = { variables: new Map(), variableCollections: new Map() },
      visiting = new Set(),
      modes = new Map()
    function modeFor(collectionId) {
      if (modes.has(collectionId)) return modes.get(collectionId)
      const collection = byId.get(collectionId),
        declared = collection?.variableSetModes ?? []
      if (
        collection?.type !== 'VARIABLE_SET' ||
        collection.isDeleted ||
        !declared.length ||
        declared.some((mode) => !key(mode.id)) ||
        new Set(declared.map((mode) => key(mode.id))).size !== declared.length
      )
        throw new Error(`Invalid local variable collection ${collectionId}`)
      const positioned = declared.filter(
        (m) => typeof m.sortPosition === 'string' && m.sortPosition
      )
      const first = positioned.reduce(
        (a, b) => (!a || b.sortPosition < a.sortPosition ? b : a),
        null
      )
      let mode = key((first ?? declared[0]).id)
      for (const record of modeRecords) {
        const entries = record?.variableModeBySetMap?.entries ?? [],
          local = new Set()
        for (const entry of entries) {
          const id = localReference(entry.variableSetID, collection)
          if (id !== collectionId) continue
          if (local.has(id)) throw new Error(`Ambiguous inherited variable mode for ${id}`)
          local.add(id)
          const selected = key(entry.variableModeID)
          if (!selected || !declared.some((candidate) => key(candidate.id) === selected))
            throw new Error(`Unknown explicit variable mode for ${collectionId}`)
          mode = selected
        }
      }
      modes.set(collectionId, mode)
      graph.variableCollections.set(collectionId, { defaultModeId: key(declared[0].id) })
      return mode
    }
    function definition(entry) {
      if (
        !entry ||
        (entry.resolvedDataType !== undefined && entry.resolvedDataType !== 'FLOAT') ||
        !entry.value ||
        typeof entry.value !== 'object'
      )
        throw new Error('Geometry variable is not a numeric literal or alias')
      const type = entry.dataType ?? entry.resolvedDataType
      if (
        type === 'FLOAT' &&
        Object.keys(entry.value).length === 1 &&
        typeof entry.value.floatValue === 'number' &&
        Number.isFinite(entry.value.floatValue)
      )
        return entry.value.floatValue
      if (type === 'ALIAS' && Object.keys(entry.value).length === 1 && entry.value.alias) {
        const aliasId = localReference(entry.value.alias)
        collect(aliasId)
        return { aliasId }
      }
      throw new Error('Dynamic, remote or nonnumeric geometry variable')
    }
    function collect(id) {
      if (visiting.has(id) || visiting.size >= 64)
        throw new Error(`Cyclic or excessive geometry variable alias chain at ${id}`)
      if (graph.variables.has(id)) return
      const variable = byId.get(id)
      if (
        variable?.type !== 'VARIABLE' ||
        variable.isDeleted ||
        variable.variableResolvedType !== 'FLOAT'
      )
        throw new Error(`Missing or nonnumeric local geometry variable ${id}`)
      const collectionId = variable.variableSetID
        ? localReference(variable.variableSetID)
        : key(variable.parentIndex?.guid)
      const mode = modeFor(collectionId),
        values = (variable.variableDataValues?.entries ?? []).filter(
          (entry) => key(entry.modeID) === mode
        )
      if (values.length !== 1) throw new Error(`Missing or ambiguous selected mode value for ${id}`)
      visiting.add(id)
      try {
        graph.variables.set(id, {
          id,
          type: 'FLOAT',
          collectionId,
          valuesByMode: { [mode]: definition(values[0].variableData) }
        })
      } finally {
        visiting.delete(id)
      }
    }
    const value = definition(data)
    return typeof value === 'number' ? value : resolveVariableInModes(graph, value.aliasId, modeFor)
  }
  return resolveNumericVariable
}
