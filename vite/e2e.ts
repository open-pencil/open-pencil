import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'

import type { Plugin } from 'vite'

const ROOT = resolve(import.meta.dirname, '..')

/** The registry of modules browser specs load in the page (`tests/helpers/runner`). */
const BROWSER_MODULES = '/tests/helpers/runner/browser/modules.ts'

/** Repository folders whose files browser specs fetch, as the development server served them. */
const TEST_FILE_ROOTS = ['/tests/fixtures/', '/packages/core/assets/']

const CONTENT_TYPES: Record<string, string> = {
  '.fig': 'application/octet-stream',
  '.json': 'application/json',
  '.otf': 'font/otf',
  '.pen': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2'
}

/** Sends the repository file at `path`, or hands the request on when there is none. */
async function sendTestFile(path: string, response: ServerResponse, next: () => void) {
  const file = normalize(join(ROOT, path))
  // Encoded `..` segments resolve here; only files still inside an allowed folder are served.
  const allowed = TEST_FILE_ROOTS.some((root) => file.startsWith(resolve(ROOT, `.${root}`) + sep))
  const info = allowed ? await stat(file).catch(() => null) : null
  if (!info?.isFile()) {
    next()
    return
  }
  response.setHeader('Content-Type', CONTENT_TYPES[extname(file)] ?? 'application/octet-stream')
  response.setHeader('Content-Length', info.size)
  createReadStream(file).pipe(response)
}

/**
 * What the browser tests' build (`--mode e2e`) adds to the editor: the module registry specs load
 * in the page, bundled with the editor so they share its instances, and the repository files
 * specs fetch, served read-only by `vite preview`.
 */
export function browserTestPlugin(): Plugin {
  return {
    name: 'open-pencil-browser-tests',
    transformIndexHtml: {
      order: 'pre',
      handler(html, { path }) {
        if (path !== '/index.html') return html
        return html.replace(
          '</body>',
          `  <script type="module" src="${BROWSER_MODULES}"></script>\n  </body>`
        )
      }
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = decodeURIComponent(new URL(request.url ?? '/', 'http://test').pathname)
        if (request.method !== 'GET' || !TEST_FILE_ROOTS.some((root) => path.startsWith(root))) {
          next()
          return
        }
        void sendTestFile(path, response, next)
      })
    }
  }
}
