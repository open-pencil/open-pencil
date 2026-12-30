import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'

import { renameCollection } from '#core/tools/variables/collections'

describe('variable collection rename tool', () => {
  test('renaming a collection keeps its ID and changes its name', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const figma = new FigmaAPI(graph)
    expect(await renameCollection.execute(figma, { id: collection.id, name: 'Palette' })).toEqual({
      id: collection.id,
      name: 'Palette'
    })
    expect(graph.variableCollections.get(collection.id)?.name).toBe('Palette')
  })

  test('another collection may share the new name', async () => {
    const graph = new SceneGraph()
    const first = graph.createCollection('Theme')
    const second = graph.createCollection('Palette')
    const figma = new FigmaAPI(graph)
    expect(await renameCollection.execute(figma, { id: second.id, name: 'Theme' })).toEqual({
      id: second.id,
      name: 'Theme'
    })
    expect(graph.variableCollections.get(first.id)?.name).toBe('Theme')
    expect(graph.variableCollections.get(second.id)?.name).toBe('Theme')
  })

  test('renaming with an unknown ID reports it and changes nothing', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    expect(
      await renameCollection.execute(figma, { id: 'VariableCollectionID:9:9', name: 'X' })
    ).toEqual({
      error: 'Collection "VariableCollectionID:9:9" not found'
    })
  })

  test('renaming a collection refuses an empty or blank name and changes nothing', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const figma = new FigmaAPI(graph)
    for (const name of ['', '   ', '\t\n']) {
      expect(await renameCollection.execute(figma, { id: collection.id, name })).toEqual({
        error: 'Collection name cannot be empty'
      })
    }
    expect(graph.variableCollections.get(collection.id)?.name).toBe('Theme')
  })

  test('renaming a library collection is refused and changes nothing', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Tokens')
    collection.key = 'library-collection'
    const figma = new FigmaAPI(graph)
    expect(
      await renameCollection.execute(figma, { id: collection.id, name: 'Other' })
    ).toMatchObject({ error: expect.stringContaining('Cannot edit a remote variable collection') })
    expect(graph.variableCollections.get(collection.id)?.name).toBe('Tokens')
  })
})
