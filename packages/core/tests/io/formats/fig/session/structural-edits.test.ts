import { expect, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { createFigDocumentSession } from '@open-pencil/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

for (const mutation of ['delete', 'reorder', 'add'] as const) {
  test(`later loads preserve live ${mutation} of component children`, async () => {
    await initCodec()
    const source = new SceneGraph()
    const first = source.getPages()[0]
    const second = source.addPage('Second')
    const component = source.createNode('COMPONENT', first.id)
    source.createNode('RECTANGLE', component.id, { name: 'A' })
    source.createNode('RECTANGLE', component.id, { name: 'B' })
    source.createInstance(component.id, second.id)
    const bytes = await exportFigFile(source)
    const session = createFigDocumentSession(bytes.buffer as ArrayBuffer)
    session.loadPage(session.pages[0].id)
    const live = [...session.graph.getAllNodes()].find((node) => node.type === 'COMPONENT')
    if (!live) throw new Error('Missing component')
    if (mutation === 'delete') session.graph.deleteNode(live.childIds[0])
    else if (mutation === 'reorder') session.graph.insertChildAt(live.childIds[1], live.id, 0)
    else session.graph.createNode('ELLIPSE', live.id, { name: 'C' })
    const before = structuredClone([...session.graph.nodes])
    session.loadPage(session.pages[1].id)
    expect(session.loadedPageIds.has(session.pages[1].id)).toBe(true)
    const after = session.graph.getNode(live.id)
    if (mutation === 'delete') expect(after?.childIds).toHaveLength(1)
    else if (mutation === 'add') {
      expect(after?.childIds).toHaveLength(3)
      const placed = [...session.graph.getAllNodes()].find(
        (node) => node.type === 'INSTANCE' && node.parentId === session.graph.getPages()[1].id
      )
      expect(placed && session.graph.getChildren(placed.id).map((node) => node.name)).toEqual([
        'A',
        'B',
        'C'
      ])
    } else expect(after?.childIds).toEqual(before.find(([id]) => id === live.id)?.[1].childIds)
  })
}

test('a later page follows an instance detached inside its component, and the file saves', async () => {
  await initCodec()
  const source = new SceneGraph()
  const first = source.getPages()[0]
  const icon = source.createNode('COMPONENT', first.id, { name: 'Icon' })
  source.createNode('ELLIPSE', icon.id, { name: 'Glyph' })
  const button = source.createNode('COMPONENT', first.id, { name: 'Button' })
  source.createInstance(icon.id, button.id, { name: 'Detached' })
  source.createInstance(button.id, source.addPage('Later').id, { name: 'Placed' })
  const bytes = await exportFigFile(source)
  const graph = await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
  const nested = [...graph.getAllNodes()].find((node) => node.name === 'Detached')
  graph.detachInstance(nested?.id ?? '')

  const saved = await exportFigFile(graph)
  const reopened = await parseFigFile(saved.slice().buffer, { populate: 'all' })
  const placed = [...reopened.getAllNodes()].find((node) => node.name === 'Placed')
  const [copy] = reopened.getChildren(placed?.id ?? '')
  expect([copy.name, copy.type]).toEqual(['Detached', 'FRAME'])
  expect(reopened.getChildren(copy.id).map((node) => node.name)).toEqual(['Glyph'])
})
