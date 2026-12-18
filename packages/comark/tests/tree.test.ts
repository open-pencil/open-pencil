import { expect, test } from 'bun:test'

import { instanceKey, pngSize, specBundle } from '#comark/index'
import { parseMarkdown } from 'comark'

import { imageDataURL } from '@open-pencil/scene-graph/images'

import { BUNDLE } from './bundle'

test('a bundle resolves its spec to plain elements, for any Comark renderer', async () => {
  const tree = await parseMarkdown(BUNDLE.markdown, { plugins: specBundle(BUNDLE) })
  const tags = JSON.stringify(tree.nodes)
  expect(tags).not.toContain('["token"')
  expect(tags).not.toContain('["instance"')
  expect(tags).toContain('"data-token":"color/primary"')
  expect(tags).toContain('["th",{},"Dark"]')
  expect(tags).toContain('"src":"data:image/png;base64,AAAA","alt":"Badge"')
})

/** A PNG's signature and header, as Core writes an instance drawn at twice its size. */
function pngHeader(width: number, height: number): string {
  const bytes = new Uint8Array(24)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return imageDataURL(bytes)
}

test("an instance's image shows at half its pixels, the instance's own size", async () => {
  const src = pngHeader(200, 80)
  expect(pngSize(src)).toEqual({ width: 200, height: 80 })
  expect(pngSize('data:image/jpeg;base64,AAAA')).toBeNull()
  const bundle = { ...BUNDLE, instances: { [instanceKey({ component: 'Badge', w: 80 })]: src } }
  const tree = await parseMarkdown(BUNDLE.markdown, { plugins: specBundle(bundle) })
  expect(JSON.stringify(tree.nodes)).toContain(`"src":"${src}","width":100,"height":40`)
})
