import { expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { OpenPencilAPI } from '@open-pencil/core/openpencil-api'
import { readSpecMarkdown } from '@open-pencil/core/specs'
import { SceneGraph } from '@open-pencil/scene-graph'

test('edit_spec refuses to draw over a block typed into while Comark read the spec', async () => {
  const graph = new SceneGraph()
  const openpencil = new OpenPencilAPI(new FigmaAPI(graph))
  const spec = await openpencil.createSpec('# Title\n\nBody\n')
  const body = graph.getChildren(spec.id)[1]
  const editing = openpencil.editSpecMarkdown(spec, '# Title', '# Heading')
  // Typed while the edit waits on Comark.
  graph.updateNode(body.id, { text: 'Revised body', styleRuns: [] })
  expect(editing).rejects.toThrow('changed while it was edited')
  await editing.catch(() => undefined)
  const node = graph.getNode(spec.id)
  if (!node) throw new Error('Missing spec')
  expect(await readSpecMarkdown(graph, node)).toBe('# Title\n\nRevised body\n')
})
