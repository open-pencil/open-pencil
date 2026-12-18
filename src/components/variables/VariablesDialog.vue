<script setup lang="ts">
import { useFileDialog } from '@vueuse/core'
import { DialogTitle } from 'reka-ui'
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'

import type { DesignTokenBundle } from '@open-pencil/core/io/formats/design-tokens'
import { errorMessage } from '@open-pencil/std/errors'
import { useDocumentShortcuts } from '@open-pencil/vue/editor/keyboard'
import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { createTokenCopy } from '@/app/editor/tokens/copy'
import {
  copyDesignMarkdown,
  placeDesignSystemSpec,
  DESIGN_TOKEN_FILE_ACCEPT,
  exportDesignTokenArchive,
  readDesignTokenImport
} from '@/app/editor/tokens/design-tokens'
import {
  pendingTokenImport,
  pendingVariableFocus,
  type VariableFocus
} from '@/app/editor/tokens/dialog'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import IconButton from '@/components/ui/button/IconButton.vue'
import { AppDialogClose, AppDialogRoot } from '@/components/ui/dialog'
import TokensPanel from '@/components/variables/TokensPanel.vue'

const store = useEditorStore()
const open = computed({
  get: () => store.state.variablesOpen,
  set: (value: boolean) => {
    store.state.variablesOpen = value
  }
})

/** Undo and redo reach the document from inside the dialog, as they do on the canvas. */
const onKeydown = useDocumentShortcuts()

const variables = useMessages('variables/panel')
const common = useMessages('common')
/** Expanding gives a large design system most of the window; it is kept for this session. */
const expanded = ref(false)
const copyTokens = createTokenCopy(store)

const TokenImportDialog = defineAsyncComponent(
  () => import('@/components/variables/TokenImportDialog.vue')
)
const importBundle = shallowRef<DesignTokenBundle | null>(null)
const importOpen = ref(false)

function reportFailure(error: unknown) {
  toast.error(notificationMessages.get().operationFailed({ error: errorMessage(error) }))
}

/** The latest import asked for; an earlier one still reading does not replace its preview. */
let importRequest = 0

/** Token files, a folder's worth, or a zip of them; the import dialog shows what they would do. */
function importFiles(files: readonly File[]) {
  const request = ++importRequest
  void (async () => {
    const bundle = await readDesignTokenImport(files)
    if (request !== importRequest) return
    importBundle.value = bundle
    importOpen.value = true
  })().catch((error: unknown) => {
    if (request === importRequest) reportFailure(error)
  })
}

const tokenFiles = useFileDialog({ accept: DESIGN_TOKEN_FILE_ACCEPT, multiple: true, reset: true })
tokenFiles.onChange((files) => {
  if (files?.length) importFiles([...files])
})

/**
 * A token folder, as the CLI's dtcg export writes one: the resolver at its root and one
 * token file per collection mode in folders below it. A folder pick keeps every file's
 * path inside it, which is how the resolver's `$ref`s find the files; picking the
 * resolver on its own cannot, since a file picker gives no path to its siblings.
 */
const tokenFolder = useFileDialog({
  accept: DESIGN_TOKEN_FILE_ACCEPT,
  multiple: true,
  reset: true,
  directory: true
})
tokenFolder.onChange((files) => {
  if (files?.length) importFiles([...files])
})

// Token files dropped on the window come here through the document's pending import.
const pendingImport = pendingTokenImport(store)
watch(
  pendingImport,
  (files) => {
    if (!files) return
    pendingImport.value = null
    importFiles(files)
  },
  { immediate: true }
)

// A variable opened from elsewhere, such as a spec's token, is shown in its collection.
const pendingFocus = pendingVariableFocus(store)
const focus = shallowRef<VariableFocus | null>(null)
watch(
  pendingFocus,
  (request) => {
    if (!request) return
    pendingFocus.value = null
    focus.value = request
  },
  { immediate: true }
)

function exportTokens() {
  exportDesignTokenArchive(store).catch(reportFailure)
}

function copyDesignMarkdownTokens() {
  copyDesignMarkdown(store).catch(reportFailure)
}

function placeDesignSpec() {
  placeDesignSystemSpec(store).catch(reportFailure)
}
</script>

<template>
  <AppDialogRoot
    v-model:open="open"
    :size="expanded ? 'screen' : 'xl'"
    :height="expanded ? 'screen' : 'full'"
    data-test-id="variables-dialog"
    @keydown="onKeydown"
    :aria-describedby="undefined"
  >
    <DialogTitle class="sr-only">{{ variables.localVariables }}</DialogTitle>
    <TokensPanel
      :focus="focus"
      @copy="copyTokens"
      @copy-design-markdown="copyDesignMarkdownTokens"
      @place-design-spec="placeDesignSpec"
      @export="exportTokens"
    >
      <template #actions>
        <IconButton
          :label="variables.importDesignTokens"
          data-test-id="variables-import-tokens"
          @click="tokenFiles.open()"
        >
          <icon-lucide-file-input class="size-3.5" />
        </IconButton>
        <IconButton
          :label="variables.importDesignTokensFolder"
          data-test-id="variables-import-tokens-folder"
          @click="tokenFolder.open()"
        >
          <icon-lucide-folder-input class="size-3.5" />
        </IconButton>
        <IconButton
          :label="expanded ? variables.collapse : variables.expand"
          data-test-id="variables-expand"
          @click="expanded = !expanded"
        >
          <icon-lucide-minimize-2 v-if="expanded" class="size-3.5" />
          <icon-lucide-maximize-2 v-else class="size-3.5" />
        </IconButton>
        <AppDialogClose :ariaLabel="common.close" />
      </template>
    </TokensPanel>
    <TokenImportDialog v-if="importBundle" v-model:open="importOpen" :bundle="importBundle" />
  </AppDialogRoot>
</template>
