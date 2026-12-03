import { expect, test } from 'bun:test'

import { specBundle } from '#comark/index'
import { parseMarkdown } from 'comark'

import { BUNDLE } from './bundle'

test('a bundle resolves its spec to plain elements, for any Comark renderer', async () => {
  const tree = await parseMarkdown(BUNDLE.markdown, { plugins: specBundle(BUNDLE) })
  const tags = JSON.stringify(tree.nodes)
  expect(tags).not.toContain('["token"')
  expect(tags).not.toContain('["instance"')
  expect(tags).toContain('"data-token":"color/primary"')
  expect(tags).toContain('["th",{},"Dark"]')
  expect(tags).toContain('"srcset":"data:image/png;base64,AAAA 2x","alt":"Badge"')
})
