import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { readSpecMarkdown } from '@open-pencil/core/specs'
import { readSpecBlock, withSpecBlock } from '@open-pencil/scene-graph/specs'
import { DEADLINE_MS, sleep, withDeadline } from '@open-pencil/std/timing'

type Editor = ReturnType<typeof createEditor>

/** Waits until the block shows `words` and records them, as Comark writes and the block draws. */
function settle(editor: Editor, id: string, words: string): Promise<void> {
  const settled = () => {
    const node = editor.graph.getNode(id)
    return node?.text === words && readSpecBlock(node)?.source === words
  }
  // A local probe: Comark's writes and the redraw finish within it or not at all.
  return withDeadline(DEADLINE_MS.probe, async (signal) => {
    while (!settled()) await sleep(0, signal)
  })
}

/** A collaborator's Markdown for the block arriving, as a room applies it. */
function peerSource(editor: Editor, id: string, source: string) {
  editor.graph.applyPeerChangesDuring(() => {
    const node = editor.graph.getNode(id)
    const recorded = node ? readSpecBlock(node) : null
    if (!node || !recorded) throw new Error('Missing block')
    editor.graph.updateNode(id, { pluginData: withSpecBlock(node, { ...recorded, source }) })
  })
}

async function placed(editor: Editor) {
  const pageId = editor.state.currentPageId
  const spec = await editor.placeSpecMarkdown(pageId, { x: 0, y: 0 }, 'Pay now\n')
  const [block] = editor.graph.getChildren(spec.id)
  return { spec, block }
}

test("a collaborator's words that arrive while typing here is recorded both stay", async () => {
  const editor = createEditor()
  const { spec, block } = await placed(editor)
  editor.graph.updateNode(block.id, { text: 'Please pay now' })
  // The recorder starts once this turn ends; the collaborator's Markdown lands while Comark writes.
  await Promise.resolve()
  await Promise.resolve()
  peerSource(editor, block.id, 'Pay now, today')
  await settle(editor, block.id, 'Please pay now, today')
  expect(await readSpecMarkdown(editor.graph, spec)).toBe('Please pay now, today\n')
  editor.dispose()
})

test("a collaborator's words that arrive before typing here is recorded both stay", async () => {
  const editor = createEditor()
  const { spec, block } = await placed(editor)
  editor.graph.updateNode(block.id, { text: 'Please pay now' })
  // Arrives in the same turn, before the recorder starts reading the block.
  peerSource(editor, block.id, 'Pay now, today')
  await settle(editor, block.id, 'Please pay now, today')
  expect(await readSpecMarkdown(editor.graph, spec)).toBe('Please pay now, today\n')
  editor.dispose()
})
