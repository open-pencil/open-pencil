import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { createLinter, lintIgnoresOf } from '@open-pencil/core/lint'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { OPEN_PENCIL_PLUGIN_ID } from '@open-pencil/scene-graph/plugin-data'
import { expectDefined } from '@open-pencil/test-support/assert'
import { uint8ArrayToArrayBuffer } from '@open-pencil/test-support/paths'

const EMPTY_FRAME = 'no-empty-frames'

/** Two empty frames, which the recommended rules report, one ignoring that rule. */
function twoEmptyFrames() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const kept = graph.createNode('FRAME', pageId, { name: 'Kept' })
  const ignoring = graph.createNode('FRAME', pageId, { name: 'Ignoring' })
  graph.updateNode(ignoring.id, { pluginData: ignoresEntry([EMPTY_FRAME]) })
  return { graph, pageId, kept, ignoring }
}

function ignoresEntry(value: unknown) {
  return [{ pluginId: OPEN_PENCIL_PLUGIN_ID, key: 'lintIgnores', value: JSON.stringify(value) }]
}

const recommended = () => createLinter({ preset: 'recommended' })

describe('the linter', () => {
  test('sets aside the findings of the rules a layer ignores, and leaves them out of counts', () => {
    const { graph, pageId, kept, ignoring } = twoEmptyFrames()

    const result = recommended().lintGraph(graph, [pageId])

    const empty = result.messages.filter(({ ruleId }) => ruleId === EMPTY_FRAME)
    expect(empty.map(({ nodeId }) => nodeId)).toEqual([kept.id])
    expect(result.infoCount).toBe(result.messages.filter((m) => m.severity === 'info').length)
    expect(result.ignored).toEqual([
      {
        nodeId: ignoring.id,
        ruleId: EMPTY_FRAME,
        severity: 'info',
        messages: [expect.objectContaining({ nodeId: ignoring.id, ruleId: EMPTY_FRAME })]
      }
    ])
  })

  test('lists an ignore its layer no longer needs, so it can still be taken back', () => {
    const { graph, pageId, ignoring } = twoEmptyFrames()
    graph.createNode('RECTANGLE', ignoring.id, { name: 'Content', width: 10, height: 10 })

    const { ignored } = recommended().lintGraph(graph, [pageId])

    expect(ignored).toEqual([
      { nodeId: ignoring.id, ruleId: EMPTY_FRAME, severity: 'info', messages: [] }
    ])
  })

  test('leaves out ignores of rules that are turned off', () => {
    const { graph, pageId } = twoEmptyFrames()

    const linter = createLinter({
      config: { extends: 'recommended', rules: { [EMPTY_FRAME]: 'off' } }
    })

    expect(linter.lintGraph(graph, [pageId]).ignored).toEqual([])
  })

  test('reads well-formed rule ids one by one, once each', () => {
    expect(lintIgnoresOf({ pluginData: ignoresEntry([EMPTY_FRAME, 3, '', EMPTY_FRAME]) })).toEqual([
      EMPTY_FRAME
    ])
    expect(lintIgnoresOf({ pluginData: ignoresEntry({ rule: EMPTY_FRAME }) })).toEqual([])
  })
})

describe('ignoring in the editor', () => {
  let editor: Editor | undefined
  afterEach(() => editor?.dispose())

  test('is one undo step and reports how many layers changed', () => {
    editor = createEditor()
    const pageId = editor.state.currentPageId
    const card = editor.graph.createNode('FRAME', pageId, { name: 'Card' })
    const badge = editor.graph.createNode('FRAME', pageId, { name: 'Badge' })
    const ignores = (id: string) => lintIgnoresOf(expectDefined(editor?.graph.getNode(id), id))
    const both = [
      { nodeId: card.id, ruleId: EMPTY_FRAME },
      { nodeId: badge.id, ruleId: EMPTY_FRAME }
    ]

    expect(editor.setLintIgnored([...both, both[0]], true)).toBe(2)
    expect(editor.setLintIgnored(both, true)).toBe(0)
    expect([ignores(card.id), ignores(badge.id)]).toEqual([[EMPTY_FRAME], [EMPTY_FRAME]])

    editor.undo.undo()
    expect([ignores(card.id), ignores(badge.id)]).toEqual([[], []])
    editor.undo.redo()
    expect(ignores(badge.id)).toEqual([EMPTY_FRAME])

    expect(editor.setLintIgnored([both[0]], false)).toBe(1)
    expect([ignores(card.id), ignores(badge.id)]).toEqual([[], [EMPTY_FRAME]])
  })

  test('goes with the layer when it is duplicated', () => {
    editor = createEditor()
    const card = editor.graph.createNode('FRAME', editor.state.currentPageId, { name: 'Card' })
    editor.setLintIgnored([{ nodeId: card.id, ruleId: EMPTY_FRAME }], true)

    editor.select([card.id])
    editor.duplicateSelected()

    const copy = editor.graph
      .getChildren(editor.state.currentPageId)
      .find((node) => node.name === 'Card' && node.id !== card.id)
    expect(copy && lintIgnoresOf(copy)).toEqual([EMPTY_FRAME])
  })
})

describe('ignores in a .fig file', () => {
  beforeAll(async () => {
    await initCodec()
  })

  test('stay on the layer they were made on', async () => {
    const { graph, ignoring, kept } = twoEmptyFrames()

    const reopened = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(graph)))

    expect(lintIgnoresOf(expectDefined(reopened.getNode(ignoring.id), 'ignoring'))).toEqual([
      EMPTY_FRAME
    ])
    expect(lintIgnoresOf(expectDefined(reopened.getNode(kept.id), 'kept'))).toEqual([])
  })
})
