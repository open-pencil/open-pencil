import { decode, parseFilename } from 'ufo'

import { anySignal, DEADLINE_MS } from '@open-pencil/std/timing'

/**
 * The document at `url`, named as its address names it. The download, its body included, may take
 * as long as a large transfer.
 */
export async function downloadDocument(url: string, signal: AbortSignal): Promise<File> {
  const response = await fetch(url, {
    signal: anySignal([signal, AbortSignal.timeout(DEADLINE_MS.transfer)])
  })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const name = decode(parseFilename(url, { strict: false }) ?? '') || 'Document'
  return new File([await response.blob()], name)
}
