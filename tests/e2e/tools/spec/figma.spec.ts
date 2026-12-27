import { readFile } from 'node:fs/promises'

import { repoPath } from '@open-pencil/test-support/paths'

import { expect, test, useEditorSetupWithClear } from '#tests/e2e/fixtures'
import { specDriver } from '#tests/helpers/canvas/spec-driver'

const editor = useEditorSetupWithClear()
const spec = specDriver(() => editor.page)

test('blocks copied from a Figma Spec paste as a spec of their Markdown', async () => {
  // Recorded from a real copy in Figma Specs: HTML marked as its blocks, and their Markdown.
  const html = await readFile(repoPath('tests/fixtures/clipboard/figma-spec.html'), 'utf8')
  const markdown = await readFile(repoPath('tests/fixtures/clipboard/figma-spec.md'), 'utf8')
  await editor.page.evaluate(
    ({ html, markdown }) => {
      const data = new DataTransfer()
      data.setData('text/html', html)
      data.setData('text/plain', markdown)
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }))
    },
    { html, markdown }
  )
  await expect.poll(async () => (await spec.specs()).length).toBe(1)
  const [pasted] = await spec.specs()
  expect(pasted.blocks.map((block) => block.kind)).toEqual([
    'heading',
    'paragraph',
    'list',
    'list',
    'list',
    'quote',
    'code',
    'rule',
    'raw',
    'heading',
    'paragraph'
  ])
  expect(pasted.blocks[1]?.text).toBe('Pay the total now, please, with cash card or a link.')
})
