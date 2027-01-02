import { assertReadableArchiveSize } from '@open-pencil/fig'
import type { FigPageManifestEntry } from '@open-pencil/kiwi/fig'
import { loadFigDataDecompressor } from '@open-pencil/kiwi/fig/container'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { toError } from '@open-pencil/std/errors'

import { IS_BROWSER } from '#core/constants'
import { deserializeSceneGraph } from '#core/kiwi/fig/parse/transfer'
import {
  registerFigPopulationWorker,
  registerOriginalArchiveRequest
} from '#core/kiwi/fig/population/client'
import {
  localFigArchive,
  registerFigArchive,
  workerFigArchive
} from '#core/kiwi/fig/session/archive/access'
import { createFigSessionWorker } from '#core/kiwi/fig/session/client'
import {
  registerReaderRecovery,
  registerReaderSession
} from '#core/kiwi/fig/session/document-state'
import type { FigSessionOpenRequest, FigSessionResponse } from '#core/kiwi/fig/session/protocol'
import { openReaderSession } from '#core/kiwi/fig/session/reader'

import { makeDuplicateResourcesLocal } from './duplicate-resources'
import { copyFileBytes, FigFileTooLargeError, readFileBytes } from './file-bytes'

export interface ParseFigFileOptions {
  populate?: 'all' | 'first-page' | 'none'
  onPages?: (pages: readonly FigPageManifestEntry[]) => void
  signal?: AbortSignal
}

class ReaderSemanticError extends Error {
  override name = 'ReaderSemanticError'
}

/** Takes `bytes`: the document keeps them as its archive, and its images are views of them. */
function parseFigFileSync(bytes: ArrayBuffer, options: ParseFigFileOptions = {}): SceneGraph {
  options.signal?.throwIfAborted()
  const reader = openReaderSession(bytes, options.populate)
  options.onPages?.(reader.pages)
  options.signal?.throwIfAborted()
  registerReaderSession(bytes, reader.session, reader.diagnostics)
  // Taken now, while the records are decoded: the archive outlives the reader's session.
  const archiveInfo = reader.session.archiveRecordInfo()
  const archive = localFigArchive(bytes, () => archiveInfo)
  registerFigArchive(reader.graph, archive)
  registerOriginalArchiveRequest(reader.graph, () => archive.original())
  makeDuplicateResourcesLocal(reader.graph, archiveInfo.duplicateResources)
  return reader.graph
}

/** Takes `buffer`: it moves to the worker, which reads it and keeps it as the original archive. */
export async function parseFigFileViaWorker(
  buffer: ArrayBuffer,
  options: ParseFigFileOptions,
  createWorker: () => Worker = createFigSessionWorker
): Promise<SceneGraph> {
  options.signal?.throwIfAborted()
  // The worker loads its own; this thread patches the archive on save, which reads it again.
  await loadFigDataDecompressor()
  return new Promise((resolve, reject) => {
    options.signal?.throwIfAborted()
    const worker = createWorker()
    const channel = new MessageChannel()
    const abort = () => {
      channel.port1.postMessage({ type: 'dispose' })
      channel.port1.close()
      worker.terminate()
      reject(new DOMException('Aborted', 'AbortError'))
    }
    options.signal?.addEventListener('abort', abort, { once: true })
    const cleanupAbort = () => options.signal?.removeEventListener('abort', abort)
    const fail = (error: Error) => {
      cleanupAbort()
      channel.port1.close()
      worker.terminate()
      reject(error)
    }

    channel.port1.onmessage = (e: MessageEvent<FigSessionResponse>) => {
      if (e.data.type === 'page-manifest') {
        options.onPages?.(e.data.pages)
        return
      }
      if (e.data.type !== 'graph') return
      if (e.data.error || !e.data.graph) {
        fail(new ReaderSemanticError(e.data.error ?? 'Worker failed to parse .fig file'))
        return
      }
      try {
        const graph = deserializeSceneGraph(e.data.graph)
        if (options.populate === 'first-page' || options.populate === 'none') {
          cleanupAbort()
          const { checkpoint, archiveInfo, archive: bytes } = e.data
          if (!checkpoint || !archiveInfo || !bytes) {
            throw new Error('Missing reader checkpoint')
          }
          registerReaderRecovery(graph, bytes, checkpoint, archiveInfo.recordIds)
          // The worker writes the archive back; without it the main thread does, from its copy.
          const archive = workerFigArchive(channel.port1, worker, () =>
            localFigArchive(bytes, () => archiveInfo)
          )
          registerFigPopulationWorker(graph, worker, channel.port1, () => archive.dropWorker())
          registerFigArchive(graph, archive)
          registerOriginalArchiveRequest(graph, () => archive.original())
          makeDuplicateResourcesLocal(graph, archiveInfo.duplicateResources)
        } else {
          cleanupAbort()
          channel.port1.close()
          worker.terminate()
          makeDuplicateResourcesLocal(graph, e.data.archiveInfo?.duplicateResources ?? [])
        }
        resolve(graph)
      } catch (error) {
        fail(toError(error))
      }
    }
    channel.port1.start()
    worker.onerror = (err) => fail(new Error(err.message || 'Worker failed to parse .fig file'))
    const request: FigSessionOpenRequest = {
      type: 'open',
      buffer,
      options: { populate: options.populate },
      port: channel.port2
    }
    try {
      worker.postMessage(request, [buffer, channel.port2])
    } catch (error) {
      fail(toError(error))
    }
  })
}

