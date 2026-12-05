import { createEditor } from '@open-pencil/core'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'

/** Keeps another editor's renderer registered while the recovered document draws. */
export async function attachCompetingRenderer(): Promise<() => void> {
  const kit = await getCanvasKit()
  const surface = kit.MakeSurface(1, 1)
  if (!surface) throw new Error('Could not create the second editor surface')
  const renderer = new SkiaRenderer(kit, surface)
  const editor = createEditor()
  editor.setCanvasKit(kit, renderer)
  return () => {
    editor.dispose()
    renderer.destroy()
  }
}
