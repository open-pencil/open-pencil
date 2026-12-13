import type { ReactElement } from 'react'

import { imagesLoading } from '../dom/globals'
import { placeHostMarks } from '../dom/host'
import { settleMarkup, type MountAttributes } from '../dom/markup'

/**
 * The markup a React element mounts to once its effects have run, as a browser shows it: what
 * a primitive measures or registers on mount, such as a slider's thumb, is in place.
 */
export async function mountedMarkup(
  element: ReactElement,
  attributes: MountAttributes
): Promise<string> {
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(element))
  // What the images the page loads change, as an avatar's showing once it has loaded.
  for (let images = imagesLoading(); images.length > 0; images = imagesLoading())
    await act(async () => Promise.all(images))
  placeHostMarks(container)
  settleMarkup(container, attributes)
  const html = container.innerHTML
  await act(async () => root.unmount())
  return html
}
