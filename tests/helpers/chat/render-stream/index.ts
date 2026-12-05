import type { Page } from '@playwright/test'

import { pageModule } from '#tests/helpers/runner/browser/handle'

import type * as BrowserFixture from './browser'
import type { RenderStreamScenario } from './model'

/** Keep provider fixtures in a normally compiled module; only the test-module loader is serialized. */
export async function installRenderStream(page: Page, scenario: RenderStreamScenario) {
  const browserModule = await pageModule<typeof BrowserFixture>(
    page,
    '/tests/helpers/chat/render-stream/browser.ts'
  )
  return browserModule.evaluateHandle(async (fixture, scenario) => {
    return fixture.installBrowserRenderStream(scenario)
  }, scenario)
}