/**
 * Opens the file in a worker, which takes `buffer`. If the worker fails after taking it, the
 * main thread reads the archive again with `readAgain`.
 */
export async function parseFigFileInWorker(
  buffer: ArrayBuffer,
  options: ParseFigFileOptions,
  readAgain: () => Promise<ArrayBuffer>,
  createWorker: () => Worker = createFigSessionWorker
): Promise<SceneGraph> {
  try {
    return await parseFigFileViaWorker(buffer, options, createWorker)
  } catch (error) {
    if (options.signal?.aborted || error instanceof ReaderSemanticError) {
      throw error
    }
    console.warn('Worker parsing failed, falling back to main thread:', error)
    const archive =
      buffer.byteLength > 0 ? buffer : await readArchiveAgain(readAgain, options.signal)
    options.signal?.throwIfAborted()
    return parseFigFileSync(archive, options)
  }
}

async function readArchiveAgain(
  readAgain: () => Promise<ArrayBuffer>,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  try {
    return await readAgain()
  } catch (cause) {
    signal?.throwIfAborted()
    if (cause instanceof FigFileTooLargeError) {
      throw cause
    }
    throw new Error('The file changed while it was opening. Open it again.', { cause })
  }
}

/** Where a file's bytes come from; each call hands over bytes nothing else writes to. */
interface FigFileSource {
  forReader(): ArrayBuffer
  forWorker(): ArrayBuffer
  readAgain(): Promise<ArrayBuffer>
}

async function parseFigSource(
  source: FigFileSource,
  options: ParseFigFileOptions
): Promise<SceneGraph> {
  options.signal?.throwIfAborted()
  // Loaded here even when a worker opens the file: recovering its pages later reads the archive
  // again on this thread.
  await loadFigDataDecompressor()
  options.signal?.throwIfAborted()
  if (typeof Worker !== 'undefined' && IS_BROWSER) {
    return parseFigFileInWorker(source.forWorker(), options, () => source.readAgain())
  }
  return parseFigFileSync(source.forReader(), options)
}

/** Leaves `data` whole: the document reads and keeps one copy of it. */
export async function parseFigFile(
  data: ArrayBuffer | Uint8Array,
  options: ParseFigFileOptions = {}
): Promise<SceneGraph> {
  const view = data instanceof Uint8Array ? data : new Uint8Array(data)
  assertReadableArchiveSize(view.byteLength)
  const copy = () => copyFileBytes(view)
  return parseFigSource(
    { forReader: copy, forWorker: copy, readAgain: async () => copy() },
    options
  )
}

export async function readFigFile(
  file: File,
  options: ParseFigFileOptions = {}
): Promise<SceneGraph> {
  assertReadableArchiveSize(file.size)
  options.signal?.throwIfAborted()
  const readBytes = () => readFileBytes(file, options.signal)
  const buffer = await readBytes()
  return parseFigSource(
    { forReader: () => buffer, forWorker: () => buffer, readAgain: readBytes },
    options
  )
}
