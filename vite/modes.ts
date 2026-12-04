import { resolve } from 'node:path'

import type { PluginOption } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

import { cloudSitePlugin } from './cloud-site.ts'
import { browserTestPlugin } from './e2e.ts'
import { metricsBrandPlugin } from './metrics.ts'
import { openPencilPwaPlugin } from './pwa.ts'
import { widgetLocalesPlugin } from './widget.ts'

/** What one `vite build --mode …` builds, and how it differs from the others. */
export type BuildMode = {
  /** Its pages, by name, from the repository root. */
  pages: Record<string, string>
  outDir: string
  base: string
  /** Whether `public/` is copied in. */
  publicDir: boolean
  /** Whether a release build writes hidden source maps for error reports. */
  sourcemaps: boolean
  /** Whether agents can automate its development server: only the editor's, never a Cloud site's. */
  automation: boolean
  /**
   * What a Cloud server serves on its own address. Its development server answers only the files
   * it has, so the server falls back to the editor for the rest, and keeps its own dependency cache
   * so it runs beside the editor's in the same checkout.
   */
  cloudSite: boolean
  /** The plugins only this build adds. */
  plugins: () => PluginOption[]
}

const EDITOR_PAGE = 'index.html'
const PRESENTER_PAGE = 'pages/presenter.html'

/**
 * Every build, by mode. A mode without its own entry, such as Vite's own `development` and
 * `production`, builds the editor.
 */
const BUILD_MODES = {
  // The editor, with the desktop Software Update and permission windows and a deck's presenter
  // window as pages of their own.
  editor: {
    pages: {
      main: EDITOR_PAGE,
      updater: 'pages/updater.html',
      permission: 'pages/permission.html',
      presenter: PRESENTER_PAGE
    },
    outDir: 'dist',
    base: '/',
    publicDir: true,
    sourcemaps: true,
    automation: true,
    cloudSite: false,
    plugins: () => [openPencilPwaPlugin()]
  },
  // `--mode cloud`: what a Cloud server serves on its own address, the editor and the server's
  // own pages (`pages/cloud.html`).
  cloud: {
    pages: { main: EDITOR_PAGE, cloud: 'pages/cloud.html', presenter: PRESENTER_PAGE },
    outDir: 'dist-cloud',
    base: '/',
    publicDir: true,
    sourcemaps: true,
    automation: false,
    cloudSite: true,
    plugins: () => [openPencilPwaPlugin(), cloudSitePlugin()]
  },
  // `--mode metrics`: only the metrics dashboard, which the feedback Worker serves under /admin
  // behind Cloudflare Access.
  metrics: {
    pages: { metrics: 'pages/metrics.html' },
    outDir: 'dist-metrics/admin',
    base: '/admin/',
    publicDir: false,
    sourcemaps: false,
    automation: false,
    cloudSite: false,
    plugins: () => [metricsBrandPlugin((outDir) => resolve(outDir, '..'))]
  },
  // `--mode e2e`: the editor as the browser tests load it, built in development mode
  // (`build:e2e`) so the test hooks behind `import.meta.env.DEV` stay, and served by `vite preview`
  // with the automation server beside it. Bundled, a page loads in about a second where the
  // development server sends thousands of modules a load. Like that server, it registers no service
  // worker, which would keep files between tests.
  e2e: {
    pages: { main: EDITOR_PAGE, presenter: PRESENTER_PAGE },
    outDir: 'dist-e2e',
    base: '/',
    publicDir: true,
    sourcemaps: false,
    automation: true,
    cloudSite: false,
    plugins: () => [openPencilPwaPlugin({ disable: true }), browserTestPlugin()]
  },
  // `--mode widget`: only the MCP document widget, as one HTML document with everything inside,
  // which a Cloud server serves to MCP Apps clients as the widget's resource.
  widget: {
    pages: { widget: 'pages/widget.html' },
    outDir: 'dist-widget',
    base: '/',
    publicDir: false,
    sourcemaps: true,
    automation: false,
    cloudSite: false,
    plugins: () => [viteSingleFile(), widgetLocalesPlugin()]
  }
} satisfies Record<string, BuildMode>

/** The build `--mode` names. */
export function buildMode(mode: string): BuildMode {
  return new Map<string, BuildMode>(Object.entries(BUILD_MODES)).get(mode) ?? BUILD_MODES.editor
}
