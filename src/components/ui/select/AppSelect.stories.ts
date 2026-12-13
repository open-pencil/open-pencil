import { computed, ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import selectTheme from '@/theme/select/app'

import preview from '#storybook/preview'

import AppCombobox from './AppCombobox.vue'
import AppSelect from './AppSelect.vue'

const meta = preview.meta({
  title: 'Design System/Selection/Select',
  parameters: {
    docs: { description: { component: 'A choice among options, in each size and state.' } }
  },
  render: () => ({
    components: { AppSelect, AppButton },
    setup() {
      const russian = ref(false)
      const value = ref('dark')
      const options = computed(() => [
        { value: 'dark', label: russian.value ? 'Тёмная' : 'Dark' },
        { value: 'light', label: russian.value ? 'Светлая' : 'Light' }
      ])
      return { russian, value, options }
    },
    template: `
      <div class="flex w-64 flex-col gap-4">
        <AppSelect v-model="value" :options="options" label="Theme" />
        <AppButton variant="outline" @click="russian = !russian">Switch language</AppButton>
      </div>`
  })
})

export const ReactiveLabels = meta.story()

export const Grouped = meta.story({
  render: () => ({
    components: { AppSelect },
    setup() {
      const value = ref('MULTIPLY')
      const groups = [
        { options: [{ value: 'NORMAL', label: 'Normal' }] },
        {
          options: [
            { value: 'DARKEN', label: 'Darken' },
            { value: 'MULTIPLY', label: 'Multiply' }
          ]
        },
        {
          label: 'Lighten',
          options: [
            { value: 'LIGHTEN', label: 'Lighten' },
            { value: 'SCREEN', label: 'Screen' }
          ]
        }
      ]
      return { value, groups }
    },
    template: `
      <div class="w-40 p-16">
        <AppSelect v-model="value" :groups="groups" label="Blend mode" />
      </div>`
  })
})

/** An action under the options, such as opening where they are managed; `close` shuts the menu. */
export const WithFooter = meta.story({
  render: () => ({
    components: { AppSelect },
    setup() {
      const value = ref('sonnet')
      const managed = ref(0)
      const groups = [
        {
          label: 'Design agent',
          options: [
            { value: 'sonnet', label: 'Sonnet' },
            { value: 'opus', label: 'Opus' }
          ]
        }
      ]
      return { value, groups, managed }
    },
    template: `
      <div class="w-48 p-16">
        <AppSelect v-model="value" :groups="groups" label="Model">
          <template #footer="{ close }">
            <button
              type="button"
              class="flex h-6 w-full items-center rounded-md pe-2 ps-6 text-start text-muted hover:bg-hover"
              @click="managed++; close()"
            >
              Manage models…
            </button>
          </template>
        </AppSelect>
      </div>`
  })
})

/** Each row is one step of the control scale: the input, select, combobox, and button line up. */
export const ControlSizes = meta.story({
  render: () => ({
    components: { AppSelect, AppButton, AppCombobox, AppInput },
    setup() {
      const sizes = ['xs', 'sm', 'md', 'lg'] as const
      const text = ref('Name')
      const value = ref('dark')
      const model = ref('gpt')
      const options = [
        { value: 'dark', label: 'Dark' },
        { value: 'light', label: 'Light' }
      ]
      const models = [
        { value: 'gpt', label: 'GPT' },
        { value: 'claude', label: 'Claude' }
      ]
      return { sizes, text, value, model, options, models }
    },
    template: `
      <div class="flex w-[36rem] flex-col gap-3">
        <div v-for="size in sizes" :key="size" class="flex items-center gap-2" :data-size="size">
          <AppInput v-model="text" :size="size" aria-label="Name" class="flex-1" />
          <AppSelect v-model="value" :size="size" :options="options" label="Theme" :ui="{ trigger: 'w-28' }" />
          <AppCombobox v-model="model" :size="size" :options="models" label="Model" :ui="{ trigger: 'w-28' }" />
          <AppButton :size="size" variant="outline">Save</AppButton>
        </div>
      </div>`
  })
})

type SelectArgs = { size: keyof typeof selectTheme.variants.size; disabled: boolean }

/** A closed select in each size, as OpenPencil's own UI kit draws it (`parameters.openpencil`). */
export const Variants = meta.type<{ args: SelectArgs }>().story({
  args: { size: 'xs', disabled: false },
  argTypes: { size: { control: 'select', options: Object.keys(selectTheme.variants.size) } },
  parameters: {
    openpencil: { variants: { size: 'Size' }, states: true, cell: { width: 176, height: 52 } }
  },
  render: (args: SelectArgs) => ({
    components: { AppSelect },
    setup: () => ({
      args,
      value: ref('center'),
      options: [
        { value: 'left', label: 'Left' },
        { value: 'center', label: 'Center' },
        { value: 'right', label: 'Right' }
      ]
    }),
    template: `<AppSelect v-model="value" :options="options" :size="args.size"
      :disabled="args.disabled" label="Alignment" class="w-40" />`
  })
})
