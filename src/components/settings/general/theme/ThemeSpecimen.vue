<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { themeStyle, type ThemeDefinition } from '@/app/shell/theme/define'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import theme from '@/theme/settings/theme/specimen'

/**
 * A theme at work, with real controls in its colors, whatever theme the page around it is in. It is a
 * picture: inert, so its controls take no focus and leave the dialog's own the only ones read out.
 */
const { definition } = defineProps<{ definition: ThemeDefinition }>()

const messages = useMessages('settings')
const common = useMessages('common')
const styles = tv(theme)()
const style = computed(() => themeStyle(definition))
const width = ref('1440')
</script>

<template>
  <div data-slot="theme-specimen" inert aria-hidden="true" :style="style" :class="styles.root()">
    <div :class="styles.layers()">
      <p :class="styles.heading()">{{ messages.themeSpecimenLayers }}</p>
      <div :class="styles.selected()">
        <icon-lucide-frame :class="styles.icon()" />{{ messages.themeSpecimenFrame }}
      </div>
      <div :class="styles.row()">
        <icon-lucide-type :class="styles.icon()" />{{ messages.themeSpecimenTitle }}
      </div>
      <div :class="styles.row()">
        <icon-lucide-component :class="styles.componentIcon()" />{{ messages.themeSpecimenButton }}
      </div>
    </div>
    <div :class="styles.canvas()">
      <div :class="styles.frame()" />
      <div :class="styles.properties()">
        <p :class="styles.description()">{{ messages.themeSpecimenDescription }}</p>
        <label :class="styles.field()">
          <span :class="styles.fieldLabel()">{{ messages.themeSpecimenWidth }}</span>
          <AppInput v-model="width" size="xs" tone="panel" />
        </label>
        <div :class="styles.actions()">
          <AppButton color="primary" variant="solid" size="xs">{{ common.save }}</AppButton>
          <AppButton variant="outline" size="xs">{{ common.cancel }}</AppButton>
          <span :class="styles.link()">{{ messages.themeSpecimenLink }}</span>
        </div>
        <p :class="styles.warning()">
          <icon-lucide-triangle-alert class="size-3 shrink-0" />{{ messages.themeSpecimenWarning }}
        </p>
      </div>
    </div>
  </div>
</template>
