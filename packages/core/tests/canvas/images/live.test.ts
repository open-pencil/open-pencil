import { expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'

const ck = await getCanvasKit()

test('a layer that joins or leaves a live image redraws the recorded scene', () => {
  const surface = expectDefined(ck.MakeSurface(1, 1))
  const renderer = new SkiaRenderer(ck, surface)
  try {
    const recorded = { pageId: 'page', sceneVersion: 1 } as typeof renderer.wholeScene.page
    renderer.images.live.set('shader', {
      image: surface.makeImageSnapshot(),
      surface,
      nodeIds: new Set(['one', 'two'])
    })
    renderer.wholeScene.page = recorded
    renderer.setLiveImageUsers('shader', new Set(['one']))
    expect(renderer.wholeScene.page).toBeNull()

    renderer.wholeScene.page = recorded
    renderer.setLiveImage('shader', null, ['one'])
    expect(renderer.wholeScene.page).toBeNull()
  } finally {
    renderer.destroy()
  }
})
