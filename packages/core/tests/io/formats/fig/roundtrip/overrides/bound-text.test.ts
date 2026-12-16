import { beforeAll, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { fontManager } from '@open-pencil/core/text'
import { parseFigBuffer } from '@open-pencil/fig'
import { symbolOverridesOf } from '@open-pencil/fig/instance-overrides'
import { initCodec, type NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { readFixtureArrayBuffer } from '@open-pencil/test-support/paths'

import { cloneSceneGraphForFigExport } from '#core/kiwi/fig/parse/transfer'

beforeAll(async () => {
  await initCodec()
  const inter = expectDefined(await fontManager.fetchBundledFont('/InterVariable.ttf'))
  await fontManager.markLoaded('Inter', 'Regular', inter)
})

// The fixture has a button, a card inheriting its label and a card with its own label.
const button = '9:1466'
const inherited = '9:1469'
const local = '9:1472'
const variableId = '9:1461'

function label(graph: SceneGraph, id: string) {
  let node = expectDefined(graph.getNode(id))
  while (node.type !== 'TEXT') node = expectDefined(graph.getChildren(node.id)[0])
  return node
}

for (const mode of ['regular', 'full']) {
  const open = () => parseFigFile(readFixtureArrayBuffer('variable-override-precedence.fig'))
  async function save(graph: SceneGraph) {
    const bytes = await exportFigFile(mode === 'full' ? cloneSceneGraphForFigExport(graph) : graph)
    const { nodeChanges } = parseFigBuffer(bytes.slice().buffer)
    const overrides = (id: string) => {
      const record = expectDefined(nodeChanges.find((n) => n.guid && guidToString(n.guid) === id))
      const changes: readonly NodeChange[] = symbolOverridesOf(record)
      return changes.flatMap(({ textData }) => (textData ? [textData] : []))
    }
    return { reopened: await parseFigFile(bytes.slice().buffer), overrides }
  }

  test(`${mode} save sizes ranges and lines for the fallback, not the variable's value`, async () => {
    let graph = await open()
    new FigmaAPI(graph).wrapNode(label(graph, button).id).setRangeFontSize(0, 3, 20)
    for (const value of ['Next', 'One\nTwo']) {
      const variable = expectDefined(new FigmaAPI(graph).variables.getVariableById(variableId))
      for (const id of Object.keys(variable.valuesByMode)) variable.setValueForMode(id, value)
      graph.updateNode(button, { opacity: value === 'Next' ? 0.8 : 0.6 })
      const { reopened, overrides } = await save(graph)
      const [data] = overrides(button)
      expect(data.characters).toBe('Learn more')
      expect(data.characterStyleIDs).toHaveLength('Learn more'.length)
      expect(data.lines).toHaveLength(1)
      graph = reopened
      const text = label(graph, button)
      expect(text.text).toBe(value)
      expect(text.boundVariables.text).toBe(variableId)
      expect(text.styleRuns[0].style.fontSize).toBe(20)
    }
  })

  test(`${mode} save uses the nested button's fallback when only the range changes`, async () => {
    const graph = await open()
    const text = label(graph, inherited)
    new FigmaAPI(graph).wrapNode(text.id).setRangeFontSize(0, 3, 20)
    const { reopened, overrides } = await save(graph)
    const [data] = overrides(inherited)
    expect(data.characters).toBe('Learn more')
    expect(data.characterStyleIDs).toHaveLength('Learn more'.length)
    expect(label(reopened, inherited).text).toBe('Button-sm')
    expect(label(reopened, inherited).styleRuns[0].style.fontSize).toBe(20)
  })

  test(`${mode} save leaves inherited text on the button that supplied it`, async () => {
    const graph = await open()
    graph.updateNode(inherited, { opacity: 0.8 })
    const { reopened, overrides } = await save(graph)
    expect(overrides(inherited)).toEqual([])
    expect(overrides(local).map((data) => data.characters)).toEqual(['Different'])
    expect(label(reopened, inherited).text).toBe('Button-sm')
    expect(label(reopened, local).text).toBe('Button-sm')
  })

  test(`${mode} save drops the old fallback when a label is unbound and cleared`, async () => {
    const graph = await open()
    const text = new FigmaAPI(graph).wrapNode(label(graph, local).id)
    text.setBoundVariable('characters', null)
    text.characters = ''
    const { reopened, overrides } = await save(graph)
    expect(overrides(local).map((data) => data.characters)).toEqual([''])
    expect(label(reopened, local).boundVariables.text).toBeUndefined()
    expect(label(reopened, local).text).toBe('')
    expect(label(reopened, inherited).text).toBe('Button-sm')
  })

  test(`${mode} save uses the latest edit when rebinding a label before saving`, async () => {
    let graph = await open()
    const api = new FigmaAPI(graph)
    const text = api.wrapNode(label(graph, local).id)
    text.setBoundVariable('characters', null)
    text.characters = 'Demo\nlabel'
    text.setRangeFontSize(0, 3, 19)
    text.setBoundVariable('characters', expectDefined(api.variables.getVariableById(variableId)))
    for (const opacity of [0.7, 0.8]) {
      graph.updateNode(local, { opacity })
      const { reopened, overrides } = await save(graph)
      const [data] = overrides(local)
      expect(data.characters).toBe('Demo\nlabel')
      expect(data.lines).toHaveLength(2)
      expect(data.characterStyleIDs).toHaveLength('Demo\nlabel'.length)
      graph = reopened
      expect(label(graph, local).text).toBe('Button-sm')
      expect(label(graph, local).boundVariables.text).toBe(variableId)
    }
    const variable = expectDefined(new FigmaAPI(graph).variables.getVariableById(variableId))
    for (const id of Object.keys(variable.valuesByMode)) variable.setValueForMode(id, 'Updated')
    expect(label(graph, local).text).toBe('Updated')
    expect((await save(graph)).overrides(local)[0].characters).toBe('Demo\nlabel')
  })
}
