import { expect, test } from 'bun:test'

import { fillStyleOnlyRootSnapshots } from '#pixso/forward/fill-snapshots.mjs'

const guid = (localID) => ({ sessionID: 0, localID })
const style = {
  guid: guid(1),
  styleType: 'FILL',
  fillPaints: [{ type: 'SOLID', color: { r: 1, g: 2, b: 3, a: 255 } }]
}
const master = {
  guid: guid(2),
  parentIndex: { guid: guid(0) },
  type: 'SYMBOL',
  inheritFillStyleID: style.guid,
  fillPaints: style.fillPaints
}
const root = { guidPath: { guids: [master.guid] }, inheritFillStyleID: style.guid, fillPaints: [] }
const instance = {
  guid: guid(3),
  parentIndex: { guid: guid(0) },
  type: 'INSTANCE',
  inheritFillStyleID: style.guid,
  symbolData: { symbolID: master.guid, symbolOverrides: [root] }
}
const records = () => structuredClone([style, master, instance])

test('adds a snapshot for a verified style-only override without changing the claim', () => {
  const nodes = records()
  expect(fillStyleOnlyRootSnapshots(nodes)).toEqual(['0:3'])
  expect(nodes[2].fillPaints).toEqual(nodes[0].fillPaints)
  expect(nodes[2].fillPaints).not.toBe(nodes[0].fillPaints)
  expect(nodes[2].symbolData.symbolOverrides).toEqual([root])
  expect(fillStyleOnlyRootSnapshots(nodes)).toEqual([])
})

for (const [name, breakProof] of [
  [
    'explicit empty paint array',
    (nodes) => {
      nodes[2].fillPaints = []
    }
  ],
  [
    'master names another style',
    (nodes) => {
      nodes[1].inheritFillStyleID = guid(8)
    }
  ],
  [
    'master paint differs',
    (nodes) => {
      nodes[1].fillPaints = []
    }
  ],
  [
    'style is missing',
    (nodes) => {
      nodes[0].guid = guid(8)
    }
  ],
  [
    'style is deleted',
    (nodes) => {
      nodes[0].isSoftDeleted = true
    }
  ],
  [
    'placement declares modes',
    (nodes) => {
      nodes[2].variableModeBySetMap = { entries: [{}] }
    }
  ],
  [
    'an ancestor declares modes',
    (nodes) => {
      nodes[2].parentIndex = { guid: guid(8) }
      nodes.push({ guid: guid(8), variableModeBySetMap: { entries: [{}] } })
    }
  ],
  [
    'root supplies a new variable binding',
    (nodes) => {
      nodes[2].symbolData.symbolOverrides[0].variableConsumptionMap = { entries: [{}] }
    }
  ],
  [
    'parent address is missing',
    (nodes) => {
      delete nodes[2].parentIndex
    }
  ],
  [
    'parent record is missing',
    (nodes) => {
      nodes[2].parentIndex = { guid: guid(88) }
    }
  ],
  [
    'parent path cycles',
    (nodes) => {
      nodes[2].parentIndex = { guid: nodes[2].guid }
    }
  ],
  [
    'claim is on another layer',
    (nodes) => {
      nodes[2].symbolData.symbolOverrides[0].guidPath = { guids: [guid(9)] }
    }
  ],
  [
    'ambiguous root claim',
    (nodes) => {
      nodes[2].symbolData.symbolOverrides.push(root)
    }
  ],
  [
    'root explicitly clears the style',
    (nodes) => {
      delete nodes[2].symbolData.symbolOverrides[0].inheritFillStyleID
    }
  ]
]) {
  test(`does not add a snapshot with ${name}`, () => {
    const nodes = records()
    breakProof(nodes)
    const before = structuredClone(nodes)
    expect(fillStyleOnlyRootSnapshots(nodes)).toEqual([])
    expect(nodes).toEqual(before)
  })
}
