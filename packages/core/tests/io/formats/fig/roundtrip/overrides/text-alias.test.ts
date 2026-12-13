import { beforeAll, describe, expect, test } from 'bun:test'

import { archiveOfRecords } from '#core-tests/helpers/fig/archive'

import { FigmaAPI, type FigmaInstanceNode } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { parseFigBuffer } from '@open-pencil/fig'
import {
  symbolOverridesOf,
  type ComponentPropAssignment
} from '@open-pencil/fig/instance-overrides'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { guid } from '@open-pencil/test-support/fig/guid'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive/access'

beforeAll(async () => {
  await initCodec()
})

const assetRef = { key: 'title-token', version: 'v1' }
const alias = { dataType: 'ALIAS', resolvedDataType: 'TEXT_DATA', value: { alias: { assetRef } } }
const fallback = { textValue: { characters: '' } }
const title = 'Title#1:8'
const show = 'Show#1:9'

function records(
  nested: boolean,
  assignment: ComponentPropAssignment,
  variant = false
): NodeChange[] {
  const under = (id: number) => ({ guid: guid(id), position: '!' })
  const consumes = (variableField: string, id: number) => ({
    entries: [
      {
        variableField,
        variableData: { dataType: 'PROP_REF', value: { propRefValue: { defId: guid(id) } } }
      }
    ]
  })
  const componentPropAssignments = [{ defID: guid(8), ...assignment }]
  const definitions = [
    {
      id: guid(variant ? 18 : 8),
      type: 'TEXT',
      name: 'Title',
      initialValue: { textValue: { characters: 'Default' } }
    },
    { id: guid(variant ? 19 : 9), type: 'BOOL', name: 'Show', initialValue: { boolValue: true } }
  ]
  return [
    { guid: guid(0), type: 'DOCUMENT' },
    { guid: guid(1), type: 'CANVAS', parentIndex: under(0) },
    ...(variant
      ? [
          {
            guid: guid(15),
            type: 'FRAME',
            isStateGroup: true,
            parentIndex: under(1),
            componentPropDefs: [
              ...definitions,
              {
                id: guid(20),
                type: 'VARIANT',
                name: 'Size',
                initialValue: { textValue: { characters: 'Small' } }
              }
            ]
          }
        ]
      : []),
    {
      guid: guid(2),
      type: 'SYMBOL',
      parentIndex: under(variant ? 15 : 1),
      ...(variant && {
        name: 'Size=Small',
        variantPropSpecs: [{ propDefId: guid(20), value: 'Small' }]
      }),
      componentPropDefs: variant
        ? [
            { id: guid(8), parentPropDefId: guid(18) },
            { id: guid(9), parentPropDefId: guid(19) }
          ]
        : definitions
    },
    {
      guid: guid(3),
      type: 'TEXT',
      parentIndex: under(2),
      opacity: 0.75,
      textData: { characters: 'Default' },
      parameterConsumptionMap: {
        entries: [
          ...consumes('TEXT_DATA', 8).entries,
          {
            variableField: 'FONT_SIZE',
            variableData: {
              dataType: 'ALIAS',
              resolvedDataType: 'FLOAT',
              value: { alias: { guid: guid(16) } }
            }
          }
        ]
      }
    },
    {
      guid: guid(10),
      type: 'RECTANGLE',
      parentIndex: under(2),
      parameterConsumptionMap: consumes('VISIBLE', 9)
    },
    {
      guid: guid(4),
      type: 'FRAME',
      parentIndex: under(1),
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: guid(11) }, variableModeID: guid(14) }]
      }
    },
    {
      guid: guid(5),
      type: 'INSTANCE',
      name: 'Placed',
      parentIndex: under(4),
      symbolData: nested
        ? {
            symbolID: guid(6),
            symbolOverrides: [{ guidPath: { guids: [guid(7)] }, componentPropAssignments }]
          }
        : { symbolID: guid(2) },
      componentPropAssignments: nested ? undefined : componentPropAssignments
    },
    ...(variant
      ? [
          {
            guid: guid(21),
            type: 'SYMBOL',
            name: 'Size=Large',
            parentIndex: under(15),
            componentPropDefs: [
              { id: guid(22), parentPropDefId: guid(18) },
              { id: guid(23), parentPropDefId: guid(19) }
            ],
            variantPropSpecs: [{ propDefId: guid(20), value: 'Large' }]
          },
          {
            guid: guid(24),
            type: 'TEXT',
            parentIndex: under(21),
            textData: { characters: 'Default' },
            parameterConsumptionMap: consumes('TEXT_DATA', 22)
          },
          {
            guid: guid(25),
            type: 'RECTANGLE',
            parentIndex: under(21),
            parameterConsumptionMap: consumes('VISIBLE', 23)
          }
        ]
      : []),
    { guid: guid(6), type: 'SYMBOL', parentIndex: under(1) },
    { guid: guid(7), type: 'INSTANCE', parentIndex: under(6), symbolData: { symbolID: guid(2) } },
    {
      guid: guid(11),
      type: 'VARIABLE_SET',
      parentIndex: under(1),
      variableSetModes: [
        { id: guid(13), name: 'Light' },
        { id: guid(14), name: 'Dark' }
      ]
    },
    {
      guid: guid(16),
      type: 'VARIABLE',
      parentIndex: under(1),
      variableResolvedType: 'FLOAT',
      variableSetID: { guid: guid(11) },
      variableDataValues: {
        entries: [13, 14].map((mode) => ({
          modeID: guid(mode),
          variableData: { dataType: 'FLOAT', value: { floatValue: 20 } }
        }))
      }
    },
    {
      guid: guid(12),
      type: 'VARIABLE',
      parentIndex: under(1),
      ...assetRef,
      variableResolvedType: 'STRING',
      variableSetID: { guid: guid(11) },
      variableDataValues: {
        entries: [
          { modeID: guid(13), variableData: { dataType: 'STRING', value: { textValue: 'Light' } } },
          { modeID: guid(14), variableData: { dataType: 'STRING', value: { textValue: 'Dark' } } }
        ]
      }
    }
  ] as NodeChange[]
}

