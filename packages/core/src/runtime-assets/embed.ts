import { pathToFileURL } from 'node:url'

import caveatVariable from '#core-assets/CaveatVariable.woff2' with { type: 'file' }
import interSemiBold from '#core-assets/Inter-SemiBold.ttf' with { type: 'file' }
import interVariableItalic from '#core-assets/InterVariable-Italic.ttf' with { type: 'file' }
import interVariable from '#core-assets/InterVariable.ttf' with { type: 'file' }
import notoNaskhArabic from '#core-assets/NotoNaskhArabic-Regular.ttf' with { type: 'file' }
import emojiMetrics from '#core-assets/OpenPencilEmojiMetrics-Regular.ttf' with { type: 'file' }

/**
 * Points Core at the files it loads at run time, imported as Bun file assets so
 * `bun build --compile` embeds them in the program it writes, where no package folder is left to
 * read them from. Importing the module first is the whole setup; `install.ts` is its Vite
 * counterpart. Its file imports stay as written in `dist`, so the host's Bun resolves them.
 */
import canvasKit from '@open-pencil/canvaskit/dist/canvaskit.wasm' with { type: 'file' }
import { setHTMLEngineLocator } from '@open-pencil/html-engine/styles'
import htmlEngine from '@open-pencil/html-engine/wasm/html-engine.wasm' with { type: 'file' }

import { setCanvasKitLocator } from '#core/canvaskit'
import { fontManager } from '#core/text/font/manager'

/** Every font file in `@open-pencil/core/assets`: the bundled faces and the stand-ins. */
const FONT_PATHS: Record<string, string> = {
  'CaveatVariable.woff2': caveatVariable,
  'Inter-SemiBold.ttf': interSemiBold,
  'InterVariable-Italic.ttf': interVariableItalic,
  'InterVariable.ttf': interVariable,
  'NotoNaskhArabic-Regular.ttf': notoNaskhArabic,
  'OpenPencilEmojiMetrics-Regular.ttf': emojiMetrics
}

/** An embedded file as the `file:` URL Core reads it from. */
function embeddedURL(path: string): string {
  return pathToFileURL(path).href
}

setCanvasKitLocator(() => embeddedURL(canvasKit))
setHTMLEngineLocator(() => embeddedURL(htmlEngine))
fontManager.setBundledFontLocator((file) => {
  const path = FONT_PATHS[file]
  if (!path) throw new Error(`${file} is not embedded; add it to runtime-assets/embed.ts`)
  return embeddedURL(path)
})
