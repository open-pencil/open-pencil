import { randomUUID } from 'node:crypto'

import { defineConfig, type PlaywrightTestConfig } from '@playwright/test'

import { registerRawImports } from './tests/helpers/runner/raw-imports'

// Specs that import workspace source in Node meet `?raw` imports, which only bundlers read.
registerRawImports()

const appPort = process.env.OPENPENCIL_TEST_PORT ?? '1420'
const mcpPort = process.env.OPENPENCIL_TEST_MCP_PORT ?? '7600'
for (const port of [appPort, mcpPort]) {
  if (!/^\d+$/.test(port) || Number(port) < 1024 || Number(port) > 65535) {
    throw new Error('Browser test ports must be integers between 1024 and 65535')
  }
}
if (Number(appPort) === Number(mcpPort)) throw new Error('App and MCP test ports must differ')
const origin = `http://localhost:${appPort}`
// The development server, with its own automation server, for the few specs about the
// development server itself (`*.dev-server.spec.ts`): its updates and restarts.
const devPort = String(Number(appPort) + 1)
const devMCPPort = String(Number(mcpPort) + 1)
const devOrigin = `http://localhost:${devPort}`
if ([devPort, devMCPPort].some((port) => [appPort, mcpPort].includes(port))) {
  throw new Error('App and MCP test ports must be at least two apart')
}
const reuse = process.env.OPENPENCIL_TEST_REUSE_SERVER
if (reuse !== undefined && reuse !== '0' && reuse !== '1') {
  throw new Error('OPENPENCIL_TEST_REUSE_SERVER must be 0 or 1')
}

const server = process.env.OPENPENCIL_TEST_SERVER ?? 'all'
if (!['app', 'storybook', 'all'].includes(server)) {
  throw new Error('OPENPENCIL_TEST_SERVER must be app, storybook, or all')
}
const storybookPort = 6017
if (server === 'all' && [appPort, mcpPort].some((port) => Number(port) === storybookPort)) {
  throw new Error('App, MCP, and Storybook test ports must differ')
}

const appDefaults = {
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.01,
      threshold: 0.3
    },
    toMatchSnapshot: {
      maxDiffPixelRatio: 0.01,
      threshold: 0.3
    }
  },
  use: {
    baseURL: origin,
    // Tests start past the first-run AI setup offer; its own spec clears this.
    storageState: {
      cookies: [],
      origins: [
        {
          origin,
          localStorage: [
            {
              name: 'open-pencil:preferences:v1',
              value: JSON.stringify({ version: 1, onboarding: { aiSetup: 'done' } })
            }
          ]
        }
      ]
    },
    testIdAttribute: 'data-test-id',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    colorScheme: 'dark',
    launchOptions: {
      args: ['--enable-unsafe-swiftshader']
    }
  }
} satisfies Pick<PlaywrightTestConfig, 'expect' | 'use'>

export default defineConfig({
  testDir: './tests',
  timeout: 15_000,
  projects: [
    {
      ...appDefaults,
      name: 'openpencil',
      testDir: './tests/e2e',
      testIgnore: ['**/native/**', '**/storybook/**', '**/perf/**', '**/*.dev-server.spec.ts'],
      fullyParallel: false
    },
    {
      ...appDefaults,
      // Benchmarks measure time, so they run alone (`bun run test:perf`), not in the suite.
      name: 'openpencil-perf',
      testDir: './tests/e2e/perf'
    },
    {
      ...appDefaults,
      name: 'openpencil-dev-server',
      testDir: './tests/e2e',
      testMatch: ['**/*.dev-server.spec.ts'],
      // These specs reload the app from the development server, which sends it unbundled, about
      // 4,280 modules: 8–12 s a load while other workers run, where the bundled build takes 1 s.
      timeout: 45_000,
      use: { ...appDefaults.use, baseURL: devOrigin }
    },
    {
      ...appDefaults,
      name: 'openpencil-webkit',
      testDir: './tests/e2e',
      testIgnore: ['**/native/**', '**/storybook/**'],
      testMatch: [
        '**/*.webkit.spec.ts',
        '**/components/flows.spec.ts',
        '**/design/panel.spec.ts',
        '**/design/retained-panel.spec.ts',
        '**/export/basic.spec.ts',
        '**/fonts/settings.spec.ts'
      ],
      use: {
        ...appDefaults.use,
        browserName: 'webkit'
      }
    },
    {
      ...appDefaults,
      name: 'figma',
      testDir: './tests/figma'
    },
    {
      name: 'storybook-chromium',
      testDir: './tests/e2e/storybook',
      timeout: 30_000,
      use: {
        baseURL: `http://localhost:${storybookPort}`,
        testIdAttribute: 'data-test-id',
        viewport: { width: 800, height: 600 },
        deviceScaleFactor: 1,
        contextOptions: { reducedMotion: 'reduce' }
      }
    }
  ],
  webServer: [
    ...(server === 'storybook'
      ? []
      : [
          {
            // A bundled build loads a page in about a second; the development server sends
            // thousands of modules a load, which several workers loading pages at once outrun.
            // `--mode e2e` keeps the development build's test hooks and its automation server.
            command: `bun run build:e2e && vite preview --mode e2e --port ${appPort} --strictPort`,
            cwd: import.meta.dirname,
            url: origin,
            timeout: 180_000,
            env: {
              OPENPENCIL_DEV_ORIGIN: origin,
              OPENPENCIL_DEV_MCP_PORT: mcpPort,
              // The build embeds the automation token the preview's automation server checks.
              OPENPENCIL_DEV_TOKEN: randomUUID(),
              PORTLESS_URL: ''
            },
            reuseExistingServer: !process.env.CI && reuse === '1'
          },
          {
            command: `bun run dev --port ${devPort} --strictPort`,
            cwd: import.meta.dirname,
            url: devOrigin,
            env: {
              OPENPENCIL_DEV_ORIGIN: devOrigin,
              OPENPENCIL_DEV_MCP_PORT: devMCPPort,
              OPENPENCIL_BROWSER_TESTS: '1',
              PORTLESS_URL: ''
            },
            reuseExistingServer: !process.env.CI && reuse === '1'
          }
        ]),
    ...(server === 'app'
      ? []
      : [
          {
            command: `bun run storybook -- --port ${storybookPort} --ci --no-open`,
            cwd: import.meta.dirname,
            url: `http://localhost:${storybookPort}`,
            reuseExistingServer: false,
            timeout: 120_000
          }
        ])
  ]
})
