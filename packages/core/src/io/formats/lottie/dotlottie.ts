import { strToU8, zipSync, type Zippable } from 'fflate'

import { imageMimeType, parseDataURL, type ImageMimeType } from '@open-pencil/scene-graph/images'

import type { LottieAnimation, LottieAsset } from './model'

/** The id the one animation in an exported `.lottie` goes by, which names its file in `a/`. */
export const DOTLOTTIE_ANIMATION_ID = 'animation'

const IMAGE_EXTENSIONS: Record<ImageMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif'
}

/**
 * An animation as a dotLottie 2.0 archive: a Deflate zip with its manifest at the root, the
 * animation in `a/`, and each picture it embeds moved out to `i/` as the image file it is, which
 * the animation then names there.
 */
export function dotLottieArchive(animation: LottieAnimation): Uint8Array {
  const files: Zippable = {}
  const assets = animation.assets.map((asset): LottieAsset => {
    if (!('p' in asset)) return asset
    const image = parseDataURL(asset.p)
    if (!image) return asset
    const name = `${asset.id}.${IMAGE_EXTENSIONS[imageMimeType(image.bytes)]}`
    files[`i/${name}`] = image.bytes
    return { ...asset, u: '/i/', p: name, e: 0 }
  })
  const manifest = {
    version: '2',
    generator: 'OpenPencil',
    animations: [{ id: DOTLOTTIE_ANIMATION_ID }]
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest))
  files[`a/${DOTLOTTIE_ANIMATION_ID}.json`] = strToU8(JSON.stringify({ ...animation, assets }))
  return zipSync(files)
}
