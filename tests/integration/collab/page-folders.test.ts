import { expect, test } from 'bun:test'

import { createPageFolder, getPageTree, movePageItem } from '@open-pencil/core'

import { withRoom } from '#tests/helpers/collab/theme-room'

test('peers exchange nested page folders and native page order alongside unrelated settings', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const [first] = host.graph.getPages()
    const second = host.graph.addPage('Draft')
    const outer = createPageFolder(host.graph, 'Project', null, 0, [first.id])
    const inner = createPageFolder(host.graph, 'Designs', outer, 0)
    guest.setFigCompression('smallest')
    await settle()

    expect(getPageTree(guest.graph)).toEqual(getPageTree(host.graph))
    expect(host.figCompression()).toBe('smallest')

    movePageItem(guest.graph, second.id, inner, 0)
    await settle()
    expect(host.graph.getPages().map((page) => page.id)).toEqual([second.id, first.id])
    expect(getPageTree(host.graph)).toEqual(getPageTree(guest.graph))
    expect(getPageTree(host.graph).find((item) => item.id === second.id)).toMatchObject({
      parentId: inner,
      depth: 2
    })
  })
})
