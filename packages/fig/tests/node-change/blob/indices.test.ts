import { describe, expect, test } from 'bun:test'

import { mapBlobIndices, shareMappedBlobIndices } from '@open-pencil/fig/node-change'

const bytes = new Uint8Array([1, 2])

/** A record with geometry citing blob 0 and a nested override citing blob 1. */
function record() {
  return {
    name: 'Path',
    fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: 0 }],
    vectorData: { vectorNetworkBlob: 0, normalizedSize: { x: 1, y: 1 } },
    symbolData: {
      symbolOverrides: [
        { guidPath: { guids: [{ sessionID: 1, localID: 2 }] }, fillGeometry: [{ commandsBlob: 1 }] }
      ]
    },
    pluginData: [{ key: 'still', value: 'a' }],
    image: { hash: bytes }
  }
}

/** Every object and array reachable from `value`, blob bytes aside. */
function containers(value: unknown, found = new Set<object>()): Set<object> {
  if (!value || typeof value !== 'object' || value instanceof Uint8Array) return found
  found.add(value)
  for (const child of Object.values(value)) containers(child, found)
  return found
}

describe('mapBlobIndices', () => {
  test('returns no object or array of its input, even when no index changes', () => {
    const input = record()
    const inputs = containers(input)
    for (const map of [(index: number) => index, (index: number) => index + 5]) {
      const output = mapBlobIndices(input, map)
      for (const item of containers(output)) expect(inputs.has(item)).toBe(false)
    }
  })

  test('maps every index and shares blob bytes', () => {
    const output = mapBlobIndices(record(), (index) => index + 5)
    expect(output.fillGeometry[0].commandsBlob).toBe(5)
    expect(output.vectorData.vectorNetworkBlob).toBe(5)
    expect(output.symbolData.symbolOverrides[0].fillGeometry[0].commandsBlob).toBe(6)
    expect(output.image.hash).toBe(bytes)
  })
})

describe('shareMappedBlobIndices', () => {
  test('returns its input when no index changes', () => {
    const input = record()
    expect(shareMappedBlobIndices(input, (index) => index)).toBe(input)
  })

  test('returns its input when a value in it is NaN', () => {
    const input = { ...record(), opacity: Number.NaN, stops: [Number.NaN] }
    expect(shareMappedBlobIndices(input, (index) => index)).toBe(input)
  })

  test('copies only the objects and arrays on the way to a changed index', () => {
    const input = record()
    const output = shareMappedBlobIndices(input, (index) => (index === 1 ? 7 : index))
    expect(output).not.toBe(input)
    expect(output.symbolData.symbolOverrides[0].fillGeometry[0].commandsBlob).toBe(7)
    expect(input.symbolData.symbolOverrides[0].fillGeometry[0].commandsBlob).toBe(1)
    expect(output.symbolData.symbolOverrides[0].guidPath).toBe(
      input.symbolData.symbolOverrides[0].guidPath
    )
    expect(output.fillGeometry).toBe(input.fillGeometry)
    expect(output.vectorData).toBe(input.vectorData)
    expect(output.pluginData).toBe(input.pluginData)
  })
})