function placement(graph: SceneGraph, nested: boolean) {
  const api = new FigmaAPI(graph)
  const root = expectDefined([...graph.getAllNodes()].find((node) => node.name === 'Placed'))
  const instance = nested ? graph.getChildren(root.id)[0] : root
  const children = graph.getChildren(instance.id)
  const label = expectDefined(children.find((child) => child.type === 'TEXT'))
  const icon = expectDefined(children.find((child) => child.type === 'RECTANGLE'))
  return {
    root: api.wrapNode(root.id),
    instance: api.wrapNode(instance.id) as FigmaInstanceNode,
    label,
    icon,
    api
  }
}

function savedTitle(bytes: ArrayBuffer, nested: boolean) {
  const root = expectDefined(
    parseFigBuffer(bytes).nodeChanges.find((node) => node.name === 'Placed')
  )
  const assignments = nested
    ? symbolOverridesOf(root).find(
        ({ guidPath }) => guidPath?.guids?.length === 1 && guidPath.guids[0].localID === 7
      )?.componentPropAssignments
    : (root.componentPropAssignments as ComponentPropAssignment[] | undefined)
  const titles = assignments?.filter((item) => item.defID?.localID === 8)
  expect(titles).toHaveLength(1)
  return expectDefined(titles?.[0])
}

test('a blank replacing an inherited alias survives reset and does not change the template', async () => {
  const input = records(true, { value: fallback, varValue: alias })
  const root = expectDefined(input.find((node) => node.guid?.localID === 5))
  const source = expectDefined(input.find((node) => node.guid?.localID === 7))
  source.componentPropAssignments = symbolOverridesOf(root)[0].componentPropAssignments
  root.symbolData = { symbolID: guid(6) }
  let graph = await parseFigFile(archiveOfRecords(input), { populate: 'all' })
  const placed = placement(graph, true)
  expect(placed.label.text).toBe('Dark')
  placed.instance.setProperties({ [title]: '' })
  placed.root.resetOverrides()
  expect(placed.label.text).toBe('')
  expect(placed.label.boundVariables.text).toBeUndefined()
  for (let save = 0; save < 2; save++) {
    const bytes = (await exportFigFile(graph)).slice().buffer
    expect(savedTitle(bytes, true).varValue?.dataType).toBe('STRING')
    graph = await parseFigFile(bytes, { populate: 'all' })
    const { label } = placement(graph, true)
    expect(label.text).toBe('')
    expect(label.boundVariables.text).toBeUndefined()
    expect(graph.getChildren('1:7').find((node) => node.type === 'TEXT')?.boundVariables.text).toBe(
      '1:12'
    )
  }
})

