import { describe, expect, test } from 'bun:test'

import { lintFiles, ruleDiagnostics } from './helpers/lint.ts'

describe('@open-pencil/structure/browser-specs-use-fixtures', () => {
  const rule = '@open-pencil/structure/browser-specs-use-fixtures'
  const rules = { [rule]: 'error' }

  test('keeps browser specs on the shared fixtures, their page openers, the module registry, and no sleeps', async () => {
    const diagnostics = ruleDiagnostics(
      await lintFiles(
        {
          'tests/e2e/raw.spec.ts':
            "import { expect, test, type Page } from '@playwright/test'\nexport const page: Page | null = null\ntest('x', () => expect(1).toBe(1))",
          'tests/e2e/page.spec.ts':
            'export async function open(browser: { newPage(): Promise<unknown> }) { return browser.newPage() }',
          'tests/helpers/module.ts': "export const load = () => import('/src/app/shell/theme.ts')",
          'tests/e2e/shared.spec.ts':
            "import type { Page } from '@playwright/test'\nimport { expect, test } from '#tests/e2e/fixtures'\nexport const page: Page | null = null\ntest('x', () => expect(1).toBe(1))",
          'tests/e2e/fixtures.ts':
            "import { test, expect } from '@playwright/test'\nexport const open = (browser: { newPage(): Promise<unknown> }) => browser.newPage()\nexport { test, expect }",
          'tests/e2e/sleep.spec.ts':
            'export const settle = (page: { waitForTimeout(ms: number): Promise<void> }) => page.waitForTimeout(100)',
          'tests/e2e/timer.spec.ts':
            'export const settle = () => new Promise((resolve) => setTimeout(resolve, 100))',
          'tests/e2e/timer-arrow.spec.ts':
            'export const settle = () => new Promise<void>((done) => globalThis.setTimeout(() => done(), 100))',
          'tests/e2e/timer-yield.spec.ts':
            'export const yieldTask = () => new Promise((resolve) => setTimeout(resolve, 0))',
          'tests/e2e/timer-watchdog.spec.ts':
            'export const watch = (abort: () => void) => setTimeout(abort, 1000)',
          'tests/e2e/timer-shadowed.spec.ts':
            'export const run = (abort: () => void) => new Promise<void>((done) => { const watch = (done: () => void) => globalThis.setTimeout(done, 1000); watch(abort); done() })',
          'tests/e2e/timer-local-watchdog.spec.ts':
            'export const ready = (start: Promise<void>, abort: () => void) => new Promise<void>((resolve) => { setTimeout(abort, 1000); void start.then(resolve) })',
          'tests/e2e/timer-alias.spec.ts':
            'export const settle = () => new Promise((resolve) => { const complete = resolve; setTimeout(complete, 100) })',
          'tests/e2e/timer-named.spec.ts':
            'export const settle = () => new Promise<void>((resolve) => { function finish() { resolve() } setTimeout(finish, 100) })',
          'tests/helpers/poll.ts':
            'export const tick = () => new Promise((resolve) => setTimeout(resolve, 2))',
          'tests/helpers/figma.ts':
            'export const settle = (page: { waitForTimeout(ms: number): Promise<void> }) => page.waitForTimeout(500)',
          'tests/e2e/native/app.spec.ts':
            "import { expect } from '@playwright/test'\nexport { expect }",
          'packages/core/tests/load.test.ts': "export const load = () => import('/src/x.ts')"
        },
        rules
      ),
      rule
    )
    expect(
      diagnostics
        .map((diagnostic) => (diagnostic.filename ?? '').replace(/^.*\/tests\//, 'tests/'))
        .sort()
    ).toEqual([
      'tests/e2e/page.spec.ts',
      'tests/e2e/raw.spec.ts',
      'tests/e2e/raw.spec.ts',
      'tests/e2e/sleep.spec.ts',
      'tests/e2e/timer-alias.spec.ts',
      'tests/e2e/timer-arrow.spec.ts',
      'tests/e2e/timer-named.spec.ts',
      'tests/e2e/timer.spec.ts',
      'tests/helpers/module.ts'
    ])
  })
})
