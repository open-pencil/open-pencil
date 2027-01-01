import { SECOND_MS } from '@open-pencil/std/timing'

const FLASH_SECONDS = 0.6

/**
 * Flashes the layers that take clicks, as Figma's player does for a click beside them. They are
 * drawn in `over`, which lies over the whole screen.
 */
export function flashHotspots(
  container: HTMLElement,
  over: HTMLElement,
  paths: readonly string[]
): void {
  const hot = new Set(paths)
  const view = over.getBoundingClientRect()
  const scale = view.width / over.offsetWidth || 1
  for (const element of container.querySelectorAll<HTMLElement>('[data-layer]')) {
    if (!hot.has(element.dataset.layer ?? '')) continue
    const { left, top, width, height } = element.getBoundingClientRect()
    if (width === 0 || height === 0) continue
    const mark = document.createElement('div')
    mark.dataset.hotspot = ''
    Object.assign(mark.style, {
      position: 'absolute',
      left: `${(left - view.left) / scale}px`,
      top: `${(top - view.top) / scale}px`,
      width: `${width / scale}px`,
      height: `${height / scale}px`,
      pointerEvents: 'none',
      background: 'rgb(13 153 255 / 0.3)'
    })
    over.append(mark)
    const flash = mark.animate({ opacity: [0, 1, 1, 0] }, { duration: FLASH_SECONDS * SECOND_MS })
    flash.addEventListener('finish', () => mark.remove())
    flash.addEventListener('cancel', () => mark.remove())
  }
}
