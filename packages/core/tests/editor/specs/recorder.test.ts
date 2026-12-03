import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { readSpecMarkdown } from '@open-pencil/core/specs'
import { readSpecBlock, withSpecBlock } from '@open-pencil/scene-graph/specs'

/** Lets Comark write the blocks typed into, and the editor draw what it recorded. */
async function settle(editor: ReturnType<typeof createEditor>, id: string, words: string) {
  for (let pass = 0; pass < 200; pass++) {
    const node = editor.graph.getNode(id)
    if (node?.text === words && readSpecBlock(node)?.source === words) return
    await new Promise((resolve) => {
      setTimeout(resolve, 1)
    })
  }
  throw new Error(`The block did not settle on ${words}`)
}

test("a collaborator's words that arrive while typing here is recorded both stay", async () => {
  const editor = createEditor()
  const spec = await editor.placeSpecMarkdown(
    editor.state.currentPageId,
    { x: 0, y: 0 },
    'Pay now\n'
  )
  const [block] = editor.graph.getChildren(spec.id)
  editor.graph.updateNode(block.id, { text: 'Please pay now' })
  // The recorder starts once this turn ends; the collaborator's Markdown lands while Comark writes.
  await Promise.resolve()
  await Promise.resolve()
  editor.graph.applyPeerChangesDuring(() => {
    const node = editor.graph.getNode(block.id)
    if (!node) throw new Error('Missing block')
    const recorded = readSpecBlock(node)
    if (!recorded) throw new Error('Missing record')
    editor.graph.updateNode(block.id, {
      pluginData: withSpecBlock(node, { ...recorded, source: 'Pay now, today' })
    })
  })
  await settle(editor, block.id, 'Please pay now, today')
  expect(await readSpecMarkdown(editor.graph, spec)).toBe('Please pay now, today\n')
  editor.dispose()
})
