import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import {
  nextLintIgnores,
  partitionIgnoredFindings,
  readLintIgnores,
  writeLintIgnores
} from '@open-pencil/core/lint'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { OPEN_PENCIL_PLUGIN_ID } from '@open-pencil/scene-graph/plugin-data'
import { expectDefined } from '@open-pencil/test-support/assert'
import { uint8ArrayToArrayBuffer } from '@open-pencil/test-support/paths'

function documentWithLayers() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const card = graph.createNode('FRAME', pageId, { name: 'Card' })
  const label = graph.createNode('TEXT', card.id, { name: 'Label', text: 'Label' })
  return { graph, card, label }
}

describe('lint ignores', () => {
  test('are stored on the document node and read back', () => {
    const { graph, card, label } = documentWithLayers()
    expect(readLintIgnores(graph)).toEqual([])

    const ignores = [
      { nodeId: label.id, ruleId: 'color-contrast' },
      { nodeId: card.id, ruleId: 'prefer-auto-layout' }
    ]
    writeLintIgnores(graph, ignores)
    expect(readLintIgnores(graph)).toEqual(ignores)

    writeLintIgnores(graph, [])
    expect(graph.getNode(graph.rootId)?.pluginData).toEqual([])
  })

  test('skip malformed entries one by one', () => {
    const { graph, label } = documentWithLayers()
    const root = graph.getNode(graph.rootId)
    if (!root) {
      throw new Error('A document has a root')
    }
    const stored = [{ nodeId: label.id, ruleId: 'min-text-size' }, { nodeId: 7 }, 'text']
    graph.updateNode(root.id, {
      pluginData: [
        { pluginId: OPEN_PENCIL_PLUGIN_ID, key: 'lintIgnores', value: JSON.stringify(stored) }
      ]
    })
    expect(readLintIgnores(graph)).toEqual([{ nodeId: label.id, ruleId: 'min-text-size' }])
  })

  test('hide only the rule they name on the layer they name', () => {
    const findings = [
      { nodeId: 'a', ruleId: 'color-contrast', message: 'first' },
      { nodeId: 'a', ruleId: 'min-text-size', message: 'second' },
      { nodeId: 'b', ruleId: 'color-contrast', message: 'third' }
    ]
    const [ignored, shown] = partitionIgnoredFindings(findings, [
      { nodeId: 'a', ruleId: 'color-contrast' }
    ])
    expect(ignored.map(({ message }) => message)).toEqual(['first'])
    expect(shown.map(({ message }) => message)).toEqual(['second', 'third'])
  })

  test('tell a rule and layer apart when either holds a colon', () => {
    const onPrefixedRule = { nodeId: '2', ruleId: 'sample-rule:0', message: 'first' }
    const onColonLayer = { nodeId: '0:2', ruleId: 'sample-rule', message: 'second' }

    const [ignored, shown] = partitionIgnoredFindings(
      [onPrefixedRule, onColonLayer],
      [{ nodeId: '0:2', ruleId: 'sample-rule' }]
    )
    expect(ignored.map(({ message }) => message)).toEqual(['second'])
    expect(shown.map(({ message }) => message)).toEqual(['first'])

    const both = [
      { nodeId: '2', ruleId: 'sample-rule:0' },
      { nodeId: '0:2', ruleId: 'sample-rule' }
    ]
    expect(nextLintIgnores([], both, true)).toEqual(both)
  })

  test('add and remove without duplicates, keeping ignores on layers not loaded', () => {
    const contrast = { nodeId: 'shown', ruleId: 'color-contrast' }
    const unloaded = { nodeId: 'unloaded', ruleId: 'color-contrast' }

    const added = nextLintIgnores([unloaded, contrast], [contrast], true)
    expect(added).toEqual([unloaded, contrast])

    const layout = { nodeId: 'shown', ruleId: 'prefer-auto-layout' }
    expect(nextLintIgnores(added, [layout], true)).toEqual([unloaded, contrast, layout])
    expect(nextLintIgnores([contrast, layout], [contrast], false)).toEqual([layout])
  })
})

