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
import { setTailwindStylesheetLocator } from '@open-pencil/dom-css'
import { setHTMLEngineLocator } from '@open-pencil/html-engine/styles'
import htmlEngine from '@open-pencil/html-engine/wasm/html-engine.wasm' with { type: 'file' }

import { setCanvasKitLocator } from '#core/canvaskit'
import { fontManager } from '#core/text/font/manager'

import tailwindIndex from 'tailwindcss/index.css' with { type: 'file' }
import tailwindPreflight from 'tailwindcss/preflight.css' with { type: 'file' }
import tailwindTheme from 'tailwindcss/theme.css' with { type: 'file' }
import tailwindUtilities from 'tailwindcss/utilities.css' with { type: 'file' }

/** Every font file in `@open-pencil/core/assets`: the bundled faces and the stand-ins. */
const FONT_PATHS: Record<string, string> = {
  'CaveatVariable.woff2': caveatVariable,
  'Inter-SemiBold.ttf': interSemiBold,
  'InterVariable-Italic.ttf': interVariableItalic,
  'InterVariable.ttf': interVariable,
  'NotoNaskhArabic-Regular.ttf': notoNaskhArabic,
  'OpenPencilEmojiMetrics-Regular.ttf': emojiMetrics
}

/** Tailwind's stylesheets, which CSS also imports without their extension. */
const TAILWIND_PATHS: Record<string, string> = {
  'index.css': tailwindIndex,
  'preflight.css': tailwindPreflight,
  'theme.css': tailwindTheme,
  'utilities.css': tailwindUtilities,
  index: tailwindIndex,
  preflight: tailwindPreflight,
  theme: tailwindTheme,
  utilities: tailwindUtilities
}

/** An embedded file as the `file:` URL Core reads it from. */
function embeddedURL(path: string | undefined, file: string): string {
  if (!path) throw new Error(`${file} is not embedded; add it to runtime-assets/embed.ts`)
  return pathToFileURL(path).href
}

setCanvasKitLocator(() => embeddedURL(canvasKit, 'canvaskit.wasm'))
setHTMLEngineLocator(() => embeddedURL(htmlEngine, 'html-engine.wasm'))
fontManager.setBundledFontLocator((file) => embeddedURL(FONT_PATHS[file], file))
setTailwindStylesheetLocator((file) => embeddedURL(TAILWIND_PATHS[file], file))
