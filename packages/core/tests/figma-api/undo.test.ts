import { describe, expect, test } from 'bun:test'

import { createAPI } from '#core-tests/helpers/figma-api'
import { scriptResult } from '#core-tests/helpers/script'

import { recordScriptUndo } from '#core/editor/history/script'
import { graphOf } from '#core/figma-api/graph'
import { compileScript } from '#core/tools/analyze/eval/wrap'

describe('triggerUndo', () => {
  test('takes back what the script did since commitUndo, then the step before it', async () => {
    const names = await scriptResult(
      `
      const names = () => figma.currentPage.children.map((node) => node.name).join()
      const seen = []
      const kept = figma.createFrame()
      kept.name = 'kept'
      figma.commitUndo()
      kept.name = 'renamed'
      figma.createFrame().name = 'gone'
      seen.push(names())
      figma.triggerUndo()
      seen.push(names())
      figma.triggerUndo()
      seen.push(names())
      return seen
    `,
      createAPI()
    )
    expect(names).toEqual(['renamed,gone', 'kept', ''])
  })

  test('puts back variables and leaves the document as it was before the script', async () => {
    const api = createAPI()
    const frame = api.createFrame()
    const collection = api.variables.createVariableCollection('Tokens')
    await compileScript(`
      figma.variables.getVariableCollectionById(${JSON.stringify(collection.id)}).name = 'Other'
      figma.currentPage.children[0].remove()
      figma.triggerUndo()
    `)(api)
    expect(collection.name).toBe('Tokens')
    expect(frame.removed).toBe(false)
  })

  test('refuses a step whose layers were renamed while the script waited', () => {
    const api = createAPI()
    const graph = graphOf(api)
    const card = api.createRectangle()
    const other = api.createRectangle()
    const [cardId, otherId] = [card.id, other.id]
    const stop = recordScriptUndo(api, api.currentPage.id)
    card.x = 40
    api.commitUndo()
    graph.runOutsideEdits(() => {
      graph.renameNodes(new Map([[cardId, 'moved']]))
      graph.renameNodes(new Map([[otherId, cardId]]))
    })
    expect(() => api.triggerUndo()).toThrow('layers this script changed were replaced')
    stop()
    expect([graph.getNode(cardId)?.x, graph.getNode('moved')?.x]).toEqual([0, 40])
  })
})
