import { expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { OpenPencilAPI } from '@open-pencil/core/openpencil-api'
import { readSpecMarkdown } from '@open-pencil/core/specs'
import { SceneGraph } from '@open-pencil/scene-graph'
import { MAX_SPEC_SOURCE_LENGTH } from '@open-pencil/scene-graph/specs'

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

test('a spec of Markdown past the limit is refused before it is placed', async () => {
  const graph = new SceneGraph()
  const openpencil = new OpenPencilAPI(new FigmaAPI(graph))
  const before = graph.getChildren(graph.getPages()[0].id).length
  expect(openpencil.createSpec('x'.repeat(MAX_SPEC_SOURCE_LENGTH + 1))).rejects.toThrow('at most')
  await openpencil.createSpec('x'.repeat(MAX_SPEC_SOURCE_LENGTH + 1)).catch(() => undefined)
  expect(graph.getChildren(graph.getPages()[0].id)).toHaveLength(before)
})
