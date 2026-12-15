import { expect, setDefaultTimeout, test } from 'bun:test'

import { BUILTIN_IO_FORMATS, IORegistry } from '#core/io'

setDefaultTimeout(30_000)

const io = new IORegistry(BUILTIN_IO_FORMATS)

test('a Markdown file opened by its path names its page and spec after the file alone', async () => {
  const { graph } = await io.readDocument({
    name: '/home/user/docs/checkout.md',
    data: new TextEncoder().encode('# Checkout\n')
  })
  const [page] = graph.getPages()
  expect(page.name).toBe('checkout')
  expect(graph.getChildren(page.id).map((layer) => layer.name)).toEqual(['checkout'])
})

test('a Markdown file keeps the rest of its name, such as a version, without its extension', async () => {
  const { graph } = await io.readDocument({
    name: 'release.2026',
    mimeType: 'text/markdown',
    data: new TextEncoder().encode('# Release\n')
  })
  expect(graph.getPages()[0].name).toBe('release.2026')
})
