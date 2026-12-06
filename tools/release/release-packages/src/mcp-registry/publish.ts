#!/usr/bin/env bun

import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { digestFile } from '#release/native/manifest'
import { isPrerelease } from '#release/version'
import { defineCommand, runMain } from 'citty'

import { resolveWorkspaceRoot, runCommand } from '@open-pencil/package-artifacts-tools'
import { BACKOFF, backoffDelay, DEADLINE_MS, MINUTE_MS, sleep } from '@open-pencil/std/timing'

import {
  MCP_PACKAGE_DIRECTORY,
  MCP_REGISTRY_DOMAIN,
  npmVersionURL,
  releaseServer,
  serverVersionURL
} from './server.ts'

/** The registry's own publisher, pinned by release and by the digest GitHub records for it. */
const PUBLISHER = {
  release: 'v1.8.16',
  asset: 'mcp-publisher_linux_amd64.tar.gz',
  sha256: '6e2f799550cf843c6fd3350498d56cc49be3dc0af1e6237eb0e6435c7a9d5c05'
}
const PUBLISHER_TIMEOUT_MS = 2 * 60_000
/**
 * How long npm may take to serve a version it has just published. The registry checks the npm
 * version the entry names and refuses it until npm serves it, which can lag the publish by minutes.
 */
const NPM_SERVE_TIMEOUT_MS = 15 * MINUTE_MS
/** How many times the registry is asked to list the entry, as its check of npm can lag npm itself. */
const PUBLISH_ATTEMPTS = 4

interface Waiting {
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  now?: () => number
  timeoutMs?: number
}

/** Waits until `url` answers 200, as npm does for a version once it serves it. */
export async function waitUntilServed(url: string, options: Waiting = {}): Promise<void> {
  const { fetch: get = fetch, sleep: wait = sleep, now = Date.now } = options
  const deadline = now() + (options.timeoutMs ?? NPM_SERVE_TIMEOUT_MS)
  for (let attempt = 0; ; attempt++) {
    const response = await get(url, { signal: AbortSignal.timeout(DEADLINE_MS.request) }).catch(
      () => null
    )
    if (response?.ok) return
    const left = deadline - now()
    if (left <= 0) {
      throw new Error(
        `${url} still answers ${response?.status ?? 'nothing'}; npm is not serving it`
      )
    }
    // The last wait ends at the deadline, so the budget holds and npm gets one more ask there.
    await wait(Math.min(backoffDelay(attempt, BACKOFF.retry), left))
  }
}

/** Runs `work` up to `attempts` times, waiting between tries, and throws the last failure. */
export async function withRetries<T>(
  attempts: number,
  work: () => Promise<T>,
  wait: (ms: number) => Promise<void> = sleep
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await work()
    } catch (error) {
      if (attempt + 1 >= attempts) throw error
      console.log(`Attempt ${attempt + 1} failed; trying again`)
      await wait(Math.min(backoffDelay(attempt, BACKOFF.retry), left))
    }
  }
}

async function installPublisher(directory: string): Promise<string> {
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    throw new Error(
      `The pinned MCP publisher is for linux x64, not ${process.platform} ${process.arch}`
    )
  }
  const url = `https://github.com/modelcontextprotocol/registry/releases/download/${PUBLISHER.release}/${PUBLISHER.asset}`
  const response = await fetch(url, { signal: AbortSignal.timeout(DEADLINE_MS.transfer) })
  if (!response.ok) throw new Error(`Could not download ${url}: HTTP ${response.status}`)
  const archivePath = join(directory, PUBLISHER.asset)
  await writeFile(archivePath, new Uint8Array(await response.arrayBuffer()))
  const { sha256 } = await digestFile(archivePath)
  if (sha256 !== PUBLISHER.sha256) throw new Error(`${PUBLISHER.asset} has digest ${sha256}`)
  await runCommand({
    command: 'tar',
    args: ['-xzf', archivePath, 'mcp-publisher'],
    cwd: directory
  })
  return join(directory, 'mcp-publisher')
}

/**
 * Lists the release's MCP server in the official MCP Registry as `dev.openpencil/mcp`, after npm
 * has the package version it names. Stable releases only: a beta's higher version would become
 * the entry clients install. A version the registry already has is left alone, so a rerun of the
 * release goes through. Without `MCP_PRIVATE_KEY`, the Ed25519 key whose public half is in
 * `openpencil.dev`'s DNS, it warns and lists nothing.
 */
export async function publishMCPRegistry(root: string): Promise<void> {
  const directory = join(root, MCP_PACKAGE_DIRECTORY)
  const serverPath = join(directory, 'server.json')
  // A recovery run of a tag from before the registry entry existed has nothing to list.
  if (!existsSync(serverPath)) {
    console.log(
      `${MCP_PACKAGE_DIRECTORY}/server.json is absent; nothing to list in the MCP Registry`
    )
    return
  }
  const server = releaseServer(
    await readFile(serverPath, 'utf8'),
    await readFile(join(directory, 'package.json'), 'utf8')
  )
  if (isPrerelease(server.version)) {
    console.log(`Leaving the MCP Registry on the last stable release, not ${server.version}`)
    return
  }
  if (!process.env.MCP_PRIVATE_KEY) {
    console.log(
      `::warning::MCP_PRIVATE_KEY is not set; ${server.name} ${server.version} is not listed in the MCP Registry`
    )
    return
  }
  const existing = await fetch(serverVersionURL(server.name, server.version), {
    signal: AbortSignal.timeout(DEADLINE_MS.request)
  })
  if (existing.ok) {
    console.log(`The MCP Registry already lists ${server.name} ${server.version}`)
    return
  }
  if (existing.status !== 404) {
    throw new Error(
      `The MCP Registry answered HTTP ${existing.status} for ${server.name} ${server.version}`
    )
  }

  const work = await mkdtemp(join(tmpdir(), 'mcp-registry-'))
  try {
    const publisher = await installPublisher(work)
    const entryPath = join(work, 'server.json')
    await writeFile(entryPath, `${JSON.stringify(server, null, 2)}\n`)
    const run = (...args: string[]) =>
      runCommand({
        command: publisher,
        args,
        cwd: work,
        output: 'inherit',
        timeoutMs: PUBLISHER_TIMEOUT_MS
      })
    await run('validate', entryPath)
    const [npmPackage] = server.packages
    console.log(`Waiting for npm to serve ${npmPackage.identifier}@${npmPackage.version}`)
    await waitUntilServed(npmVersionURL(npmPackage.identifier, npmPackage.version))
    await run('login', 'dns', '--domain', MCP_REGISTRY_DOMAIN)
    await withRetries(PUBLISH_ATTEMPTS, () => run('publish', entryPath))
  } finally {
    await rm(work, { recursive: true, force: true })
  }
  console.log(`Listed ${server.name} ${server.version} in the MCP Registry`)
}

if (import.meta.main) {
  await runMain(
    defineCommand({
      meta: {
        name: 'mcp-registry',
        description: 'List the release’s MCP server in the MCP Registry'
      },
      args: { root: { type: 'string', description: 'Explicit workspace root' } },
      async run({ args }) {
        await publishMCPRegistry(await resolveWorkspaceRoot(process.cwd(), args.root))
      }
    })
  )
}
