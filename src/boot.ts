import { createHead } from '@unhead/vue/client'
import { createApp, nextTick } from 'vue'

import { RefusedEditError } from '@open-pencil/core'
import { messageStores } from '@open-pencil/vue/i18n'
import { createOpenOverlaysPlugin } from '@open-pencil/vue/lifecycle/overlays'

import './app.css'
import { createRetainedScopePlugin } from '@open-pencil/vue/lifecycle/retention'

import { recordRuntimeError } from '@/app/diagnostics'
import { installNativeFigArchives } from '@/app/document/io/native-fig'
import { preloadCanvasKit } from '@/app/editor/canvas/canvaskit'
import { preloadFonts } from '@/app/editor/fonts'
import { registerInterfaceFont } from '@/app/editor/fonts/interface'
import { reportErrorAction } from '@/app/reports/state'
import { announceViteReloads } from '@/app/shell/reload/vite'
import { observeBootErrors } from '@/app/shell/support/boot'
import { reportBootFailure } from '@/app/shell/support/gate'
import { toast } from '@/app/shell/ui'
import { stopLeftoverAgentChildren } from '@/app/tauri/children'
import { isAndroid } from '@/app/tauri/env'
import { IS_TAURI } from '@/constants'

import App from './App.vue'
import router from './router'

/**
 * Application entry, loaded by `main.ts` only after the support gate passes.
 * Keeping it behind a dynamic import means an unsupported engine never
 * evaluates the app bundle and can still show the gate's guidance.
 */
export async function boot(): Promise<void> {
  registerInterfaceFont()
  if (IS_TAURI) {
    // The native compressor streams the canvas through a raw IPC body with custom headers,
    // which the Android WebView bridge does not support. On Android the core library compresses
    // the canvas in a worker instead, producing the same archive without the native round-trip.
    if (!isAndroid()) installNativeFigArchives()
    // Before anything else starts a process, so a pid it stops can only be a leftover.
    void stopLeftoverAgentChildren()
  }
  announceViteReloads()
  preloadCanvasKit()
  preloadFonts()
  const head = createHead()
  const app = createApp(App)
  const bootErrors = observeBootErrors(app)
  app
    .use(router)
    .use(head)
    .use(createRetainedScopePlugin())
    .use(createOpenOverlaysPlugin())
    .mount('#app')

  await router.isReady()
  await nextTick()
  const failure = bootErrors.stop()
  if (failure) {
    await reportBootFailure(failure.error)
    return
  }
  // Component errors after boot reach only this handler, not the window; keep them diagnosable.
  app.config.errorHandler = (error, _instance, info) => {
    // A panel's edit the document refuses, as a read-only one does, does nothing, as in Figma.
    if (error instanceof RefusedEditError) return
    recordRuntimeError(error, 'vue', info)
    console.error(error)
    // Official builds offer to report it; others keep it in the console and the diagnostics log.
    const report = reportErrorAction(error, 'vue')
    if (report) toast.error(messageStores.diagnostics.get().reportUnexpectedError, report)
  }
}
