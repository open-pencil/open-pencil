<script setup lang="ts">
import { omit } from 'es-toolkit/object'
import { tv } from 'tailwind-variants'
import { computed, ref, shallowRef, watch } from 'vue'

import { colorToHex, parseColor } from '@open-pencil/scene-graph/color'
import {
  appearanceColors,
  THEME_COLOR_TOKENS,
  type ThemeAppearance,
  type ThemeColorRole
} from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'
import type { PickerCancelCause } from '@open-pencil/vue/primitives/ColorPicker'

import { resolveTheme, type ThemeDefinition } from '@/app/shell/theme/define'
import type { ThemeSeeds } from '@/app/shell/theme/derive'
import { THEME_NAME_MAX_LENGTH } from '@/app/shell/theme/schema'
import FontPicker from '@/components/font-picker/FontPicker.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import AppDialogCancel from '@/components/ui/dialog/AppDialogCancel.vue'
import AppFormDialog from '@/components/ui/dialog/AppFormDialog.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { AppTabsContent, AppTabsList, AppTabsRoot, AppTabsTrigger } from '@/components/ui/tabs'
import theme from '@/theme/settings/theme/editor'

import ThemeColorField from './ThemeColorField.vue'
import ThemeComponentsEditor from './ThemeComponentsEditor.vue'
import ThemeWindow from './ThemeWindow.vue'

/**
 * Edits a theme the opener filled in before opening it: its name, appearance, the colors the rest
 * derive from, its corners, font, and any color set exactly, beside a window drawn in them, and how
 * it restyles each component. Saving hands the theme back; the app changes only then.
 */
const {
  heading,
  deletable = false,
  nameError,
  saveError,
  exportError
} = defineProps<{
  heading: string
  /** The theme is one of the person's own, kept on this device, which they can delete. */
  deletable?: boolean
  /** Why the name cannot be saved, from the settings form that checks it. */
  nameError?: string
  /** Why the theme was not saved, which keeps the editor open. */
  saveError?: string
  /** Why exporting the draft failed, shown beside its button for another try. */
  exportError?: string
}>()
const open = defineModel<boolean>('open', { default: false })
const draft = defineModel<ThemeDefinition>('theme', { required: true })
const emit = defineEmits<{ save: []; blurName: []; exportDraft: []; delete: [] }>()

const messages = useMessages('settings')
const menu = useMessages('menu')
const common = useMessages('common')
const styles = tv(theme)()
/** The editor opens on the theme's colors each time. */
const tab = ref('theme')
watch(open, (value) => {
  if (value) tab.value = 'theme'
})

const SEEDS = ['background', 'text', 'accent'] as const satisfies readonly (keyof ThemeSeeds)[]
const ROLES = Object.keys(THEME_COLOR_TOKENS) as ThemeColorRole[]
/** Corner scales offered, by the label of each. */
const CORNERS = { square: 0, default: 1, round: 2 } as const
type Corners = keyof typeof CORNERS

const resolved = computed(() => resolveTheme(draft.value))
const reference = computed(() => appearanceColors[draft.value.appearance])
const seedLabels = computed(() => ({
  background: messages.value.themeBackground,
  text: messages.value.themeText,
  accent: messages.value.themeAccent
}))
const appearanceOptions = computed(() => [
  { value: 'light' as const, label: menu.value.themeLight },
  { value: 'dark' as const, label: menu.value.themeDark }
])
const cornerOptions = computed(() => [
  { value: 'square' as const, label: messages.value.themeCornersSquare },
  { value: 'default' as const, label: messages.value.themeCornersDefault },
  { value: 'round' as const, label: messages.value.themeCornersRound }
])
const corners = computed<Corners>({
  get: () => {
    const radius = draft.value.radius ?? 1
    if (radius <= 0) return 'square'
    return radius > 1 ? 'round' : 'default'
  },
  set: (value) => update({ radius: CORNERS[value] })
})
/** The picked text did not read on every surface, so the theme uses another. */
const textMoved = computed(() => {
  const picked = draft.value.colors?.text
  return (
    picked !== undefined &&
    colorToHex(parseColor(picked)) !== colorToHex(parseColor(resolved.value.colors.text))
  )
})

/**
 * The theme as the editor last wrote it: a picker emits its change and its commit in one tick,
 * before the new theme comes back down as `draft`.
 */
const latest = shallowRef(draft.value)
watch(draft, (theme) => (latest.value = theme), { flush: 'sync' })

/** The theme when a color picker opened, which Escape returns to, an exact color's absence too. */
const beforePick = shallowRef<ThemeDefinition | null>(null)
/** The theme as the picker's last finished change left it, which a press put back returns to. */
const settledPick = shallowRef<ThemeDefinition | null>(null)

function onPickerOpen(open: boolean): void {
  beforePick.value = open ? latest.value : null
  settledPick.value = beforePick.value
}

function onPickerCancel(cause: PickerCancelCause): void {
  const restore = cause === 'escape' ? beforePick.value : settledPick.value
  if (restore) draft.value = restore
}

function update(change: Partial<ThemeDefinition>): void {
  const next = { ...latest.value, ...change }
  latest.value = next
  draft.value = next
}

function seedValue(seed: keyof ThemeSeeds): string {
  return draft.value.colors?.[seed] ?? reference.value[seed]
}

function updateSeed(seed: keyof ThemeSeeds, value: string): void {
  update({ colors: { ...latest.value.colors, [seed]: value } })
}

/** Another appearance's background and text would not suit it; the accent goes with either. */
function updateAppearance(appearance: ThemeAppearance): void {
  update({ appearance, colors: { accent: latest.value.colors?.accent } })
}

