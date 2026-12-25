import { describe, expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'

describe('plugin data', () => {
  test('styles, variables and collections keep it as nodes do', () => {
    const api = createAPI()
    const collection = api.variables.createVariableCollection('Tokens')
    const variable = api.variables.createVariable('gap', collection, 'FLOAT')
    for (const target of [api.createPaintStyle(), variable, collection, api.createFrame()]) {
      target.setPluginData('own', '1')
      target.setSharedPluginData('tokens', 'source', 'v')
      expect([target.getPluginData('own'), target.getPluginDataKeys()]).toEqual(['1', ['own']])
      expect([
        target.getSharedPluginData('tokens', 'source'),
        target.getSharedPluginData('tokens', 'missing'),
        target.getSharedPluginDataKeys('tokens')
      ]).toEqual(['v', '', ['source']])
      target.setSharedPluginData('tokens', 'source', '')
      expect(target.getSharedPluginDataKeys('tokens')).toEqual([])
    }
  })

  test('a private key that looks like shared or OpenPencil’s own data stays private', () => {
    const { variables } = createAPI()
    const collection = variables.createVariableCollection('Tokens')
    const keys = ['token', 'open-pencil/bar', 'script:x']
    for (const key of keys) collection.setPluginData(key, `value of ${key}`)
    expect(collection.getPluginDataKeys()).toEqual(keys)
    expect(keys.map((key) => collection.getPluginData(key))).toEqual(
      keys.map((key) => `value of ${key}`)
    )
    expect(collection.getSharedPluginData('open-pencil', 'bar')).toBe('')
    for (const key of keys) collection.setPluginData(key, '')
    expect(collection.getPluginDataKeys()).toEqual([])
  })

  test('refuses a namespace or value as Figma does', () => {
    const frame = createAPI().createFrame()
    expect(() => frame.getSharedPluginData('ab', 'k')).toThrow(
      'in getSharedPluginData: The namespace must be at least 3 characters'
    )
    expect(() => frame.setSharedPluginData('my-plugin', 'k', 'v')).toThrow(
      'in setSharedPluginData: The namespace can only consist of alphanumeric characters, _ or .'
    )
    // A script is not type-checked, so it can pass any value.
    expect(() => Reflect.apply(frame.setSharedPluginData, frame, ['tokens', 'k', 5])).toThrow(
      'in setSharedPluginData: Property "value" failed validation: Expected string, received number'
    )
  })
})
