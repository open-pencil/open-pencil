import { expect, setDefaultTimeout, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { requireBuiltWorkspacePackages } from '#cli-tests/helpers/paths'
import { parseMarkdown } from 'comark'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { createSpecNode, renderSpecMarkdown } from '@open-pencil/core/specs'
import { SceneGraph } from '@open-pencil/scene-graph'
import { temporaryFolder } from '@open-pencil/test-support/temporary-folder'

import { openPencil } from '#cli/comark/index'
requireBuiltWorkspacePackages()

setDefaultTimeout(60_000)

/** A document with a colour variable in a Brand collection, a Badge component, and a spec. */
async function documentFile(): Promise<string> {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const brand = graph.createCollection('Brand')
  graph.createVariable('color/ink', 'COLOR', brand.id, { r: 0.2, g: 0.4, b: 1, a: 1 })
  graph.createNode('COMPONENT', page, {
    name: 'Badge',
    x: 900,
    width: 60,
    height: 24,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  const spec = createSpecNode(graph, page, { name: 'Notes' })
  await renderSpecMarkdown(graph, spec.id, '# Release notes\n\nInk is :token{name="color/ink"}.\n')
  const path = join(await temporaryFolder('comark-documents'), 'design.fig')
  writeFileSync(path, await exportFigFile(graph))
  return path
}

test('Markdown draws what it names from a document: tokens, tables, instances, and specs', async () => {
  const markdown = [
    'Ink is :token{doc="design" name="color/ink"}.',
    '',
    '::instance{doc="design" component="Badge"}',
    '::',
    '',
    '::tokens{doc="design" collection="Brand"}',
    '::',
    '',
    '::spec{doc="design" name="Notes"}',
    '::',
    '',
    '::canvas{doc="design" node="Badge" height="240"}',
    '::',
    ''
  ].join('\n')
  const path = await documentFile()
  const tree = await parseMarkdown(markdown, {
    plugins: openPencil({ documents: { design: { path, url: '/designs/design.fig' } } })
  })
  const nodes = JSON.stringify(tree.nodes)
  expect(nodes).not.toMatch(/\["(token|tokens|instance|spec|canvas)"/)
  expect(nodes).toContain('"data-token":"color/ink"')
  expect(nodes).toContain('#3366FF')
  expect(nodes).toMatch(/\["img",\{"class":"op-spec-instance","src":"data:image\/png;base64,/)
  expect(nodes).toContain('["th",{},"Brand"]')
  expect(nodes).toContain('"data-spec":"Notes"')
  expect(nodes).toContain('Release notes')
  expect(nodes).toContain(
    '["open-pencil-canvas",{"class":"op-spec-canvas","src":"/designs/design.fig","node":"Badge","style":"height:240px"}]'
  )
})

test('a document the Markdown names but the options do not is an error', async () => {
  const parsing = parseMarkdown(':token{doc="other" name="x"}\n', {
    plugins: openPencil({ documents: {} })
  })
  expect(parsing).rejects.toThrow('No document is named "other"')
})

test('a ::canvas with no layer or a height that is not a number frames the page at the default height', async () => {
  const tree = await parseMarkdown('::canvas{doc="design" height="tall"}\n::\n', {
    plugins: openPencil({ documents: { design: { path: 'design.fig', url: '/design.fig' } } })
  })
  expect(tree.nodes).toEqual([
    ['open-pencil-canvas', { class: 'op-spec-canvas', src: '/design.fig', style: 'height:400px' }]
  ])
})
