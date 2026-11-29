import { serveEmbedder } from '#embed/frame'
import { connectOpenPencilFrame } from '#embed/page'

import { FakeWindow, pair } from '@open-pencil/test-support/embed/windows'

const PAGE = 'https://host.example'
const FRAME = 'https://design.example'

/**
 * A page connected to a frame that records what it opens and exports `exported`; the page keeps
 * the files the frame saves when `save` is on.
 */
export function connectWith(options: { save: boolean; failOpen?: string }) {
  const pageWindow = new FakeWindow(PAGE)
  const frameWindow = new FakeWindow(FRAME)
  const { toPage, toFrame } = pair(pageWindow, frameWindow)
  const kept: File[] = []
  const page = connectOpenPencilFrame(
    { contentWindow: toFrame },
    {
      origin: FRAME,
      listener: pageWindow,
      save: options.save
        ? ({ file }) => {
            kept.push(file)
            return {}
          }
        : undefined
    }
  )
  const opened: Array<{ name: string; save: boolean }> = []
  const connection = serveEmbedder({
    origin: PAGE,
    listener: frameWindow,
    page: toPage,
    handlers: {
      open: ({ file, save }) => {
        if (options.failOpen) throw new Error(options.failOpen)
        opened.push({ name: file.name, save })
        return {}
      },
      export: () => ({ file: new File(['exported'], 'design.fig') })
    }
  })
  return { page, frame: { connection, opened }, kept, pageWindow, frameWindow, toPage, toFrame }
}
