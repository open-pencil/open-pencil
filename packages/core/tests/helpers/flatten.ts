import { disposeEditors, disposeWithEditors, openEditor } from '#core-tests/helpers/open-editor'

import type { createEditor } from '@open-pencil/core'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { fontManager } from '@open-pencil/core/text'
import { repoPath } from '@open-pencil/test-support/paths'

/**
 * An editor with a renderer, both closed by `disposeEditors`. A renderer installs the shared
 * layout text measurer until its editor is disposed; left installed, it measures text in later
 * files without their fonts.
 */
export async function createEditorWithRenderer(options?: Parameters<typeof createEditor>[0]) {
  const ck = await getCanvasKit()
  const surface = ck.MakeSurface(200, 200)
  if (!surface) throw new Error('Could not create CanvasKit surface')
  const renderer = new SkiaRenderer(ck, surface)
  const editor = openEditor(options)
  editor.setCanvasKit(ck, renderer)
  disposeWithEditors(() => renderer.destroy())
  return { editor, renderer }
}

export { disposeEditors as disposeFlattenEditors }

export async function loadInterRegular() {
  const data = await Bun.file(repoPath('packages/core/assets/InterVariable.ttf')).arrayBuffer()
  await fontManager.markLoaded('Inter', 'Regular', data)
}

export async function loadInterBold() {
  const data = await Bun.file(repoPath('packages/core/assets/InterVariable.ttf')).arrayBuffer()
  await fontManager.markLoaded('Inter', 'Bold', data)
}

export async function loadNotoSansSC() {
  const file = Bun.file(repoPath('tests/fixtures/fonts/NotoSansSC-Regular.ttf'))
  const text = await file.slice(0, 32).text()
  if (text.startsWith('version ')) return false
  const data = await file.arrayBuffer()
  await fontManager.markLoaded('Noto Sans SC', 'Regular', data)
  fontManager.setCJKFallbackFamily('Noto Sans SC')
  return true
}
