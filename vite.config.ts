import { resolve } from 'node:path'
import process from 'node:process'

import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import IconsResolver from 'unplugin-icons/resolver'
import Icons from 'unplugin-icons/vite'
import Components from 'unplugin-vue-components/vite'
import { defineConfig, loadEnv } from 'vite'

import { ensureBrandAssets } from '@open-pencil/brand-tools'
import { openPencil } from '@open-pencil/core/node/vite'

import packageJson from './package.json'
import { viteBuildTarget } from './src/app/shell/support/baseline'
import { createOpenPencilAliases } from './vite/aliases'
import {
  localAutomationRoute,
  localAutomationToken,
  openPencilAutomationPlugin
} from './vite/automation'
import { bootSplashPlugin } from './vite/boot-splash'
import { browserTestPlugin } from './vite/e2e'
import { donationDefine } from './vite/funding'
import { aiIconCollection } from './vite/icons'
import { inlineScriptPlugin } from './vite/inline-script'
import { buildMode } from './vite/modes'
import { chunkFileNames } from './vite/pwa'
import { rawMarkdownPlugin } from './vite/raw-markdown'
import { createDevServerOptions } from './vite/server'
import { thirdPartyNoticesPlugin } from './vite/third-party-notices'

const host = process.env.TAURI_DEV_HOST
const automationRoute = localAutomationRoute(host)

export default defineConfig(async ({ command, mode }) => {
  // What this build makes: the editor, a Cloud server's site, the metrics dashboard, or the MCP
  // document widget (`vite/modes.ts`).
  const build = buildMode(mode)
  const { automation, cloudSite, outDir } = build
  const env = loadEnv(mode, __dirname, 'VITE_')
  // `VITE_OPENPENCIL_CLOUD=off` builds the editor without OpenPencil Cloud.
  const cloud = env.VITE_OPENPENCIL_CLOUD !== 'off'
  // The development server the browser tests start for `*.dev-server.spec.ts`.
  const browserTests = command === 'serve' && process.env.OPENPENCIL_BROWSER_TESTS === '1'
  await ensureBrandAssets(['web'])
  return {
    resolve: {
      alias: createOpenPencilAliases(__dirname, { cloud })
    },
    define: {
      __OPENPENCIL_APP_VERSION__: JSON.stringify(packageJson.version),
      __OPENPENCIL_CLOUD__: JSON.stringify(cloud),
      __OPENPENCIL_CLOUD_SITE__: JSON.stringify(cloudSite),
      ...donationDefine(__dirname),
      __OPENPENCIL_OFFICIAL_CLOUD_URL__: JSON.stringify(
        env.VITE_OPENPENCIL_OFFICIAL_CLOUD_URL ?? null
      ),
      __OPENPENCIL_LOCAL_AUTOMATION_TOKEN__: JSON.stringify(
        automation ? localAutomationToken(command, mode) : null
      ),
      __OPENPENCIL_LOCAL_AUTOMATION_URL__: JSON.stringify(automationRoute.browserURL),
      __OPENPENCIL_LOCAL_AUTOMATION_HTTP_URL__: JSON.stringify(
        automationRoute.browserURL.replace(/^ws/, 'http')
      )
    },
    // Dependencies found only after the page loads, such as dynamic browser fixtures and semver
    // behind the campaigns, would make the optimizer reload the page mid-test or mid-story.
    optimizeDeps: { include: ['ai/test', 'semver'] },
    plugins: [
      rawMarkdownPlugin(),
      inlineScriptPlugin(),
      bootSplashPlugin({
        entry: resolve(__dirname, 'src/splash/theme.ts'),
        pages: ['index.html', 'cloud.html', 'metrics.html']
      }),
      tailwindcss(),
      // Not added to the page: Core loads behind the support gate, so the app's canvas module,
      // which `boot.ts` loads, imports @open-pencil/core/runtime-assets/install itself.
      openPencil({ inject: false }),
      Icons({ compiler: 'vue3', customCollections: { ai: aiIconCollection() } }),
      Components({ resolvers: [IconsResolver({ prefix: 'icon', customCollections: ['ai'] })] }),
      automation ? openPencilAutomationPlugin(command, mode, host) : undefined,
      // The browser tests' module registry; the e2e build adds it itself (`vite/modes.ts`).
      browserTests ? browserTestPlugin() : undefined,
      vue(),
      ...build.plugins(),
      thirdPartyNoticesPlugin(__dirname, resolve(__dirname, outDir))
    ],
    clearScreen: false,
    appType: cloudSite ? 'mpa' : 'spa',
    cacheDir: cloudSite ? 'node_modules/.vite-cloud' : undefined,
    publicDir: build.publicDir ? 'public' : false,
    base: build.base,
    build: {
      // Syntax is lowered to the supported browser baseline; APIs are not polyfilled.
      target: viteBuildTarget(),
      chunkSizeWarningLimit: 2500,
      // `check:bundle` reads the chunk graph from it.
      manifest: true,
      // Official releases upload their maps to PostHog for error reports, then remove them
      // (`tools/release/release-packages/src/sourcemaps/publish.ts`); no chunk links one.
      sourcemap: build.sourcemaps && env.VITE_OPENPENCIL_FEEDBACK === 'on' ? 'hidden' : false,
      outDir,
      rolldownOptions: {
        input: Object.fromEntries(
          Object.entries(build.pages).map(([name, page]) => [name, resolve(__dirname, page)])
        ),
        output: { chunkFileNames }
      }
    },
    server: createDevServerOptions(
      host,
      __dirname,
      cloudSite ? process.env.PORTLESS_URL : undefined
    )
  }
})
