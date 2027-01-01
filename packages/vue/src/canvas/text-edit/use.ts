import { useEventListener } from '@vueuse/core'
import { shallowRef, type Ref } from 'vue'

import type { Editor } from '@open-pencil/core'

import { useMessages } from '#vue/i18n'

import { createTextClipboardActions } from './clipboard'
import { createCaretBlink, createTextCompositionHandlers, createTextEditActions } from './editing'
import { createTextFormattingActions } from './formatting'
import { createTextKeyDownHandler } from './keyboard'
import { createTextListActions } from './paragraphs'
import { createSpecInsertKeys } from './spec-insert'
import { focusTextAreaOnCanvasPointerDown, useTextEditingSession } from './textarea'

/**
 * Bridges DOM text input and the editor's canvas text-editing model.
 *
 * This composable manages textarea-backed input, IME composition, caret
 * blinking, keyboard editing behavior, text formatting shortcuts, and syncing
 * text/style-run updates back into the scene graph.
 */
/** The characters that close inline Markdown in a spec: emphasis, strikethrough, and code. */
const MARK_DELIMITERS: ReadonlySet<string> = new Set(['*', '_', '~', '`'])

export function useTextEdit(
  canvasRef: Ref<HTMLCanvasElement | null>,
  store: Editor,
  options?: {
    isEnabled?: () => boolean
    /** Opens where a link for the selected characters is typed, which Mod+K asks for. */
    addLink?: () => void
  }
) {
  const textareaRef = shallowRef<HTMLTextAreaElement | null>(null)
  const panels = useMessages('panels')
  const { resetBlink, stopBlink } = createCaretBlink(store)
  const textEditActions = createTextEditActions(store)
  const {
    getEditingNode,
    insertText,
    replaceComposedText,
    restoreComposition,
    finishComposition,
    deleteText,
    typingStyleAtCaret,
    setTypingStyleAtCaret
  } = textEditActions
  const { toggleBold, toggleItalic, toggleUnderline, toggleStrikethrough, setAlignment } =
    createTextFormattingActions(store, typingStyleAtCaret, setTypingStyleAtCaret)
  const { toggleListType, changeIndentation } = createTextListActions(store)

  const { handleCopy, handleCut, handlePaste } = createTextClipboardActions({
    store,
    insertText,
    deleteText,
    resetBlink
  })
  const {
    isComposing,
    onCompositionStart,
    onCompositionUpdate,
    onCompositionEnd,
    onInput,
    resetComposition
  } = createTextCompositionHandlers({
    textareaRef,
    getEditingNode,
    // A space typed after shorthand at the start of a spec paragraph turns it into its kind,
    // and a delimiter closing inline Markdown, such as the last `*` of `**bold**`, styles it.
    insertText: (text, node) => {
      insertText(text, node)
      // A board's `- ` or `[ ] ` starts a list, as in FigJam; a spec reads its own shorthand.
      if (text === ' ') {
        if (!store.applyListShorthand()) void store.applySpecShorthand()
      } else if (MARK_DELIMITERS.has(text)) void store.applySpecInlineMark()
      // A `/` starting a word opens the menu of blocks to insert.
      else if (text === '/') store.openSpecInsertMenu()
    },
    replaceComposedText,
    restoreComposition,
    // Text an input method commits opens the `/` menu as typed text does.
    finishComposition: () => {
      finishComposition()
      store.openSpecInsertMenu()
    },
    resetBlink
  })

  const onKeyDown = createTextKeyDownHandler({
    store,
    canvasRef,
    getEditingNode,
    isComposing,
    insertText,
    deleteText,
    resetBlink,
    handleCopy,
    handleCut,
    handlePaste,
    toggleBold,
    toggleItalic,
    toggleUnderline,
    toggleStrikethrough,
    setAlignment,
    toggleListType,
    changeIndentation,
    addLink: options?.addLink,
    specInsertTakes: createSpecInsertKeys(store, () => panels.value)
  })

  useEventListener(textareaRef, 'input', onInput)
  useEventListener(textareaRef, 'compositionstart', onCompositionStart)
  useEventListener(textareaRef, 'compositionupdate', onCompositionUpdate)
  useEventListener(textareaRef, 'compositionend', onCompositionEnd)
  useEventListener(textareaRef, 'keydown', onKeyDown)
  useEventListener(canvasRef, 'mousedown', () =>
    focusTextAreaOnCanvasPointerDown(textareaRef, store)
  )

  useTextEditingSession({
    store,
    textareaRef,
    resetBlink,
    stopBlink,
    resetComposition,
    isEnabled: options?.isEnabled
  })
}
