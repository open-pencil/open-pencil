import { expect, test } from 'bun:test'

import { nestedText } from '#pixso/scene/nested-text.ts'
import type { PixsoLayer } from '#pixso/scene/wire.ts'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'

function layer(
  localID: number,
  kind: string,
  parent: PixsoLayer | undefined,
  raw: RuntimeMessage
): PixsoLayer {
  return {
    id: `1:${localID}`,
    parent: parent?.id,
    position: '',
    kind,
    raw: { guid: { sessionID: 1, localID }, ...raw }
  }
}

function propertyOwner(
  id: number,
  name: string,
  field: 'TEXT' | 'VISIBLE',
  initialValue: RuntimeMessage
) {
  const root = { sessionID: 1, localID: id + 2 }
  const alias = { sessionID: 1, localID: id + 3 }
  const set = layer(id, 'FRAME', undefined, {
    isStateGroup: true,
    componentPropDef: [{ id: root, name, type: field === 'TEXT' ? 'TEXT' : 'BOOL', initialValue }]
  })
  const owner = layer(id + 1, 'SYMBOL', set, {
    stackMode: 'VERTICAL',
    componentPropDef: [{ id: alias, parentPropDefId: root }]
  })
  const refs = [
    { defID: alias, componentPropNodeField: field === 'TEXT' ? 'TEXT_DATA' : 'VISIBLE' }
  ]
  return { set, owner, refs }
}

function nestedPlacement() {
  const visibility = propertyOwner(10, 'Show label', 'VISIBLE', { boolValue: true })
  const text = propertyOwner(20, 'Label', 'TEXT', { textValue: { characters: '' } })
  const size = { x: 80, y: 20 }
  const child = layer(30, 'TEXT', text.owner, {
    size,
    textData: { characters: '', layoutSize: size },
    componentPropRef: text.refs
  })
  const placement = layer(31, 'INSTANCE', visibility.owner, {
    name: 'Label placement',
    stackMode: 'VERTICAL',
    symbolData: {
      symbolOverrides: [{ guidPath: { guids: [text.owner.raw.guid] }, name: 'Label placement' }]
    },
    derivedSymbolData: [{ guidPath: { guids: [child.raw.guid] } }],
    componentPropRef: visibility.refs
  })
  const layers = new Map(
    [visibility.set, visibility.owner, text.set].map((item) => [item.id, item])
  )
  const children = new Map([[text.owner.id, [child]]])
  return { placement, master: text.owner, layers, children, child }
}

test('links inherited empty text and visibility to their respective sets', () => {
  const { placement, master, layers, children } = nestedPlacement()
  const proof = nestedText(placement, master, layers, children)
  expect(proof?.inherited).toBe(true)
  expect(proof?.text.definition).toMatchObject({ name: 'Label', defaultValue: '' })
  expect(proof?.visible.definition).toMatchObject({ name: 'Show label', defaultValue: 'true' })
  expect(proof?.text.set).not.toBe(proof?.visible.set)
})

test('an address-only cache cannot prove inheritance over a text binding', () => {
  const { placement, master, layers, children, child } = nestedPlacement()
  child.raw.parameterConsumptionMap = { entries: [] }
  expect(nestedText(placement, master, layers, children)).toBeUndefined()
})