function updateFont(family: string | undefined): void {
  const { font: _font, ...rest } = latest.value
  const next = family ? { ...rest, font: family } : rest
  latest.value = next
  draft.value = next
}

function updateExact(role: ThemeColorRole, value: string | undefined): void {
  const rest = omit(latest.value.tokens ?? {}, [role])
  update({ tokens: value === undefined ? rest : { ...rest, [role]: value } })
}
</script>

<template>
  <AppFormDialog
    v-model:open="open"
    :heading="heading"
    size="xl"
    height="full"
    @submit="emit('save')"
  >
    <AppTabsRoot v-model="tab" :class="styles.tabs()">
      <AppTabsList :label="heading">
        <AppTabsTrigger value="theme">{{ messages.themeTabTheme }}</AppTabsTrigger>
        <AppTabsTrigger value="components" data-test-id="theme-tab-components">
          {{ messages.themeTabComponents }}
        </AppTabsTrigger>
      </AppTabsList>
      <AppTabsContent value="theme" :class="styles.content()">
        <div :class="styles.theme()">
          <div :class="styles.fields()">
            <AppFormField
              v-slot="{ id, invalid, describedBy }"
              :label="messages.themeName"
              :error="nameError"
            >
              <AppInput
                :id="id"
                :model-value="draft.name"
                size="md"
                :maxlength="THEME_NAME_MAX_LENGTH"
                :aria-invalid="invalid"
                :aria-describedby="describedBy"
                autofocus
                @update:model-value="update({ name: String($event) })"
                @blur="emit('blurName')"
              />
            </AppFormField>
            <AppFormField v-slot="{ labelId }" :label="messages.themeAppearance" :label-for="false">
              <SegmentedControl
                :model-value="draft.appearance"
                :options="appearanceOptions"
                :aria-labelledby="labelId"
                @update:model-value="updateAppearance"
              />
            </AppFormField>
            <div :class="styles.colors()">
              <ThemeColorField
                v-for="seed in SEEDS"
                :key="seed"
                :label="seedLabels[seed]"
                :value="seedValue(seed)"
                @update="updateSeed(seed, $event)"
                @open-change="onPickerOpen"
                @commit="settledPick = latest"
                @cancel="onPickerCancel"
              />
            </div>
            <AppAlert v-if="textMoved" :heading="messages.themeTextAdjusted" />
            <AppAlert v-if="saveError" tone="error" :heading="saveError">
              <!-- The draft survives in a file while the person frees room, then comes back by import. -->
              <template #actions>
                <AppButton variant="outline" size="xs" @click="emit('exportDraft')">{{
                  messages.themeExport
                }}</AppButton>
              </template>
            </AppAlert>
            <AppAlert v-if="exportError" tone="error" :heading="exportError" />
            <AppFormField v-slot="{ labelId }" :label="messages.themeCorners" :label-for="false">
              <SegmentedControl
                v-model="corners"
                :options="cornerOptions"
                :aria-labelledby="labelId"
              />
            </AppFormField>
            <AppFormField
              :label="messages.themeFont"
              :hint="messages.themeFontDescription"
              :label-for="false"
            >
              <div :class="styles.font()">
                <FontPicker
                  class="min-w-0 flex-1"
                  :model-value="draft.font ?? ''"
                  :label="messages.themeFont"
                  :placeholder="messages.themeFontDefault"
                  @select="updateFont"
                />
                <IconButton
                  v-if="draft.font"
                  :label="messages.themeColorReset"
                  size="xs"
                  @click="updateFont(undefined)"
                >
                  <icon-lucide-rotate-ccw class="size-3" />
                </IconButton>
              </div>
            </AppFormField>
            <AppCollapsible :label="messages.themeExactColors">
              <p class="pt-1 text-2xs text-muted">{{ messages.themeExactColorsDescription }}</p>
              <div :class="styles.exact()">
                <div v-for="role in ROLES" :key="role" :class="styles.exactRow()">
                  <ThemeColorField
                    compact
                    :label="role"
                    :value="resolved.colors[role]"
                    :modified="draft.tokens?.[role] !== undefined"
                    class="min-w-0 flex-1"
                    @update="updateExact(role, $event)"
                    @open-change="onPickerOpen"
                    @commit="settledPick = latest"
                    @cancel="onPickerCancel"
                  />
                  <IconButton
                    v-if="draft.tokens?.[role] !== undefined"
                    :label="messages.themeColorReset"
                    size="xs"
                    @click="updateExact(role, undefined)"
                  >
                    <icon-lucide-rotate-ccw class="size-3" />
                  </IconButton>
                </div>
              </div>
            </AppCollapsible>
          </div>
          <div :class="styles.preview()">
            <span :class="styles.previewLabel()">{{ messages.themePreview }}</span>
            <ThemeWindow :definition="draft" />
          </div>
        </div>
      </AppTabsContent>
      <AppTabsContent value="components" :class="styles.content()">
        <ThemeComponentsEditor v-model="draft" />
      </AppTabsContent>
    </AppTabsRoot>
    <template #footer-start>
      <AppButton v-if="deletable" color="error" variant="ghost" @click="emit('delete')">
        {{ messages.themeDelete }}
      </AppButton>
      <AppButton variant="ghost" @click="emit('exportDraft')">{{ messages.themeExport }}</AppButton>
    </template>
    <template #footer>
      <AppDialogCancel />
      <AppButton type="submit" color="primary" variant="solid">{{ common.save }}</AppButton>
    </template>
  </AppFormDialog>
</template>
