import 'fake-indexeddb/auto'
import { afterEach, beforeEach, spyOn } from 'bun:test'

import type { ToolExecutionOptions } from 'ai'
import { effectScope, shallowRef, toRaw, type EffectScope } from 'vue'

import { FigmaAPI } from '@open-pencil/core/figma-api'

import { snapshotMessages } from '@/app/ai/chat/history/messages'
import { changePreviewSize } from '@/app/ai/chat/preferences'
import type { ChatInstance } from '@/app/ai/chat/submission/types'
import { useChatSubmission } from '@/app/ai/chat/submission/use'
import { clearTurns } from '@/app/ai/reply/turns'
import { followTurnUndo } from '@/app/ai/reply/undo'
import * as figmaFactory from '@/app/automation/bridge/figma-factory'
import { createEditorStore } from '@/app/editor/session/create'
import { appPreferences } from '@/app/settings/preferences/store'

type EditorStore = ReturnType<typeof createEditorStore>

export function toolCall(toolCallId: string): ToolExecutionOptions<unknown> {
  return { toolCallId, messages: [], context: undefined }
}

/**
 * A fresh editor for each test whose chat replies edit it, with the chat following undo as the
 * document's chat does, and the change previews off.
 */
export function useTurnTestEditor() {
  let test: { store: EditorStore; scope: EffectScope; restore: () => void } | null = null

  beforeEach(() => {
    const previousPreferences = structuredClone(toRaw(appPreferences.value))
    changePreviewSize.value = 'off'
    const factory = spyOn(figmaFactory, 'makeFigmaFromStore').mockImplementation(
      (editor, pageId) => {
        const api = new FigmaAPI(editor.graph)
        api.currentPage = api.wrapNode(pageId ?? editor.state.currentPageId)
        return api
      }
    )
    const store = createEditorStore()
    test = {
      store,
      scope: effectScope(),
      restore: () => {
        appPreferences.value = previousPreferences
        factory.mockRestore()
        store.dispose()
      }
    }
  })

  afterEach(() => {
    clearTurns()
    test?.scope.stop()
    test?.restore()
    test = null
  })

  function current() {
    if (!test) throw new Error('The editor exists only while a test runs')
    return test
  }

  return {
    get store() {
      return current().store
    },
    width: (id: string) => current().store.graph.getNode(id)?.width,
    newCard: () =>
      current().store.graph.createNode('FRAME', current().store.state.currentPageId, {
        name: 'Card',
        width: 100,
        height: 60
      }),
    /** The panel's submission for `chat`, whose history is flushed as the panel's is. */
    submission(
      chat: ChatInstance,
      ensureChat: () => Promise<ChatInstance | null> = async () => chat,
      active = shallowRef<ChatInstance | null>(chat),
      /** The history's save after the snapshot; done at once by default. */
      save: () => Promise<void> = () => Promise.resolve()
    ) {
      const { store, scope } = current()
      // The document's chat keeps the marks, which the panel's submission does not.
      scope.run(() => followTurnUndo({ chat: active }))
      return useChatSubmission({
        chat: active,
        ensureChat,
        clearFailure: () => undefined,
        getEditor: () => store,
        messages: shallowRef({
          openSettings: '',
          requestFailed: '',
          visionUnavailable: '',
          cloudUnavailable: '',
          runSetup: '',
          agentSetup: {
            'companion-missing': '',
            'companion-outdated': '',
            'mcp-outdated': '',
            'pi-sign-in': '',
            'pi-model': ''
          }
        }),
        reportError: () => undefined,
        openModelSettings: () => undefined,
        openSetup: () => undefined,
        // Like the history's flush, this snapshots the messages synchronously, so a message that
        // cannot be cloned throws here instead of becoming a rejected promise.
        flush: () => {
          snapshotMessages(chat.messages)
          return save()
        }
      })
    }
  }
}
