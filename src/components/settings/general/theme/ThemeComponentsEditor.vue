<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'
import { vTestId } from '@open-pencil/vue/testing'

import type { ThemeDefinition } from '@/app/shell/theme/define'
import {
  componentFields,
  isOverridden,
  setSlotClasses,
  setThemedDefault,
  setVariantClasses,
  slotClasses,
  themedDefault,
  variantClasses
} from '@/app/shell/theme/settings/components'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import type { ThemeOverrides } from '@/components/ui/theming'
import { THEMED_COMPONENTS, type ThemedComponent } from '@/components/ui/theming/components'
import theme from '@/theme/settings/theme/components-editor'
import specimenTheme from '@/theme/settings/theme/specimen'

import { COMPONENT_SPECIMENS } from './specimens'
import ThemeScope from './ThemeScope.vue'

/**
 * How a theme restyles the shared components, in the shape of their own theme files: classes for
 * each slot and for each value of a variant, which merge over the component's own, and the variant
 * each kind of component takes when an instance chooses none.
 */
const draft = defineModel<ThemeDefinition>({ required: true })

const messages = useMessages('settings')
const styles = tv(theme)()
const specimenStyles = tv(specimenTheme)()

/**
 * Unset in the default-variant selects: a value no variant takes, and not empty, which a select
 * keeps for having nothing chosen.
 */
const AS_DESIGNED = '*'

const names = Object.keys(THEMED_COMPONENTS) as ThemedComponent[]
const query = ref('')
const shown = computed(() => {
  const words = query.value.trim().toLowerCase()
  return words ? names.filter((name) => name.toLowerCase().includes(words)) : names
})
const selected = ref<ThemedComponent>('button')
const fields = computed(() => componentFields(selected.value))
const components = computed<ThemeOverrides>(() => draft.value.components ?? {})
const specimen = computed(() => COMPONENT_SPECIMENS[selected.value])

function update(next: ThemeOverrides): void {
  draft.value = { ...draft.value, components: next }
}

function defaultOptions(variant: (typeof fields.value.variants)[number]) {
  return [
    {
      value: AS_DESIGNED,
      label: variant.defaultValue
        ? messages.value.themeVariantAsDesigned({ value: variant.defaultValue })
        : messages.value.themeVariantUnset
    },
    ...variant.values.map((value) => ({ value: value.value, label: value.value }))
  ]
}

function reset(): void {
  const { [selected.value]: _removed, ...rest } = components.value
  update(rest)
}
</script>

<template>
  <div :class="styles.root()">
    <div :class="styles.list()">
      <AppInput
        v-model="query"
        type="search"
        size="sm"
        :aria-label="messages.themeComponentsSearch"
        :placeholder="messages.themeComponentsSearch"
      >
        <template #leading><icon-lucide-search class="size-3.5" /></template>
      </AppInput>
      <div :class="styles.items()" role="listbox" :aria-label="messages.themeTabComponents">
        <button
          v-for="name in shown"
          :key="name"
          type="button"
          role="option"
          :aria-selected="name === selected"
          :data-active="name === selected"
          v-test-id="`theme-component-${name}`"
          :class="styles.item()"
          @click="selected = name"
        >
          {{ name }}
          <span v-if="isOverridden(components, name)" :class="styles.changed()">
            <span class="sr-only">{{ messages.themeComponentChanged }}</span>
          </span>
        </button>
        <AppPlaceholder
          v-if="shown.length === 0"
          size="compact"
          :fill="false"
          :label="messages.themeComponentsNone"
        />
      </div>
    </div>
    <div :class="styles.detail()">
      <div :class="styles.header()">
        <h3 :class="styles.title()">{{ selected }}</h3>
        <AppButton
          v-if="isOverridden(components, selected)"
          variant="ghost"
          size="xs"
          class="ms-auto"
          @click="reset"
        >
          <template #leading><icon-lucide-rotate-ccw /></template>
          {{ messages.themeComponentReset }}
        </AppButton>
      </div>
      <p :class="styles.description()">{{ messages.themeComponentsDescription }}</p>
      <ThemeScope :definition="draft" :class="styles.specimen()" data-test-id="theme-specimen">
        <div :class="specimenStyles.root()"><component :is="specimen" v-if="specimen" /></div>
      </ThemeScope>
      <div :class="styles.fields()">
        <section v-if="fields.variants.length" :class="styles.section()">
          <h4 :class="styles.sectionTitle()">{{ messages.themeDefaultVariants }}</h4>
          <label v-for="variant in fields.variants" :key="variant.name" :class="styles.field()">
            <span :class="styles.fieldLabel()">{{ variant.name }}</span>
            <AppSelect
              :model-value="themedDefault(components, selected, variant.name) ?? AS_DESIGNED"
              :label="variant.name"
              :options="defaultOptions(variant)"
              size="sm"
              @update:model-value="
                update(
                  setThemedDefault(
                    components,
                    selected,
                    variant.name,
                    $event === AS_DESIGNED ? undefined : String($event)
                  )
                )
              "
            />
          </label>
        </section>
        <section :class="styles.section()">
          <h4 :class="styles.sectionTitle()">{{ messages.themeSlots }}</h4>
          <label v-for="slot in fields.slots" :key="slot.slot" :class="styles.field()">
            <span :class="styles.fieldLabel()">{{ slot.slot }}</span>
            <AppInput
              :model-value="slotClasses(components, selected, slot.slot)"
              size="sm"
              :aria-label="slot.slot"
              :placeholder="slot.defaults"
              v-test-id="`theme-slot-${slot.slot}`"
              spellcheck="false"
              @update:model-value="
                update(setSlotClasses(components, selected, slot.slot, String($event)))
              "
            />
          </label>
        </section>
        <section v-if="fields.variants.length" :class="styles.section()">
          <h4 :class="styles.sectionTitle()">{{ messages.themeVariants }}</h4>
          <AppCollapsible
            v-for="variant in fields.variants"
            :key="variant.name"
            :label="variant.name"
          >
            <div :class="styles.values()">
              <template v-for="value in variant.values" :key="value.value">
                <label v-for="slot in value.slots" :key="slot.slot" :class="styles.field()">
                  <span :class="styles.fieldLabel()">
                    {{ fields.slotted ? `${value.value} · ${slot.slot}` : value.value }}
                  </span>
                  <AppInput
                    :model-value="
                      variantClasses(components, selected, variant.name, value.value, slot.slot)
                    "
                    size="sm"
                    :aria-label="`${variant.name} ${value.value} ${slot.slot}`"
                    :placeholder="slot.defaults"
                    spellcheck="false"
                    @update:model-value="
                      update(
                        setVariantClasses(
                          components,
                          selected,
                          variant.name,
                          value.value,
                          slot.slot,
                          String($event),
                          fields.slotted
                        )
                      )
                    "
                  />
                </label>
              </template>
            </div>
          </AppCollapsible>
        </section>
      </div>
    </div>
  </div>
</template>
