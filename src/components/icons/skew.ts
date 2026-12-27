import type { IsometricFace } from '@open-pencil/core/geometry'

import { maskIcon } from './mask'

/** Markup in lucide's style: a 24 box, drawn with a round 2 stroke. */
function icon(body: string) {
  return maskIcon(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
  )
}

/** A leaning box, which no icon set has. */
export const IconSkew = icon('<path d="M8 5h13l-5 14H3z"/>')

const CUBE =
  '<path d="M12 2.5 20.5 7.25v9.5L12 21.5l-8.5-4.75v-9.5zM3.5 7.25 12 12l8.5-4.75M12 12v9.5"/>'

const face = (d: string) =>
  icon(`<g stroke-width="1.5">${CUBE}</g><path d="${d}" fill="black" stroke="none"/>`)

/** A cube with one face filled, for each face a layer can lie on. */
export const ISOMETRIC_FACE_ICONS: Record<IsometricFace, ReturnType<typeof maskIcon>> = {
  top: face('M12 2.5 20.5 7.25 12 12 3.5 7.25z'),
  left: face('M3.5 7.25 12 12v9.5l-8.5-4.75z'),
  right: face('M20.5 7.25 12 12v9.5l8.5-4.75z')
}
