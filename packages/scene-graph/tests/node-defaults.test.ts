import { describe, expect, test } from 'bun:test'

import type { SceneNode } from '@open-pencil/scene-graph'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

describe('createDefaultNode', () => {
  test('new layers own their metadata and share frozen empty collections', () => {
    const first = createDefaultNode(() => 'first', 'RECTANGLE')
    const second = createDefaultNode(() => 'second', 'RECTANGLE')
    expect(second.source).not.toBe(first.source)
    expect(second.source.fig).not.toBe(first.source.fig)
    expect(second.instanceOverrides).not.toBe(first.instanceOverrides)
    for (const empty of [first.childIds, first.boundVariables, first.source.editedFields]) {
      expect(Object.isFrozen(empty)).toBe(true)
    }
    expect(second.childIds).toBe(first.childIds)
    expect(() => first.childIds.push('child')).toThrow(TypeError)
    expect(Reflect.set(first.boundVariables, 'width', 'variable')).toBe(false)

    // A layer's lists and records are replaced, never edited in place.
    first.childIds = ['child']
    first.source.editedFields = ['width']
    first.source.fig.rawNodeFields = { test: true }
    first.instanceOverrides.self.set('width', 200)
    first.instanceOverrides.descendants.set('child', new Map([['height', 300]]))
    first.boundVariables = { width: 'variable' }
    first.pluginRelaunchData = [
      { pluginId: 'plugin', command: 'command', message: 'message', isDeleted: false }
    ]

    const later = createDefaultNode(() => 'later', 'RECTANGLE')
    for (const node of [second, later]) {
      expect(node.childIds).toEqual([])
      expect(node.source.editedFields).toEqual([])
      expect(node.source.fig.rawNodeFields).toEqual({})
      expect(node.instanceOverrides.self.size).toBe(0)
      expect(node.instanceOverrides.descendants.size).toBe(0)
      expect(node.boundVariables).toEqual({})
      expect(node.pluginRelaunchData).toEqual([])
    }
  })

  test('text paints are independent and type defaults survive alternating kinds', () => {
    const first = createDefaultNode(() => 'first', 'TEXT')
    const line = createDefaultNode(() => 'line', 'LINE')
    const second = createDefaultNode(() => 'second', 'TEXT')
    const rectangle = createDefaultNode(() => 'rect', 'RECTANGLE')
    first.fills[0].opacity = 0.5

    expect(first.fills).not.toBe(second.fills)
    expect(second.fills[0].opacity).toBe(1)
    expect(second.strokeAlign).toBe('OUTSIDE')
    expect(second.name).toBe('Text')
    expect(line.strokeAlign).toBe('CENTER')
    expect(rectangle.strokeAlign).toBe('INSIDE')
    expect(rectangle.fills).toEqual([])
  })

  test('caller overrides replace defaults, including generated identity and collections', () => {
    let generated = 0
    const childIds = ['child']
    const node = createDefaultNode(() => String(++generated), 'TEXT', {
      id: 'imported',
      name: 'Imported label',
      childIds,
      fills: [],
      strokeAlign: 'CENTER',
      booleanOperation: 'SUBTRACT'
    })

    expect(generated).toBe(1)
    expect(node.id).toBe('imported')
    expect(node.name).toBe('Imported label')
    expect(node.childIds).toBe(childIds)
    expect(node.fills).toEqual([])
    expect(node.strokeAlign).toBe('CENTER')
    expect(node.booleanOperation).toBe('SUBTRACT')
  })

  test('imported fields keep their values and ownership without mutating the input', () => {
    const imported = createDefaultNode(() => 'imported', 'TEXT')
    imported.source.editedFields = ['width']
    imported.instanceOverrides.self.set('width', 240)
    imported.variableBindingScales = { width: 2 }
    const before = structuredClone(imported)
    Object.freeze(imported)

    const node = createDefaultNode(() => 'generated', 'RECTANGLE', imported)
    expect(node).not.toBe(imported)
    for (const key of Object.keys(imported) as Array<keyof SceneNode>) {
      expect(node[key], key).toBe(imported[key])
    }
    expect(imported).toEqual(before)
  })

  test('motion fields are owned per layer and later layers keep the defaults', () => {
    const first = createDefaultNode(() => 'first', 'FRAME', { name: 'Named', x: 12 })
    Reflect.set(first.keyframeTracks, 'opacity', 'track')
    Reflect.set(first.motionPresets, 0, 'preset')

    const later = createDefaultNode(() => 'later', 'FRAME')
    expect(later.keyframeTracks).not.toBe(first.keyframeTracks)
    expect(later.motionPresets).not.toBe(first.motionPresets)
    expect(later.keyframeTracks).toEqual({})
    expect(later.motionPresets).toEqual([])
    expect(later.name).toBe('Frame')
    expect(later.x).toBe(0)
  })

  test('a layer copied to another thread and back comes back as the same layer', () => {
    const original = createDefaultNode(() => 'sent', 'TEXT', {
      name: 'Label',
      childIds: ['child'],
      boundVariables: { width: 'variable' }
    })
    const received = structuredClone([original, createDefaultNode(() => 'other', 'FRAME')])[0]

    const node = createDefaultNode(() => received.id, received.type, received)
    expect(Object.keys(node)).toEqual(Object.keys(original))
    expect(node).toEqual(original)
    for (const key of ['strokes', 'effects', 'componentPropertyValues'] as const) {
      expect(node[key], key).toBe(original[key])
      expect(node[key], key).not.toBe(received[key])
    }
    expect(node.source.editedFields).toBe(original.source.editedFields)
    expect(node.childIds).toBe(received.childIds)
  })
})
