/**
 * Points Core at the files it loads at run time inside a compiled program, where the build embeds
 * each under its own name beside the bundled code (`compileCLI` in
 * `tools/release/release-packages/src/cli-binary/compile.ts`). Importing the module first is the
 * whole setup; `install.ts` is its Vite counterpart.
 */
import { setTailwindStylesheetLocator } from '@open-pencil/dom-css'
import { setHTMLEngineLocator } from '@open-pencil/html-engine/styles'

import { setCanvasKitLocator } from '#core/canvaskit'
import { fontManager } from '#core/text/font/manager'

const embedded = (file: string): string => new URL(`./${file}`, import.meta.url).href

setCanvasKitLocator(embedded)
setHTMLEngineLocator(() => embedded('html-engine.wasm'))
setTailwindStylesheetLocator(embedded)
fontManager.setBundledFontLocator(embedded)
