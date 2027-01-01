import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { readCodeLink } from '@open-pencil/scene-graph/code-components'

test('a main component keeps its code link through a .fig save, and undo takes it off', async () => {
  await initCodec()
  const editor = createEditor()
  const button = editor.graph.createNode('COMPONENT', editor.state.currentPageId, {
    name: 'Button'
  })
  const link = {
    path: 'src/ui/Button.tsx',
    export: 'Button',
    repository: 'https://github.com/acme/app'
  }
  editor.setCodeLink(button.id, link)

  const reopened = await parseFigFile((await exportFigFile(editor.graph)).slice().buffer)
  const saved = [...reopened.nodes.values()].find((node) => node.name === 'Button')
  expect(saved && readCodeLink(saved)).toEqual(link)

  editor.undoAction()
  expect(readCodeLink(editor.graph.getNode(button.id) ?? button)).toBeNull()
})
