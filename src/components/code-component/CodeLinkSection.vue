<script setup lang="ts">
import { isEqual } from 'es-toolkit'
import * as v from 'valibot'
import { computed, nextTick, reactive, ref, useTemplateRef, watch } from 'vue'

import {
  codeLinkOwner,
  codeLinkSchema,
  readCodeLink
} from '@open-pencil/scene-graph/code-components'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import ComponentPropertyRow from '@/components/component-props/ComponentPropertyRow.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/**
 * Where the code of the selected main component or component set is: the file by its path from
 * the repository's root, the name it is exported by, and the repository's address. A variant
 * shows its set's. The link is only a pointer for people and agents: nothing is read from the
 * file. A field commits on change or Enter; the link exists once it has a file.
 */
const { nodeId } = defineProps<{ nodeId: string }>()

const FIELDS = ['path', 'export', 'repository'] as const
type Field = (typeof FIELDS)[number]
const PATH_EXAMPLE = 'src/ui/Button.tsx'
const REPOSITORY_EXAMPLE = 'https://github.com/acme/app'

const store = useEditorStore()
const code = useMessages('code')

const owner = useSceneComputed(() => {
  const node = store.graph.getNode(nodeId)
  return node ? codeLinkOwner(store.graph, node) : undefined
})
const link = useSceneComputed(() => (owner.value ? readCodeLink(owner.value) : null))

/** Whether the fields are open before the link has a file to exist by. */
const adding = ref(false)
const shown = computed(() => !!link.value || adding.value)
const draft = reactive<Record<Field, string>>({ path: '', export: '', repository: '' })
const invalid = ref<Field[]>([])
const pathInput = useTemplateRef<{ focus: (options?: FocusOptions) => void }>('pathInput')

watch(
  link,
  (next) => {
    for (const field of FIELDS) draft[field] = next?.[field] ?? ''
    invalid.value = []
  },
  { immediate: true }
)

async function add() {
  adding.value = true
  await nextTick()
  pathInput.value?.focus()
}

function remove() {
  adding.value = false
  for (const field of FIELDS) draft[field] = ''
  invalid.value = []
  if (owner.value && link.value) store.setCodeLink(owner.value.id, null)
}

function commit() {
  const target = owner.value
  if (!target) return
  const written = Object.fromEntries(
    FIELDS.map((field) => [field, draft[field].trim()]).filter(([, text]) => text !== '')
  )
  // Fields filled in before the file are kept in the panel until there is one.
  if (!link.value && !('path' in written)) return
  const parsed = v.safeParse(codeLinkSchema, written)
  invalid.value = parsed.success
    ? []
    : FIELDS.filter((field) => parsed.issues.some((issue) => issue.path?.[0]?.key === field))
  if (!parsed.success || isEqual(parsed.output, link.value)) return
  store.setCodeLink(target.id, parsed.output)
}

const state = (field: Field) => (invalid.value.includes(field) ? 'invalid' : 'idle')
</script>

<template>
  <PanelSection v-if="owner" :label="code.linkSection" :empty="!shown" data-test-id="code-link">
    <template #actions>
      <IconButton
        v-if="shown"
        :label="code.linkRemove"
        data-test-id="code-link-remove"
        @click="remove"
      >
        <icon-lucide-minus class="size-3.5" />
      </IconButton>
      <IconButton v-else :label="code.linkAdd" data-test-id="code-link-add" @click="add">
        <icon-lucide-plus class="size-3.5" />
      </IconButton>
    </template>
    <div v-if="shown" class="flex flex-col gap-1">
      <ComponentPropertyRow :name="code.linkPath">
        <AppInput
          ref="pathInput"
          v-model="draft.path"
          :aria-label="code.linkPath"
          :placeholder="PATH_EXAMPLE"
          size="sm"
          tone="panel"
          :state="state('path')"
          :ui="{ input: 'font-mono' }"
          data-property="code-link-path"
          @change="commit"
          @enter="commit"
        />
      </ComponentPropertyRow>
      <ComponentPropertyRow :name="code.linkExport">
        <AppInput
          v-model="draft.export"
          :aria-label="code.linkExport"
          :placeholder="code.linkExportDefault"
          size="sm"
          tone="panel"
          :state="state('export')"
          :ui="{ input: 'font-mono' }"
          data-property="code-link-export"
          @change="commit"
          @enter="commit"
        />
      </ComponentPropertyRow>
      <ComponentPropertyRow :name="code.linkRepository">
        <AppInput
          v-model="draft.repository"
          type="url"
          :aria-label="code.linkRepository"
          :placeholder="REPOSITORY_EXAMPLE"
          size="sm"
          tone="panel"
          :state="state('repository')"
          data-property="code-link-repository"
          @change="commit"
          @enter="commit"
        />
      </ComponentPropertyRow>
    </div>
  </PanelSection>
</template>
