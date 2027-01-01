import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'

import type { BrowserContext, Request, Route } from '@playwright/test'
import * as v from 'valibot'

import { writeFileAtomic } from '@open-pencil/core/node/fs'
import { repoPath } from '@open-pencil/test-support/paths'

import { PROJECT_DEV_SERVER } from '#tests/helpers/components/project-host'

/** Hosts a browser test reaches: the test servers. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Where answers from services outside the tests are kept once downloaded, one file a request.
 * Outside the repository's sources; CI keeps the folder between runs. Delete it to download again.
 * The name's version changes with what an entry keeps, so older entries download again.
 */
const CACHE = repoPath('node_modules/.cache/open-pencil-network-v2')

const cachedSchema = v.object({
  url: v.string(),
  status: v.number(),
  headers: v.record(v.string(), v.string())
})

/** How Playwright ends a request whose page, context, or test has closed. */
const ENDED = /Test ended|disposed|has been closed|Target closed/

/** Requests the browser tests could neither answer from the cache nor download, in order. */
export const blockedRequests: string[] = []

/**
 * The headers a cached answer keeps: what a browser needs to read it across origins, and what
 * the Cloud API's contract requires of an answer, such as its gallery's caching.
 */
const KEPT_HEADERS = ['content-type', 'access-control-allow-origin', 'cache-control']

/** A request's cache entry: its method, address, and body, as calls to one address differ by body. */
function cacheName(request: Request): string {
  return createHash('sha256')
    .update(`${request.method()} ${request.url()}\n`)
    .update(request.postDataBuffer() ?? '')
    .digest('hex')
    .slice(0, 32)
}

async function fromCache(route: Route, name: string): Promise<boolean> {
  const meta = `${CACHE}/${name}.json`
  if (!existsSync(meta)) return false
  const parsed = v.safeParse(
    v.pipe(v.string(), v.parseJson(), cachedSchema),
    await readFile(meta, 'utf8')
  )
  if (!parsed.success) return false
  await route.fulfill({
    status: parsed.output.status,
    headers: parsed.output.headers,
    body: await readFile(`${CACHE}/${name}.body`)
  })
  return true
}

async function download(route: Route, name: string): Promise<void> {
  const response = await route.fetch()
  const all = response.headers()
  const headers = Object.fromEntries(
    KEPT_HEADERS.flatMap((key) => (all[key] ? [[key, all[key]]] : []))
  )
  const body = await response.body()
  if (response.ok()) {
    await mkdir(CACHE, { recursive: true })
    // The body first, so a cached entry's description never points at a missing body.
    // Each write goes to a file of its own first, so concurrent misses never share a path.
    await writeFileAtomic(`${CACHE}/${name}.body`, body)
    await writeFileAtomic(
      `${CACHE}/${name}.json`,
      JSON.stringify({ url: route.request().url(), status: response.status(), headers })
    )
  }
  await route.fulfill({ status: response.status(), headers, body })
}

/**
 * Answers `context`'s requests to services outside the test servers from a local cache, which a
 * request fills the first time it is made, so a run asks each service once and later runs not at
 * all. A request that is neither cached nor downloadable is refused and reported. A route a spec
 * adds itself, such as `mockFontsource`, answers first; a spec that checks what a service says
 * serves that answer itself rather than depending on the service's current data.
 */
export async function keepOffline(context: BrowserContext): Promise<void> {
  // A project's dev server running on this computer is no part of the tests: the editor would list
  // its components. A spec that wants a project serves one itself (`serveProjectComponents`).
  await context.route(`${PROJECT_DEV_SERVER}/**`, (route) => route.abort('connectionrefused'))
  await context.route(
    (url) => url.protocol.startsWith('http') && !LOCAL_HOSTS.has(url.hostname),
    async (route) => {
      const request = route.request()
      const name = cacheName(request)
      if (await fromCache(route, name)) return
      await download(route, name).catch(async (error: unknown) => {
        // A request its page or test no longer waits for ends with them; only a service that
        // could not answer is reported.
        if (!ENDED.test(String(error))) blockedRequests.push(`${request.method()} ${request.url()}`)
        await route.abort('internetdisconnected').catch(() => undefined)
      })
    }
  )
  // Google's fonts, which a page finds through the Cloud server, would stand in for Fontsource's in
  // every test, so its lists are empty; a spec about them serves its own (`mockGoogleFonts`).
  await context.route('https://cloud.openpencil.dev/api/fonts/google*', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      contentType: 'application/json',
      body: route.request().url().includes('google-icons')
        ? `)]}'\n{"families":[]}`
        : '{"familyMetadataList":[]}'
    })
  )
}