describe('ignoring in the editor', () => {
  let editor: Editor | undefined
  afterEach(() => editor?.dispose())

  test('is one undo step and reports how many findings changed', () => {
    editor = createEditor()
    const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, { name: 'Card' })
    const finding = { nodeId: frame.id, ruleId: 'no-empty-frames' }

    expect(editor.setLintIgnored([finding, finding], true)).toBe(1)
    expect(editor.setLintIgnored([finding], true)).toBe(0)
    expect(readLintIgnores(editor.graph)).toEqual([finding])

    editor.undo.undo()
    expect(readLintIgnores(editor.graph)).toEqual([])
    editor.undo.redo()
    expect(readLintIgnores(editor.graph)).toEqual([finding])

    expect(editor.setLintIgnored([finding], false)).toBe(1)
    expect(readLintIgnores(editor.graph)).toEqual([])
  })

  test('undo and redo leave an ignore another person made meanwhile', () => {
    editor = createEditor()
    const { graph } = editor
    const frame = graph.createNode('FRAME', editor.state.currentPageId, { name: 'Card' })
    const mine = { nodeId: frame.id, ruleId: 'no-empty-frames' }
    const theirs = { nodeId: frame.id, ruleId: 'no-default-names' }

    editor.setLintIgnored([mine], true)
    graph.runOutsideEdits(() => writeLintIgnores(graph, [...readLintIgnores(graph), theirs]))

    editor.undo.undo()
    expect(readLintIgnores(graph)).toEqual([theirs])
    editor.undo.redo()
    expect(readLintIgnores(graph)).toEqual([theirs, mine])
  })

  type AgentEdit = {
    outcome: 'finish' | 'fail'
    write: (graph: SceneGraph, nodeId: string) => void
  }

  function agentEditMeetingAPeerIgnore({ outcome, write }: AgentEdit) {
    editor = createEditor()
    const current = editor
    const { graph } = current
    const frame = graph.createNode('FRAME', current.state.currentPageId, { name: 'Card' })
    const theirs = { nodeId: frame.id, ruleId: 'no-default-names' }
    const agentWrote = Promise.withResolvers<undefined>()
    const peerIgnored = Promise.withResolvers<undefined>()

    const edit = current.recordEditAsync({ label: 'Agent' }, async () => {
      write(graph, frame.id)
      agentWrote.resolve(undefined)
      await peerIgnored.promise
      if (outcome === 'fail') {
        throw new Error('agent failed')
      }
    })
    const settled = agentWrote.promise.then(async () => {
      graph.runOutsideEdits(() => writeLintIgnores(graph, [...readLintIgnores(graph), theirs]))
      peerIgnored.resolve(undefined)
      await edit.catch(() => undefined)
    })
    return { editor: current, graph, theirs, settled }
  }

  const note = { pluginId: 'helper', key: 'note', value: 'draft' }

  function writeNote(graph: SceneGraph) {
    const root = expectDefined(graph.getNode(graph.rootId))
    graph.updateNode(root.id, { pluginData: [...root.pluginData, note] })
  }

  test('undoing an agent edit that wrote document plugin data keeps an ignore made meanwhile', async () => {
    const {
      editor: current,
      graph,
      theirs,
      settled
    } = agentEditMeetingAPeerIgnore({
      outcome: 'finish',
      write: writeNote
    })
    await settled

    current.undo.undo()
    expect(readLintIgnores(graph)).toEqual([theirs])
    expect(graph.getNode(graph.rootId)?.pluginData).not.toContainEqual(note)
  })

  test('rolling back an agent edit that wrote document plugin data keeps an ignore made meanwhile', async () => {
    const { graph, theirs, settled } = agentEditMeetingAPeerIgnore({
      outcome: 'fail',
      write: writeNote
    })
    await settled

    expect(readLintIgnores(graph)).toEqual([theirs])
    expect(graph.getNode(graph.rootId)?.pluginData).not.toContainEqual(note)
  })

  test('undoing an agent ignore keeps an ignore another person made meanwhile', async () => {
    const {
      editor: current,
      graph,
      theirs,
      settled
    } = agentEditMeetingAPeerIgnore({
      outcome: 'finish',
      write: (target, nodeId) => writeLintIgnores(target, [{ nodeId, ruleId: 'no-empty-frames' }])
    })
    await settled
    expect(readLintIgnores(graph)).toHaveLength(2)

    current.undo.undo()
    expect(readLintIgnores(graph)).toEqual([theirs])
  })
})

describe('lint ignores in a .fig file', () => {
  beforeAll(async () => {
    await initCodec()
  })

  test('travel with the file and still name the same layer', async () => {
    const { graph, label } = documentWithLayers()
    writeLintIgnores(graph, [{ nodeId: label.id, ruleId: 'color-contrast' }])

    const reopened = await parseFigFile(uint8ArrayToArrayBuffer(await exportFigFile(graph)))
    const [ignore] = readLintIgnores(reopened)
    expect(ignore?.ruleId).toBe('color-contrast')
    expect(reopened.getNode(ignore?.nodeId ?? '')?.name).toBe('Label')
  })

  test('on a page not loaded yet survive an ignore on the shown page', async () => {
    const graph = new SceneGraph()
    const first = graph.getPages()[0]
    const second = graph.addPage('Second')
    const shown = graph.createNode('TEXT', first.id, { name: 'Shown', text: 'Shown' })
    const later = graph.createNode('TEXT', second.id, { name: 'Later', text: 'Later' })
    const unloaded = { nodeId: later.id, ruleId: 'color-contrast' }
    writeLintIgnores(graph, [unloaded])

    const bytes = await exportFigFile(graph)
    const reopened = await parseFigFile(uint8ArrayToArrayBuffer(bytes), { populate: 'first-page' })
    expect(reopened.getNode(later.id)).toBeUndefined()

    const editor = createEditor({ graph: reopened })
    try {
      editor.setLintIgnored([{ nodeId: shown.id, ruleId: 'min-text-size' }], true)
      expect(readLintIgnores(editor.graph)).toEqual([
        unloaded,
        { nodeId: shown.id, ruleId: 'min-text-size' }
      ])
    } finally {
      editor.dispose()
    }
  })
})
