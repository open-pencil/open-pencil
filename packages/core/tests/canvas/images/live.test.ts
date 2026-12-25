import { expect, spyOn, test } from 'bun:test'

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

test('a live image takes a new texture while tiles that drew the last one wait to be submitted', () => {
  const surface = expectDefined(ck.MakeSurface(1, 1))
  const renderer = new SkiaRenderer(ck, surface)
  const makeTexture = spyOn(surface, 'makeImageFromTextureSource').mockImplementation(() =>
    surface.makeImageSnapshot()
  )
  const update = spyOn(surface, 'updateTextureFromSource').mockImplementation(() => undefined)
  const waiting = spyOn(renderer.tiledScene.awaiting, 'size')
  const frame = { width: 1, height: 1 } as Parameters<typeof renderer.setLiveImage>[1]
  try {
    waiting.mockReturnValue(0)
    renderer.setLiveImage('shader', frame, ['one'])
    renderer.setLiveImage('shader', frame, ['one'])
    expect([makeTexture.mock.calls.length, update.mock.calls.length]).toEqual([1, 1])

    waiting.mockReturnValue(1)
    renderer.setLiveImage('shader', frame, ['one'])
    expect([makeTexture.mock.calls.length, update.mock.calls.length]).toEqual([2, 1])

    // Without a second texture the last frame stays, so playback does not give up on uploads.
    const shown = renderer.images.live.get('shader')?.image
    makeTexture.mockReturnValue(null)
    expect(renderer.setLiveImage('shader', frame, ['one', 'two'])).toBe(true)
    expect(renderer.images.live.get('shader')?.image).toBe(expectDefined(shown))
    expect(renderer.images.live.get('shader')?.nodeIds).toEqual(new Set(['one', 'two']))
    expect(renderer.setLiveImage('shader', { ...frame, width: 2 } as typeof frame, ['one'])).toBe(
      false
    )
  } finally {
    renderer.destroy()
  }
})
