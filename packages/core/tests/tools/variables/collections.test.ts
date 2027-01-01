import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'

import { updateCollection } from '#core/tools/variables/collections'

describe('update_collection', () => {
  test('renaming a collection keeps its ID and changes its name', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const figma = new FigmaAPI(graph)
    expect(
      await updateCollection.execute(figma, { id: collection.id, name: 'Palette' })
    ).toMatchObject({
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
    expect(await updateCollection.execute(figma, { id: second.id, name: 'Theme' })).toMatchObject({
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
      await updateCollection.execute(figma, { id: 'VariableCollectionID:9:9', name: 'X' })
    ).toEqual({
      error: 'Collection "VariableCollectionID:9:9" not found'
    })
  })

  test('renaming a collection refuses an empty or blank name and changes nothing', async () => {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const figma = new FigmaAPI(graph)
    for (const name of ['', '   ', '\t\n']) {
      expect(await updateCollection.execute(figma, { id: collection.id, name })).toEqual({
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
    expect(() => updateCollection.execute(figma, { id: collection.id, name: 'Other' })).toThrow(
      'in set_name: Cannot edit a remote variable collection'
    )
    expect(graph.variableCollections.get(collection.id)?.name).toBe('Tokens')
  })

  function theme() {
    const graph = new SceneGraph()
    const collection = graph.createCollection('Theme')
    const light = collection.defaultModeId
    graph.renameMode(collection.id, light, 'Light')
    const gap = graph.createVariable('gap', 'FLOAT', collection.id, 8)
    const figma = new FigmaAPI(graph)
    const update = (args: Omit<Parameters<typeof updateCollection.execute>[1], 'id'>) =>
      updateCollection.execute(figma, { id: collection.id, ...args })
    const modes = () => collection.modes.map((mode) => mode.name)
    return { collection, gap, light, update, modes }
  }

  test('an added mode starts with the default values, and the answer gives its ID', async () => {
    const { collection, gap, light, update } = theme()
    const result = await update({ add_modes: ['Dark'] })
    const dark = collection.modes[1].modeId
    expect(result).toEqual({
      id: collection.id,
      name: 'Theme',
      modes: [
        { modeId: light, name: 'Light' },
        { modeId: dark, name: 'Dark' }
      ],
      defaultModeId: light
    })
    expect(gap.valuesByMode).toEqual({ [light]: 8, [dark]: 8 })
  })

  test('modes are renamed by the names they had before the call, so two can swap', async () => {
    const { update, modes } = theme()
    await update({ add_modes: ['Dark'] })
    await update({
      rename_modes: [
        { mode: 'Light', name: 'Dark' },
        { mode: 'Dark', name: 'Light' }
      ]
    })
    expect(modes()).toEqual(['Dark', 'Light'])
  })

  test('deleting the default mode drops its values and makes the next one the default', async () => {
    const { collection, gap, light, update, modes } = theme()
    await update({ add_modes: ['Dark'], delete_modes: [light] })
    expect(modes()).toEqual(['Dark'])
    expect(collection.defaultModeId).toBe(collection.modes[0].modeId)
    expect(gap.valuesByMode).toEqual({ [collection.defaultModeId]: 8 })
  })

  test('a mode that replaces the default keeps the CSS the default held', async () => {
    const { collection, gap, light, update } = theme()
    gap.expressions = { [light]: { css: 'clamp(1rem, 4vw, 2rem)', resolved: 8 } }
    await update({ add_modes: ['Dark'], delete_modes: [light] })
    expect(gap.expressions[collection.defaultModeId]).toEqual({
      css: 'clamp(1rem, 4vw, 2rem)',
      resolved: 8
    })
  })

  test('a mode edit that cannot be made changes nothing else in the call', async () => {
    const { collection, update, modes } = theme()
    expect(await update({ name: 'Brand', delete_modes: ['Light'] })).toEqual({
      error: 'A collection keeps at least one mode; add another with add_modes'
    })
    expect(await update({ name: 'Brand', delete_modes: ['Night'] })).toEqual({
      error: 'Collection "Theme" has no mode "Night"; its modes: "Light"'
    })
    expect(await update({ name: 'Brand', add_modes: [' '] })).toEqual({
      error: 'Mode name cannot be empty'
    })
    expect(collection.name).toBe('Theme')
    expect(modes()).toEqual(['Light'])
  })
})
