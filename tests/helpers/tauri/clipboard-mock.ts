import type { Page } from '@playwright/test'

type ClipboardWrite = {
  args: unknown
  cmd: string
}

export type TauriClipboardSnapshot = {
  html: string
  text: string
  writes: ClipboardWrite[]
}

export type TauriClipboardMock = {
  /** What a copy in Finder or Explorer leaves: the files' paths, no text; null cannot be read. */
  copyFiles: (files: Record<string, Uint8Array | string | null>) => void
  /** What a copy in Sketch leaves: its own pasteboard type, which only the app reads, and no text. */
  copySketch: (layers: Uint8Array) => void
  /** What a copy in another app's text field leaves: plain text only. */
  copyText: (text: string) => void
  rejectHTMLWrites: () => void
  snapshot: () => TauriClipboardSnapshot
}

const IPC_BINDING = '__playwrightTauriIPC'

/**
 * What the desktop app's own commands return on a machine with no system fonts, no pending files
 * or rooms, and no stored credentials. Any other command fails the spec, so a new one is noticed.
 */
const APP_COMMAND_RESULTS: Record<string, unknown> = {
  font_files: [],
  take_pending_open: [],
  remember_open_documents: null,
  finish_pending_opens: null,
  take_pending_rooms: [],
  credential_status: 'missing',
  family_font_files: [],
  set_native_menu_checked: null,
  'plugin:event|listen': null,
  'plugin:event|unlisten': null,
  'plugin:process|exit': null,
  'plugin:process|restart': null
}

export async function installTauriClipboardMock(page: Page): Promise<TauriClipboardMock> {
  const state: TauriClipboardSnapshot = {
    text: '',
    html: '',
    writes: []
  }
  let rejectHTMLWrites = false
  let files = new Map<string, Uint8Array | null>()
  let sketch: Uint8Array = new Uint8Array()

  await page.exposeBinding(IPC_BINDING, (_, cmd: string, args?: Record<string, unknown>) => {
    state.writes.push({ cmd, args })
    switch (cmd) {
      case 'plugin:clipboard-manager|write_html': {
        if (rejectHTMLWrites) throw new Error('Clipboard write failed')
        files = new Map()
        sketch = new Uint8Array()
        state.html = String(args?.html ?? '')
        state.text = String(args?.altText ?? state.html)
        return null
      }
      case 'plugin:clipboard-manager|write_text': {
        state.text = String(args?.text ?? '')
        state.html = ''
        files = new Map()
        sketch = new Uint8Array()
        return null
      }
      case 'plugin:clipboard-manager|read_text': {
        const text = state.html || state.text
        // As the plugin does when the clipboard holds no text.
        if (!text)
          throw new Error('The clipboard contents were not available in the requested format')
        return text
      }
      case 'sketch_clipboard_layers':
        return [...sketch]
      case 'clipboard_image_files':
        return [...files.keys()]
      case 'read_clipboard_image_file': {
        const bytes = files.get(String(args?.path))
        if (!bytes) throw new Error('The clipboard lists no such image file.')
        // Bindings carry JSON; the page turns the numbers back into the raw body the app sends.
        return [...bytes]
      }
      default:
        if (Object.hasOwn(APP_COMMAND_RESULTS, cmd)) return APP_COMMAND_RESULTS[cmd]
        throw new Error(`Unexpected Tauri command: ${cmd}`)
    }
  })

  await page.addInitScript((bindingName) => {
    const binding: unknown = Reflect.get(globalThis, bindingName)
    if (typeof binding !== 'function')
      throw new Error(`Playwright binding not found: ${bindingName}`)
    const call = binding as (cmd: string, args?: Record<string, unknown>) => Promise<unknown>
    const invoke = async (cmd: string, args?: Record<string, unknown>) => {
      const result = await call(cmd, args)
      return (cmd === 'read_clipboard_image_file' || cmd === 'sketch_clipboard_layers') &&
        Array.isArray(result)
        ? new Uint8Array(result).buffer
        : result
    }

    // What the OS plugin injects before the page loads; the title bar and icons read it at import.
    Object.defineProperty(window, '__TAURI_OS_PLUGIN_INTERNALS__', {
      configurable: true,
      value: {
        platform: 'macos',
        version: '15.0.0',
        family: 'unix',
        os_type: 'macos',
        arch: 'aarch64',
        exe_extension: '',
        eol: '\n'
      }
    })

    let callbackId = 1
    const callbacks = new Map<number, unknown>()
    Object.defineProperty(window, '__TAURI_INTERNALS__', {
      configurable: true,
      value: {
        callbacks,
        metadata: {
          currentWindow: { label: 'main' },
          currentWebview: { label: 'main' }
        },
        convertFileSrc: (filePath: string) => filePath,
        invoke,
        transformCallback: (callback: unknown) => {
          const id = callbackId++
          callbacks.set(id, callback)
          return id
        },
        unregisterCallback: (id: number) => {
          callbacks.delete(id)
        },
        runCallback: () => null
      }
    })
  }, IPC_BINDING)

  return {
    copyFiles: (copied) => {
      state.html = ''
      state.text = ''
      files = new Map(
        Object.entries(copied).map(([path, data]) => [
          path,
          typeof data === 'string' ? new TextEncoder().encode(data) : data
        ])
      )
      sketch = new Uint8Array()
    },
    copySketch: (layers) => {
      state.html = ''
      state.text = ''
      files = new Map()
      sketch = layers
    },
    copyText: (text) => {
      state.html = ''
      state.text = text
      files = new Map()
      sketch = new Uint8Array()
    },
    rejectHTMLWrites: () => {
      rejectHTMLWrites = true
    },
    snapshot: () => structuredClone(state)
  }
}
