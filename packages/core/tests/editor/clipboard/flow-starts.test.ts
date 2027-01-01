import { afterEach, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { buildFigmaClipboardHTML } from '@open-pencil/core/clipboard'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { expectDefined } from '@open-pencil/test-support/assert'

let editor: Editor

afterEach(() => editor.dispose())

test('a frame pasted beside the one it was copied from starts no flow', async () => {
  await initCodec()
  editor = createEditor()
  const flowStart = { name: 'Flow 1', description: '', order: 'a' }
  const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, { flowStart })
  const html = expectDefined(await buildFigmaClipboardHTML([frame], editor.graph))
  await editor.pasteFromHTML(html)
  const pasted = expectDefined(editor.graph.getNode([...editor.state.selectedIds][0]))
  expect(pasted.id).not.toBe(frame.id)
  expect(pasted.flowStart).toBeNull()
  expect(editor.graph.getNode(frame.id)?.flowStart).toEqual(flowStart)
})
