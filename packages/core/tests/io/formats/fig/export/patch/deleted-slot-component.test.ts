import { expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, isFigPagePending, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

test('saves twice after deleting a main component used in an unopened slot', async () => {
  await initCodec()
  const source = new SceneGraph()
  const figma = new FigmaAPI(source)
  const originalPage = figma.currentPage.name
  const icon = figma.createComponent()
  icon.name = 'Icon'
  icon.appendChild(figma.createEllipse())
  const card = figma.createComponent()
  card.name = 'Card'
  card.createSlot()
  const screens = figma.createPage()
  screens.name = 'Screens'
  const instance = card.createInstance()
  screens.appendChild(instance)
  const slot = instance.children.find((child) => child.type === 'SLOT')
  if (!slot || slot.type !== 'SLOT') throw new Error('Missing Card slot')
  slot.appendChild(icon.createInstance())
  const unrelated = figma.createPage()
  unrelated.name = 'Unrelated'
  unrelated.appendChild(figma.createRectangle())

  const input = await exportFigFile(source)
  const graph = await parseFigFile(input.slice().buffer, { populate: 'first-page' })
  const page = graph.getPages().find((node) => node.name === 'Screens')
  const other = graph.getPages().find((node) => node.name === 'Unrelated')
  if (!page || !other) throw new Error('Missing fixture pages')
  expect(isFigPagePending(graph, page.id)).toBe(true)
  expect(isFigPagePending(graph, other.id)).toBe(true)
  graph.deleteNode(icon.id)

  for (let save = 0; save < 2; save++) {
    const output = await exportFigFile(graph)
    expect(isFigPagePending(graph, other.id)).toBe(true)
    const reopened = await parseFigFile(output.slice().buffer, { populate: 'all' })
    const original = reopened.getPages().find((node) => node.name === originalPage)
    const reopenedScreens = reopened.getPages().find((node) => node.name === 'Screens')
    expect(reopened.getChildren(original?.id ?? '').map((node) => node.name)).not.toContain('Icon')
    const [reopenedCard] = reopened.getChildren(reopenedScreens?.id ?? '')
    const [reopenedSlot] = reopened.getChildren(reopenedCard?.id ?? '')
    const [reopenedIcon] = reopened.getChildren(reopenedSlot?.id ?? '')
    expect(reopenedIcon?.type).toBe('INSTANCE')
    expect(reopened.getChildren(reopenedIcon?.id ?? '').map((node) => node.type)).toEqual([
      'ELLIPSE'
    ])
  }
})