test('switching variants replays the alias instead of authoring its fallback', async () => {
  const graph = await parseFigFile(
    archiveOfRecords(records(false, { value: fallback, varValue: alias }, true)),
    { populate: 'all' }
  )
  const { instance } = placement(graph, false)
  instance.setProperties({ Size: 'Large' })
  const { label } = placement(graph, false)
  expect(label.text).toBe('Dark')
  expect(label.boundVariables.text).toBe('1:12')
  const bytes = (await exportFigFile(graph)).slice().buffer
  const saved = expectDefined(
    parseFigBuffer(bytes).nodeChanges.find((node) => node.guid?.localID === 5)
  )
  expect(saved.componentPropAssignments).toEqual([
    { defID: guid(22), value: fallback, varValue: alias }
  ])
})

for (const nested of [false, true]) {
  describe(`${nested ? 'nested' : 'direct'} text property alias`, () => {
    async function open(
      assignment: ComponentPropAssignment = { value: fallback, varValue: alias }
    ) {
      const graph = await parseFigFile(archiveOfRecords(records(nested, assignment)), {
        populate: 'all'
      })
      const placed = placement(graph, nested)
      expect(placed.label.text).toBe('Dark')
      expect(placed.label.boundVariables.text).toBe('1:12')
      return { graph, ...placed }
    }

    async function checkSaves(graph: SceneGraph, text: string, linked: boolean, visible: boolean) {
      for (let save = 0; save < 2; save++) {
        const bytes = (await exportFigFile(graph)).slice().buffer
        const saved = savedTitle(bytes, nested)
        if (linked) expect(saved.varValue).toEqual(alias)
        else {
          expect(saved.value).toEqual({ textValue: { characters: text } })
          expect(saved.varValue).toEqual({
            dataType: 'STRING',
            resolvedDataType: 'STRING',
            value: { textValue: text }
          })
        }
        graph = await parseFigFile(bytes, { populate: 'all' })
        const { label, icon } = placement(graph, nested)
        expect(label.text).toBe(text)
        if (linked) expect(label.boundVariables.text).toBe('1:12')
        else expect(label.boundVariables.text).toBeUndefined()
        expect(label.boundVariables.fontSize).toBe('1:16')
        expect(label.componentPropertyReferences).toEqual([{ propertyId: '1:8', field: 'TEXT' }])
        expect(label.opacity).toBe(0.75)
        expect(icon.visible).toBe(visible)
      }
    }

    test('changing a sibling boolean leaves the assignment linked', async () => {
      const { graph, instance, icon } = await open()
      instance.setProperties({ [show]: false })
      expect(icon.visible).toBe(false)
      await checkSaves(graph, 'Dark', true, false)
    })

    test('an empty text cache carried alongside the alias stays a cache', async () => {
      const cached = { ...alias, value: { ...alias.value, textDataValue: { characters: '' } } }
      const { graph, instance } = await open({ varValue: cached })
      instance.setProperties({ [show]: false })
      const bytes = (await exportFigFile(graph)).slice().buffer
      expect(savedTitle(bytes, nested)).toEqual({ defID: guid(8), varValue: cached })
    })

    test('an unresolved token stays linked when a sibling changes, even with no visible text', async () => {
      const missing = {
        ...alias,
        value: { alias: { assetRef: { key: 'missing', version: 'v0' } } }
      }
      let graph = await parseFigFile(
        archiveOfRecords(records(nested, { value: fallback, varValue: missing })),
        { populate: 'all' }
      )
      placement(graph, nested).instance.setProperties({ [show]: false })
      for (let save = 0; save < 2; save++) {
        const bytes = (await exportFigFile(graph)).slice().buffer
        expect(savedTitle(bytes, nested).varValue).toEqual(missing)
        graph = await parseFigFile(bytes, { populate: 'all' })
        expect(placement(graph, nested).label.text).toBe('')
      }
    })

    test('full export keeps a GUID-only alias even if the token also has a library key', async () => {
      const byId = { ...alias, value: { alias: { guid: guid(12) } } }
      let { graph } = await open({ value: fallback, varValue: byId })
      for (let save = 0; save < 2; save++) {
        releaseFigArchive(graph)
        const bytes = (await exportFigFile(graph)).slice().buffer
        expect(savedTitle(bytes, nested).varValue).toEqual(byId)
        graph = await parseFigFile(bytes, { populate: 'all' })
        expect(placement(graph, nested).label.text).toBe('Dark')
      }
    })

    test('a variant assigns the linked copy and edits only the property named on its set', async () => {
      let graph = await parseFigFile(archiveOfRecords(records(nested, { varValue: alias }, true)), {
        populate: 'all'
      })
      for (const linked of [true, false]) {
        const { instance } = placement(graph, nested)
        instance.setProperties(linked ? { 'Show#1:19': false } : { 'Title#1:18': '' })
        const bytes = (await exportFigFile(graph)).slice().buffer
        const saved = savedTitle(bytes, nested)
        if (linked) {
          expect(saved.varValue).toEqual(alias)
          expect(saved.value).toBeUndefined()
        } else expect(saved.varValue?.dataType).toBe('STRING')
        graph = await parseFigFile(bytes, { populate: 'all' })
        const { label, icon } = placement(graph, nested)
        expect(label.text).toBe(linked ? 'Dark' : '')
        expect(label.componentPropertyReferences).toEqual([{ propertyId: '1:18', field: 'TEXT' }])
        expect(icon.visible).toBe(false)
      }
    })

    test('editing a duplicate does not mutate the original assignment or its other bindings', async () => {
      const { graph, instance, label, api } = await open()
      const source = expectDefined(graph.getNode(instance.id))
      const original = source.componentPropertyTextAliases
      const before = structuredClone(original)
      const copy = expectDefined(graph.cloneTree(source.id, expectDefined(source.parentId)))
      expect(copy.componentPropertyTextAliases['1:8'].assetRef).not.toBe(original['1:8'].assetRef)
      const duplicate = api.wrapNode(copy.id) as FigmaInstanceNode
      duplicate.setProperties({ [title]: '' })
      const copyLabel = expectDefined(
        graph.getChildren(copy.id).find((node) => node.type === 'TEXT')
      )
      expect(copyLabel.boundVariables.text).toBeUndefined()
      expect(copyLabel.boundVariables.fontSize).toBe('1:16')
      expect(original).toEqual(before)
      expect(source.componentPropertyTextAliases).toEqual(before)
      expect(label.text).toBe('Dark')
      expect(label.boundVariables.text).toBe('1:12')
    })

    for (const text of ['', 'Edited']) {
      test(`an explicit ${JSON.stringify(text)} replaces the alias, even across a mode change`, async () => {
        const { graph, instance, label, root } = await open()
        instance.setProperties({ [title]: text })
        root.setExplicitVariableModeForCollection('1:11', '1:13')
        expect(label.text).toBe(text)
        expect(label.boundVariables.text).toBeUndefined()
        expect(label.boundVariables.fontSize).toBe('1:16')
        await checkSaves(graph, text, false, true)
      })
    }

    test('reset removes a layer override but keeps the text and boolean properties', async () => {
      const { graph, root, label, instance, api, icon } = await open()
      instance.setProperties({ [show]: false })
      api.wrapNode(label.id).opacity = 0.25
      expect(label.opacity).toBe(0.25)
      root.resetOverrides()
      expect(label.opacity).toBe(0.75)
      expect(icon.visible).toBe(false)
      expect(label.text).toBe('Dark')
      expect(label.boundVariables.text).toBe('1:12')
      root.setExplicitVariableModeForCollection('1:11', '1:13')
      expect(label.text).toBe('Light')
      await checkSaves(graph, 'Light', true, false)
    })
  })
}
