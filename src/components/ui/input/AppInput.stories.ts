import { computed, ref } from 'vue'
import IconSearch from '~icons/lucide/search'
import IconX from '~icons/lucide/x'

import { inputTheme } from '@open-pencil/theme'

import preview from '#storybook/preview'

import AppButton from '../button/AppButton.vue'
import IconButton from '../button/IconButton.vue'
import AppInput from './AppInput.vue'

const meta = preview.meta({
  title: 'Design System/Inputs/Input',
  parameters: {
    docs: {
      description: {
        component: 'A text field, empty with its placeholder or filled, in each size.'
      }
    }
  },
  render: () => ({
    components: { AppInput, AppButton, IconButton, IconSearch, IconX },
    setup: () => {
      const search = ref<{ focus: () => void; select: () => void } | null>(null)
      function clear() {
        query.value = ''
        search.value?.focus()
      }
      const query = ref('')
      return {
        query,
        text: ref('Editable text'),
        search,
        clear,
        focusSearch: () => search.value?.focus(),
        selectSearch: () => search.value?.select()
      }
    },
    template: `<div class="flex max-w-sm flex-col gap-4 bg-panel p-6">
      <AppInput v-model="text" aria-label="Plain input" />
      <AppInput ref="search" v-model="query" type="search" name="search" aria-label="Search files" placeholder="Search files…" density="comfortable">
        <template #leading><IconSearch class="size-4" /></template>
        <template v-if="query" #trailing><IconButton label="Clear search" @click="clear"><IconX class="size-4" /></IconButton></template>
      </AppInput>
      <AppButton @click="focusSearch">Focus search</AppButton>
      <AppButton @click="selectSearch">Select search text</AppButton>
      <AppInput v-model="text" aria-label="Disabled input" disabled><template #leading><IconSearch class="size-4" /></template></AppInput>
    </div>`
  })
})
export const ConditionalTrailing = meta.story({
  render: () => ({
    components: { AppInput, IconButton, IconX },
    setup: () => ({ value: ref('') }),
    template: `<AppInput v-model="value" aria-label="Conditional trailing input">
      <template v-if="value" #trailing><IconButton label="Clear" @click="value = ''"><IconX class="size-4" /></IconButton></template>
    </AppInput>`
  })
})

export const Default = meta.story()

/**
 * One field in each size, empty and filled, as OpenPencil's own UI kit draws it: a set with every
 * interaction state that behaves as a text field, its text one Value property drawn as the
 * placeholder while empty (`parameters.openpencil`).
 */
export const Variants = meta
  .type<{
    args: { size: keyof typeof inputTheme.variants.size; filled: boolean; disabled: boolean }
  }>()
  .story({
    args: { size: 'sm', filled: true, disabled: false },
    argTypes: { size: { control: 'select', options: Object.keys(inputTheme.variants.size) } },
    parameters: {
      openpencil: {
        variants: { size: 'Size', filled: 'Filled' },
        states: true,
        behaviour: {
          values: { value: 'Value', filled: { property: 'Filled', on: 'On', off: 'Off' } },
          states: 'State'
        },
        element: 'TextField.Root',
        text: { Value: 'input' },
        cell: { width: 216, height: 52 }
      }
    },
    render: (args) => ({
      components: { AppInput },
      // A drawn field shows its value as written; the page never edits it.
      setup: () => ({ args, value: computed(() => (args.filled ? 'Frame 1' : '')) }),
      template: `<AppInput :model-value="value" :size="args.size" :disabled="args.disabled"
        placeholder="Frame 1" aria-label="Layer name" readonly class="w-48" />`
    })
  })
