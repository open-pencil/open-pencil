import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { componentTree, fileComponents, variantMatrix } from '@/app/libraries/browser/tree'

function file() {
  const graph = new SceneGraph()
  const first = graph.getPages()[0]
  graph.updateNode(first.id, { name: 'Components' })
  const second = graph.addPage('Icons')
  const set = graph.createNode('COMPONENT_SET', first.id, {
    name: 'Forms/Button',
    componentPropertyDefinitions: [
      {
        id: 'type',
        name: 'Type',
        type: 'VARIANT',
        defaultValue: 'Primary',
        variantOptions: ['Primary', 'Secondary']
      },
      {
        id: 'state',
        name: 'State',
        type: 'VARIANT',
        defaultValue: 'Default',
        variantOptions: ['Default', 'Hover']
      }
    ]
  })
  for (const [type, state] of [
    ['Primary', 'Default'],
    ['Primary', 'Hover'],
    ['Secondary', 'Hover']
  ])
    graph.createNode('COMPONENT', set.id, {
      name: `Type=${type}, State=${state}`,
      componentPropertyValues: { Type: type, State: state }
    })
  const input = graph.createNode('COMPONENT', first.id, { name: 'Forms/Input' })
  const badge = graph.createNode('COMPONENT', first.id, { name: 'Badge' })
  const star = graph.createNode('COMPONENT', second.id, { name: 'Star' })
  graph.createNode('COMPONENT', first.id, {
    name: 'Library copy',
    librarySource: {
      identity: { libraryId: 'library', assetKey: 'key', revisionId: 'revision' },
      sourceNodeId: null,
      readOnly: true
    }
  })
  const hidden = graph.addPage('Library')
  graph.updateNode(hidden.id, { internalOnly: true })
  graph.createNode('COMPONENT', hidden.id, { name: 'Materialized' })
  return { graph, set, input, badge, star }
}

describe('component browser tree', () => {
  test('lists sets and standalone components, not variants, library copies, or hidden pages', () => {
    const { graph, set, input, badge, star } = file()
    expect(fileComponents(graph).map((node) => node.id)).toEqual([
      set.id,
      input.id,
      badge.id,
      star.id
    ])
  })

  test('groups by page in page order, then by name prefix', () => {
    const { graph } = file()
    const tree = componentTree(graph, fileComponents(graph), '', 'en')
    expect(
      tree.map((page) => ({
        name: page.name,
        groups: page.groups.map((group) => [group.name, group.items.map((item) => item.label)])
      }))
    ).toEqual([
      {
        name: 'Components',
        groups: [
          ['', ['Badge']],
          ['Forms', ['Button', 'Input']]
        ]
      },
      { name: 'Icons', groups: [['', ['Star']]] }
    ])
  })

  test('a query keeps components whose full name holds it', () => {
    const { graph } = file()
    const tree = componentTree(graph, fileComponents(graph), 'forms/b', 'en')
    expect(tree.flatMap((page) => page.groups.flatMap((group) => group.items))).toHaveLength(1)
  })
})

describe('variant matrix', () => {
  test('puts the last property across and leaves a missing combination empty', () => {
    const { graph, set } = file()
    const matrix = variantMatrix(graph, set)
    expect(matrix?.rowLabel).toBe('Type')
    expect(matrix?.columnLabel).toBe('State')
    expect(matrix?.columns).toEqual(['Default', 'Hover'])
    expect(
      matrix?.rows.map((row) => [row.label, row.cells.map((cell) => cell?.name ?? null)])
    ).toEqual([
      ['Primary', ['Type=Primary, State=Default', 'Type=Primary, State=Hover']],
      ['Secondary', [null, 'Type=Secondary, State=Hover']]
    ])
  })

  test('a set with one property has a single row', () => {
    const graph = new SceneGraph()
    const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, { name: 'Toggle' })
    for (const value of ['On', 'Off'])
      graph.createNode('COMPONENT', set.id, {
        name: `Value=${value}`,
        componentPropertyValues: { Value: value }
      })
    const matrix = variantMatrix(graph, set)
    expect(matrix?.rowLabel).toBe('')
    expect(matrix?.columns).toEqual(['On', 'Off'])
    expect(matrix?.rows).toHaveLength(1)
  })

  test('lists only the rows a sparse set uses', () => {
    const graph = new SceneGraph()
    const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, { name: 'Flags' })
    const names = Array.from({ length: 12 }, (_, index) => `P${index}`)
    for (const index of [0, 1]) {
      const values = Object.fromEntries(
        names.map((name, at) => [name, at === index ? 'on' : 'off'])
      )
      graph.createNode('COMPONENT', set.id, {
        name: `Flag ${index}`,
        componentPropertyValues: values
      })
    }
    expect(variantMatrix(graph, set)?.rows).toHaveLength(2)
  })

  test('a set with two variants of the same values has no matrix', () => {
    const graph = new SceneGraph()
    const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, { name: 'Twins' })
    for (const name of ['Value=A', 'Value=A copy'])
      graph.createNode('COMPONENT', set.id, { name, componentPropertyValues: { Value: 'A' } })
    expect(variantMatrix(graph, set)).toBeNull()
  })
})
