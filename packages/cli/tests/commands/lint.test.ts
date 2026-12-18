import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { figThumbnailSize } from '#cli-tests/helpers/fig'
import { runCLI } from '#cli-tests/helpers/run'

import { BUILTIN_IO_FORMATS, IORegistry } from '@open-pencil/core/io'
import { SceneGraph } from '@open-pencil/scene-graph'

import { loadDocument, populateWholeDocument } from '#cli/headless'
setDefaultTimeout(60_000)
describe('lint CLI', () => {
  test('--fix --output saves a thumbnail of the fixed layers', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'open-pencil-lint-'))
    const htmlPath = join(dir, 'tall.html')
    const figPath = join(dir, 'tall.fig')
    const fixedPath = join(dir, 'fixed.fig')
    await writeFile(htmlPath, '<div style="width:100px;height:400px;background:#000"></div>')
    expect((await runCLI(['import', htmlPath, '-o', figPath])).exitCode).toBe(0)

    await runCLI(['lint', figPath, '--fix', '-o', fixedPath])

    const { width, height } = figThumbnailSize(await readFile(fixedPath))
    expect(width / height).toBeCloseTo(100 / 400, 2)
  })
})

describe('lint --fix', () => {
  test('instances follow the components a fix changes, as after an edit in the app', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'open-pencil-lint-sync-'))
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const component = graph.createNode('COMPONENT', pageId, { name: 'Card', width: 40, height: 40 })
    graph.createNode('RECTANGLE', component.id, { name: 'Fill', width: 10.4, height: 10 })
    const instance = graph.createInstance(component.id, pageId, { x: 100 })
    if (!instance) throw new Error('No instance')
    const figPath = join(dir, 'card.fig')
    const fixedPath = join(dir, 'fixed.fig')
    await Bun.write(
      figPath,
      (await new IORegistry(BUILTIN_IO_FORMATS).writeDocument('fig', graph)).data
    )

    await runCLI(['lint', figPath, '--fix', '-o', fixedPath])

    const fixed = await loadDocument(fixedPath)
    populateWholeDocument(fixed)
    const widths = [...fixed.getAllNodes()]
      .filter((node) => node.name === 'Fill')
      .map((node) => node.width)
    expect(widths).toEqual([10, 10])
  })
})
