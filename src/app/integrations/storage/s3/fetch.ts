import { anySignal, DEADLINE_MS, SECOND_MS } from '@open-pencil/std/timing'

import { isTauri } from '@/app/tauri/env'
import { tauriFetch } from '@/app/tauri/http'

/**
 * How long a request waits for its answer, or a download for its next bytes, before it fails, so a
 * “Test connection” whose CORS or network never answers does not hang. A slow transfer that keeps
 * moving goes on however long it takes.
 */
export const STORAGE_STALL_TIMEOUT_MS = 20_000

/**
 * The slowest an upload may go out before it counts as stalled, as a poor mobile connection sends:
 * its body shows no progress to a fetch, so an upload gets this long for its size, and then its
 * answer the stall time.
 */
const UPLOAD_FLOOR_BYTES_PER_SECOND = 16 * 1024

export function timedOut(): Error {
  return new Error(
    'Storage request timed out. Check the endpoint URL, network, and bucket CORS settings.'
  )
}

/** Fails a request once nothing arrives for `stallTimeoutMs`, from when it restarts. */
function stallWatch(external: AbortSignal | null, stallTimeoutMs: number) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => clearTimeout(timer)
  return {
    signal: anySignal([external, controller.signal]),
    restart(ms = stallTimeoutMs) {
      stop()
      timer = setTimeout(() => controller.abort(timedOut()), ms)
    },
    stop,
    timedOut: () => controller.signal.aborted
  }
}

type StallWatch = ReturnType<typeof stallWatch>

/** The response with its body watched: each piece that arrives gives the next one more time. */
function watchBody(response: Response, watch: StallWatch): Response {
  if (!response.body) {
    watch.stop()
    return response
  }
  watch.restart()
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      // Fails the body itself, whether or not the fetch stops its own on the abort.
      start(controller) {
        watch.signal.addEventListener('abort', () => controller.error(watch.signal.reason), {
          once: true
        })
      },
      transform(chunk, controller) {
        watch.restart()
        controller.enqueue(chunk)
      },
      flush: watch.stop
    })
  )
  const watched = new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers
  })
  Object.defineProperty(watched, 'url', { value: response.url })
  return watched
}

/** How long an upload's body may take at the slowest rate allowed; a transfer's for an unknown size. */
function uploadTime(input: RequestInfo | URL, init: RequestInit | undefined): number {
  const size =
    bodySize(init?.body) ??
    contentLength(init?.headers ?? (input instanceof Request ? input.headers : undefined))
  return size === null ? DEADLINE_MS.transfer : (size / UPLOAD_FLOOR_BYTES_PER_SECOND) * SECOND_MS
}

function bodySize(body: BodyInit | null | undefined): number | null {
  if (body instanceof Blob) return body.size
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return body.byteLength
  if (typeof body === 'string') return new TextEncoder().encode(body).byteLength
  return null
}

function contentLength(headers: HeadersInit | undefined): number | null {
  const length = Number(new Headers(headers).get('content-length'))
  return Number.isFinite(length) && length > 0 ? length : null
}

type FetchImplementation = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>

/**
 * The AWS SDK types a custom fetch as the global `fetch`, which some runtimes extend with
 * static members (Bun adds `preconnect`). Copying the global's own members onto a replacement
 * keeps it assignable wherever the code is compiled; in a browser there are none to copy.
 */
export function asFetch(implementation: FetchImplementation): typeof fetch {
  return Object.assign(implementation, fetch)
}

/** Prefer Tauri HTTP bridge on desktop to avoid bucket CORS requirements. */
async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  stallTimeoutMs: number
): Promise<Response> {
  const watch = stallWatch(
    init?.signal ?? (input instanceof Request ? input.signal : null),
    stallTimeoutMs
  )
  const { signal } = watch
  // An upload shows no progress while its body goes out, so it gets as long as its size takes at
  // the slowest rate allowed, then the stall time for its answer.
  const uploads = init?.body != null || (input instanceof Request && input.body !== null)
  watch.restart(uploads ? stallTimeoutMs + uploadTime(input, init) : stallTimeoutMs)
  let response: Response
  try {
    if (isTauri()) {
      response = await tauriFetch(input, { ...init, signal })
    } else if (input instanceof Request) {
      // Request bodies are owned by the Request; re-wrap so we can attach a timeout signal.
      response = await fetch(new Request(input, { signal }))
    } else {
      response = await fetch(input, { ...init, signal })
    }
  } catch (error) {
    watch.stop()
    if (watch.timedOut()) throw timedOut()
    throw error
  }
  return watchBody(response, watch)
}

/** Storage requests that fail once nothing arrives for `stallTimeoutMs`. */
export function createStorageFetch(stallTimeoutMs = STORAGE_STALL_TIMEOUT_MS): typeof fetch {
  return asFetch((input, init) => fetchWithTimeout(input, init, stallTimeoutMs))
}

export const storageFetch = createStorageFetch()
