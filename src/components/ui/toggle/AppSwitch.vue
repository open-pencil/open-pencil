<script lang="ts">
import type { ComponentUI } from '@/components/ui/types'
import type { SwitchTheme } from '@/theme/toggle/switch'

export type AppSwitchUI = ComponentUI<SwitchTheme>

export interface AppSwitchProps {
  label: string
  size?: keyof SwitchTheme['variants']['size']
  state?: keyof SwitchTheme['variants']['state']
  ui?: AppSwitchUI
}
</script>

<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

import { useSwitchUI } from './ui'

const { label, size, state, ui } = defineProps<AppSwitchProps>()
const modelValue = defineModel<boolean>({ required: true })
const { styles } = useSwitchUI({
  variants: () => ({ size, state }),
  ui: () => ({ root: ui?.root, thumb: ui?.thumb })
})
</script>

<template>
  <SwitchRoot
    v-model="modelValue"
    :aria-label="label"
    :data-mixed="state === 'mixed' || undefined"
    :class="styles.root"
  >
    <SwitchThumb :class="styles.thumb" />
  </SwitchRoot>
</template>
