<script setup lang="ts">
import { computedAsync } from '@vueuse/core'
import { tv } from 'tailwind-variants'
import { computed, type Component } from 'vue'
import IconFileText from '~icons/lucide/file-text'
import IconSwatchBook from '~icons/lucide/swatch-book'

import {
  readSpecMarkdown,
  specBlockOf,
  specBlockType,
  specTokenVariables,
  type SpecBlockType
} from '@open-pencil/core/specs'
import { isDesignSystemSpec, readSpecBlock } from '@open-pencil/scene-graph/specs'
import { useMessages } from '@open-pencil/vue/i18n'

import { showCodePanel } from '@/app/ai/chat/panel'
import { useEditorStore } from '@/app/editor/active-store'
import { openVariable } from '@/app/editor/tokens/dialog'
import LinkField from '@/components/links/LinkField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import FillSwatch from '@/components/ui/paint/FillSwatch.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import specControlsTheme from '@/theme/spec-controls'

import SpecControls from './SpecControls.vue'

/**
 * A selected spec's Markdown: edited live in the Code tab, copied, or exported as a `.md` file.
 */
const { nodeId } = defineProps<{ nodeId: string }>()

const store = useEditorStore()
const panels = useMessages('panels')
const common = useMessages('common')
/** A spec's Markdown now: each block's as written, or as Comark writes it from typed text. */
async function markdownOf(id: string): Promise<string> {
  const node = store.graph.getNode(id)
  return node ? readSpecMarkdown(store.graph, node) : ''
}

/** The variables the spec's tokens show, with their values now, each opening in the dialog. */
const tokens = computed(() => {
  void store.state.sceneVersion
  const spec = store.graph.getNode(nodeId)
  return spec ? specTokenVariables(store.graph, spec) : []
})

/** Whether the spec is a DESIGN.md, whose front matter and the document's tokens stay in step. */
const designSystem = computed(() => {
  void store.state.sceneVersion
  const spec = store.graph.getNode(nodeId)
  return spec ? isDesignSystemSpec(spec) : false
})

/** A spec's format: plain Markdown, or a DESIGN.md whose front matter holds the document's tokens. */
type SpecFormat = 'markdown' | 'design-md'

const FORMAT_ICONS: Record<SpecFormat, Component> = {
  markdown: IconFileText,
  'design-md': IconSwatchBook
}

const formats = computed(() => [
  { value: 'markdown', label: panels.value.specFormatMarkdown },
  { value: 'design-md', label: panels.value.specFormatDesignSystem }
])

const format = computed({
  get: (): SpecFormat => (designSystem.value ? 'design-md' : 'markdown'),
  set: (value: string | number) => {
    const on = value === 'design-md'
    if (on !== designSystem.value) void store.setSpecDesignSystem(nodeId, on)
  }
})

/** The glyph of a format option, whose value the select types as its model's. */
function formatIcon(value: string | number): Component {
  return value === 'design-md' ? FORMAT_ICONS['design-md'] : FORMAT_ICONS.markdown
}

const styles = tv(specControlsTheme)

/** The block being typed into and its selected words' marks, read again as either changes. */
const formatting = computed(() => {
  void store.state.sceneVersion
  return store.specFormatting()
})

/** The type of the block being typed into, which Comark reads from its Markdown. */
const blockType = computedAsync<SpecBlockType | null>(async () => {
  void store.state.sceneVersion
  const textId = formatting.value?.textId
  const node = textId ? store.graph.getNode(textId) : undefined
  const found = node ? specBlockOf(store.graph, node) : null
  const block = found ? readSpecBlock(found.layer) : null
  return block ? specBlockType(block) : null
}, null)
</script>

<template>
  <PanelSection :label="panels.spec">
    <template #actions>
      <AppCopyButton
        icon
        :value="() => markdownOf(nodeId)"
        :label="panels.specCopyMarkdown"
        :copied-label="common.copied"
      />
    </template>
    <div :class="styles().root()">
      <AppButton
        variant="soft"
        class="justify-self-start"
        data-test-id="spec-edit-markdown"
        @click="showCodePanel"
      >
        <icon-lucide-pencil class="size-3.5" />
        {{ panels.specEditMarkdown }}
      </AppButton>
      <PanelFieldGroup :label="panels.specFormat">
        <AppSelect
          v-model="format"
          :label="panels.specFormat"
          :options="formats"
          data-property="spec-format"
        >
          <template #leading>
            <component :is="FORMAT_ICONS[format]" class="me-1.5 size-3.5 shrink-0 text-muted" />
          </template>
          <template #option="{ option }">
            <span class="flex items-center gap-1.5">
              <component :is="formatIcon(option.value)" class="size-3.5 shrink-0" />
              {{ option.label }}
            </span>
          </template>
        </AppSelect>
      </PanelFieldGroup>
      <template v-if="formatting">
        <SpecControls
          :block-type="blockType"
          :marks="formatting.marks"
          @update:block-type="store.turnSpecBlockInto($event)"
          @toggle="store.toggleSpecMark($event)"
        />
        <LinkField :node-id="formatting.textId" />
      </template>
      <PanelFieldGroup v-if="tokens.length > 0" :label="panels.specTokens">
        <PanelItemRow v-for="token in tokens" :key="token.id" data-property="spec-token">
          <FillSwatch
            v-if="token.color"
            :fill="{ type: 'SOLID', visible: true, opacity: 1, color: token.color }"
            :ui="{ root: 'size-3.5 shrink-0 rounded-sm' }"
          />
          <icon-lucide-diamond v-else class="size-3.5 shrink-0 text-muted" />
          <span class="min-w-0 flex-1 truncate text-xs">{{ token.name }}</span>
          <span class="shrink-0 text-2xs text-muted tabular-nums">{{ token.text }}</span>
          <template #rail>
            <IconButton
              :label="panels.openVariable"
              data-property="spec-open-variable"
              @click="openVariable(store, token.id)"
            >
              <icon-lucide-square-arrow-out-up-right class="size-3.5" />
            </IconButton>
          </template>
        </PanelItemRow>
      </PanelFieldGroup>
    </div>
  </PanelSection>
</template>
