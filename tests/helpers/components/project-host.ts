import type { Page } from '@playwright/test'

import {
  HOST_READY,
  HOST_REQUEST,
  HOST_RESULT,
  type ProjectComponent
} from '@open-pencil/code-components/schema'

/** Where the editor looks for a project's dev server unless the settings name another. */
export const PROJECT_DEV_SERVER = 'http://localhost:5173'

/**
 * Answers at the default dev server's address with a page that offers `components` and renders
 * none of them, so the editor lists a project without one running.
 */
export async function serveProjectComponents(
  page: Page,
  components: readonly ProjectComponent[]
): Promise<void> {
  const script = `
    addEventListener('message', (event) => {
      const { type, id, request } = event.data ?? {}
      if (type !== ${JSON.stringify(HOST_REQUEST)}) return
      const answer = request.action === 'list'
        ? { ok: true, components: ${JSON.stringify(components)} }
        : { ok: false, error: 'This project only lists its components.' }
      parent.postMessage({ type: ${JSON.stringify(HOST_RESULT)}, id, ...answer }, '*')
    })
    parent.postMessage({ type: ${JSON.stringify(HOST_READY)} }, '*')
  `
  await page.route(`${PROJECT_DEV_SERVER}/**`, (route) =>
    route.fulfill({ contentType: 'text/html', body: `<script>${script}</script>` })
  )
}
