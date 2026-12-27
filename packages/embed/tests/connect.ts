import { serveEmbedder } from '#embed/frame'
import { connectOpenPencil } from '#embed/page'

import { FakeWindow, pair } from '@open-pencil/test-support/embed/windows'

export const PAGE = 'https://host.example'
export const FRAME = 'https://design.example'

/** The fake page and frame windows, and the frame element the page holds. */
export function windows() {
  const pageWindow = new FakeWindow(PAGE)
  const frameWindow = new FakeWindow(FRAME)
  const { toPage, toFrame } = pair(pageWindow, frameWindow)
  const element = { contentWindow: toFrame, src: `${FRAME}/?embedder=${PAGE}` }
  return { pageWindow, frameWindow, toPage, toFrame, element }
}

/**
 * A page connected to a frame that records what it opens and exports `exported`; the page keeps
 * the files the frame saves when `save` is on.
 */
export async function connectWith(options: { save: boolean; failOpen?: string }) {
  const { pageWindow, frameWindow, toPage, toFrame, element } = windows()
  const kept: File[] = []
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
  const page = await connectOpenPencil(element, {
    listener: pageWindow,
    save: options.save
      ? ({ file }) => {
          kept.push(file)
          return {}
        }
      : undefined
  })
  return { page, frame: { connection, opened }, kept, pageWindow, frameWindow, toPage, toFrame }
}
