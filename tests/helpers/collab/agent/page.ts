import type { Page } from '@playwright/test'

import { pageModule } from '#tests/helpers/runner/browser/handle'

import type * as AgentFixture from './browser'

/** Start an agent in the peer's browser; returns its callsign and page. */
export async function startAgent(page: Page, pageName: string, x: number, y: number) {
  const browserModule = await pageModule<typeof AgentFixture>(
    page,
    '/tests/helpers/collab/agent/browser.ts'
  )
  return browserModule.evaluate(
    async (fixture, { pageName, x, y }) => {
      return fixture.startTestAgent(pageName, x, y)
    },
    { pageName, x, y }
  )
}
