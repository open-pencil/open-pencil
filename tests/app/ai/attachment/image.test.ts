import { describe, expect, test } from 'bun:test'

import type { LanguageModel } from 'ai'

import { ACP_AGENTS } from '@open-pencil/core/constants'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'
import { asDouble } from '@open-pencil/test-support/doubles'
import { localeSetting, messageStores } from '@open-pencil/vue/i18n'

import type { AgentQuestion } from '@/app/ai/agents/acp/oneoff'
import {
  analyzeAttachedImages,
  designMessageWithImageFindings,
  VisionModelUnavailableError,
  type ImageAnalysisDependencies
} from '@/app/ai/attachment/image/analyze'
import {
  prepareImageAttachment,
  rasterizeSVGAttachment,
  validateImageAttachmentFile
} from '@/app/ai/attachment/image/prepare'
import type { PreparedImageAttachment } from '@/app/ai/attachment/image/types'
import type { AIModelRuntime } from '@/app/ai/models/runtime'
import type { EditorStore } from '@/app/editor/session/create'

const claude = expectDefined(
  ACP_AGENTS.find((agent) => agent.id === 'claude-code'),
  'Claude agent'
)
const image: PreparedImageAttachment = {
  data: new Uint8Array([4, 5, 6]),
  blob: new Blob(),
  mediaType: 'image/png',
  originalWidth: 1600,
  originalHeight: 900,
  width: 1280,
  height: 720
}

const secondImage: PreparedImageAttachment = {
  ...image,
  data: new Uint8Array([7, 8, 9])
}

describe('image attachment analysis', () => {
  test('rejects unsupported and oversized source files', () => {
    expect(validateImageAttachmentFile(new File(['x'], 'image.gif', { type: 'image/gif' }))).toBe(
      'Choose a PNG, JPEG, or WebP image.'
    )
    expect(
      validateImageAttachmentFile(
        new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'image.png', {
          type: 'image/png'
        })
      )
    ).toBe('Images must be 20 MB or smaller.')
  })

  test('rejects an oversized SVG in the interface language', async () => {
    const savedLocale = localeSetting.get()
    const messages = messageStores['ai/attachments']
    const german = createDeferred<string>()
    const stop = messages.listen(({ attachmentImageSize }) => german.resolve(attachmentImageSize))
    try {
      localeSetting.set('de')
      expect(await german.promise).toBe('Bilder dürfen höchstens 20 MB groß sein.')
      const file = new File([new Uint8Array(20 * 1024 * 1024 + 1)], 'icon.svg', {
        type: 'image/svg+xml'
      })
      await expect(rasterizeSVGAttachment(file)).rejects.toThrow(
        'Bilder dürfen höchstens 20 MB groß sein.'
      )
    } finally {
      stop()
      localeSetting.set(savedLocale)
    }
  })

  test('fails with a controlled error without browser image APIs', async () => {
    await expect(
      prepareImageAttachment(new File(['png'], 'image.png', { type: 'image/png' }))
    ).rejects.toThrow('Image attachments are unavailable in this environment.')
  })

  test('sends all bounded images only to Vision and returns text findings', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, { width: 2560, height: 1600 })
    const requests: unknown[] = []
    const store = asDouble<EditorStore>({
      graph,
      state: { currentPageId: page.id, selectedIds: new Set([frame.id]) },
      renderExportImage: async () => new Uint8Array([1, 2, 3])
    })
    const dependencies: ImageAnalysisDependencies = {
      createRuntime: async () =>
        ({
          kind: 'direct',
          model: {} as LanguageModel,
          role: {
            requestedRole: 'vision',
            profile: {
              modelID: 'anthropic/claude-sonnet-4.6',
              customModelID: '',
              maxOutputTokens: 8000,
              thinkingLevel: 'low'
            },
            connection: { providerID: 'openrouter' }
          }
        }) as never,
      inspect: async (options) => {
        requests.push(options)
        return { text: 'Use a tighter grid and stronger heading contrast.' } as never
      }
    }

    const findings = await analyzeAttachedImages(
      store,
      'Match this layout',
      [image, secondImage],
      dependencies
    )

    expect(findings).toBe('Use a tighter grid and stronger heading contrast.')
    const request = requests[0] as {
      providerOptions?: unknown
      messages: Array<{ content: Array<{ type: string; data?: Uint8Array }> }>
    }
    expect(request.providerOptions).toEqual({ openrouter: { reasoning: { effort: 'low' } } })
    expect(request.messages[0]?.content.map((part) => part.type)).toEqual([
      'text',
      'file',
      'file',
      'file'
    ])
    expect(request.messages[0]?.content[1]?.data).toEqual(image.data)
    expect(request.messages[0]?.content[2]?.data).toEqual(secondImage.data)
  })

  describe('when a coding agent holds Vision', () => {
    const agentRuntime = (kind: 'acp' | 'harness') => ({
      createRuntime: async () =>
        asDouble<AIModelRuntime>({
          kind,
          agent: claude,
          model: 'opus',
          role: { requestedRole: 'vision', profile: { maxOutputTokens: 8000 } }
        }),
      inspect: async () => {
        throw new Error('A direct model is not in play.')
      }
    })

    test('asks the agent about all images, the selection included, and returns its findings', async () => {
      const graph = new SceneGraph()
      const page = graph.getPages()[0]
      const frame = graph.createNode('FRAME', page.id, { width: 2560, height: 1600 })
      const store = asDouble<EditorStore>({
        graph,
        state: { currentPageId: page.id, selectedIds: new Set([frame.id]) },
        renderExportImage: async () => new Uint8Array([1, 2, 3])
      })
      const asked: Array<{ id: string; question: AgentQuestion }> = []

      const findings = await analyzeAttachedImages(store, 'Match this layout', [image], {
        ...agentRuntime('acp'),
        askAgent: async ({ id }, question) => {
          asked.push({ id, question })
          return 'A tighter grid.'
        }
      })

      expect(findings).toBe('A tighter grid.')
      expect(asked).toHaveLength(1)
      expect(asked[0]?.id).toBe('claude-code')
      expect(asked[0]?.question.model).toBe('opus')
      expect(asked[0]?.question.text).toContain('Match this layout')
      expect(asked[0]?.question.images).toEqual([
        { mediaType: 'image/png', data: image.data },
        { mediaType: 'image/png', data: new Uint8Array([1, 2, 3]) }
      ])
    })

    test('keeps Pi on the unavailable path', async () => {
      const store = asDouble<EditorStore>({ state: { selectedIds: new Set() } })
      await expect(
        analyzeAttachedImages(store, 'Look', [image], agentRuntime('harness'))
      ).rejects.toBeInstanceOf(VisionModelUnavailableError)
    })
  })

  test('passes textual findings rather than image data to Design', () => {
    const message = designMessageWithImageFindings(
      'Match this layout',
      ['first.png', 'second.png'],
      'Use a 12-column grid.'
    )

    expect(message).toContain('Match this layout')
    expect(message).toContain('first.png')
    expect(message).toContain('second.png')
    expect(message).toContain('Use a 12-column grid.')
    expect(message).not.toContain('base64')
  })
})
