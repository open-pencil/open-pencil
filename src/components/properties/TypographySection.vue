<script setup lang="ts">
import { computed } from 'vue'

import type { TextCase, TextListType } from '@open-pencil/scene-graph'
import { MIXED, type MixedValue } from '@open-pencil/vue/controls/node-props'
import { fontAxisName, type FontFeatureSections } from '@open-pencil/vue/controls/typography'
import { useMessages } from '@open-pencil/vue/i18n'
import { TypographyControlsRoot } from '@open-pencil/vue/primitives/TypographyControls'

import { loadFont } from '@/app/editor/fonts'
import { openSettingsDialog } from '@/app/settings/dialog'
import { appMenuShortcutLabel } from '@/app/shell/menu/shortcut'
import FontPicker from '@/components/font-picker/FontPicker.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import LinkField from '@/components/links/LinkField.vue'
import SharedStyleField from '@/components/properties/shared-style/SharedStyleField.vue'
import DecorationSettings from '@/components/properties/typography/DecorationSettings.vue'
import FontAxisField from '@/components/properties/typography/FontAxisField.vue'
import FontFeaturesPopover from '@/components/properties/typography/FontFeaturesPopover.vue'
import LetterSpacingField from '@/components/properties/typography/LetterSpacingField.vue'
import LineHeightField from '@/components/properties/typography/LineHeightField.vue'
import VariableNumberField from '@/components/properties/VariableNumberField.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import LeftToRight from '@/components/ui/direction/LeftToRight.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import PanelToolbar from '@/components/ui/panel/PanelToolbar.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

const panels = useMessages('panels')
const typography = useMessages('panels/typography')
const menu = useMessages('menu')
const fonts = useMessages('fonts')
const fontLoader = { load: loadFont }
const alignmentOptions = computed(() => [
  { value: 'LEFT', label: panels.value.alignLeft },
  { value: 'CENTER', label: panels.value.alignCenterHorizontally },
  { value: 'RIGHT', label: panels.value.alignRight },
  { value: 'JUSTIFIED', label: panels.value.textAlignment }
])
const verticalAlignmentOptions = computed(() => [
  { value: 'TOP', label: panels.value.alignTop },
  { value: 'CENTER', label: panels.value.alignCenterVertically },
  { value: 'BOTTOM', label: panels.value.alignBottom }
])
const verticalTrimOptions = computed(() => [
  { value: 'NONE', label: typography.value.verticalTrimStandard },
  { value: 'CAP_HEIGHT', label: typography.value.verticalTrimCapHeight }
])
/** The cases a text can take; small caps only where its font draws them. */
function textCaseOptions(sections: FontFeatureSections | null) {
  return [
    { value: 'ORIGINAL', label: panels.value.textCaseOriginal },
    { value: 'UPPER', label: panels.value.textCaseUpper },
    { value: 'LOWER', label: panels.value.textCaseLower },
    { value: 'TITLE', label: panels.value.textCaseTitle },
    {
      value: 'SMALL_CAPS',
      label: typography.value.textCaseSmallCaps,
      disabled: !sections?.smallCaps
    },
    {
      value: 'SMALL_CAPS_FORCED',
      label: typography.value.textCaseSmallCapsForced,
      disabled: !sections?.forcedSmallCaps
    }
  ]
}
const listOptions = computed(() => [
  { value: 'NONE', label: panels.value.listNone },
  { value: 'UNORDERED', label: panels.value.listBulleted },
  { value: 'ORDERED', label: panels.value.listNumbered },
  { value: 'CHECKLIST', label: panels.value.listChecklist }
])
const paragraphFields = computed(
  () =>
    [
      { key: 'listSpacing', label: panels.value.listSpacing, property: 'list-spacing' },
      {
        key: 'paragraphSpacing',
        label: panels.value.paragraphSpacing,
        property: 'paragraph-spacing'
      },
      { key: 'paragraphIndent', label: panels.value.paragraphIndent, property: 'paragraph-indent' }
    ] as const
)
const truncationOptions = computed(() => [
  { value: 'DISABLED', label: panels.value.truncationDisabled },
  { value: 'ENDING', label: panels.value.truncationEnding }
])
const commonFeatures = computed(() => [
  { tag: 'LIGA', label: panels.value.standardLigatures },
  { tag: 'CALT', label: panels.value.contextualAlternates },
  { tag: 'KERN', label: panels.value.kerning }
])

/** Empty when the text layers differ, so selects and segmented controls show no choice. */
function picked<T>(value: MixedValue<T>): T | '' {
  return value === MIXED ? '' : value
}

/** A value every text layer shares, or null when they differ. */
function shared<T>(value: MixedValue<T>): T | null {
  return value === MIXED ? null : value
}

/** Whether every text layer is underlined, or every one struck through. */
function decorated(value: MixedValue<string>): boolean {
  return value === 'UNDERLINE' || value === 'STRIKETHROUGH'
}
</script>

<template>
  <TypographyControlsRoot v-slot="ctx" :font-loader="fontLoader">
    <PanelSection v-if="ctx.node.value" :label="panels.typography" data-test-id="typography">
      <SharedStyleField kind="text" :label="panels.textStyle" />

      <PanelFieldGroup
        :label="panels.fontFamily"
        class="mb-1.5"
        :ui="{ container: 'flex-row items-center gap-1.5' }"
      >
        <FontPicker
          class="min-w-0 flex-1"
          :model-value="picked(ctx.merged('fontFamily'))"
          :label="panels.fontFamily"
          :placeholder="panels.mixed"
          @select="ctx.actions.setFamily"
        />
        <!-- Where fonts come from is an app preference; it lives in Settings. -->
        <IconButton
          :label="fonts.settingsTitle"
          size="xs"
          data-test-id="font-settings-trigger"
          @click="openSettingsDialog('fonts')"
        >
          <icon-lucide-settings class="size-3.5" />
        </IconButton>
        <Tip
          v-if="ctx.hasMissingFonts.value"
          :label="
            'Missing font' +
            (ctx.missingFonts.value.length > 1 ? 's' : '') +
            ': ' +
            ctx.missingFonts.value.join(', ')
          "
        >
          <icon-lucide-alert-triangle
            role="img"
            :aria-label="
              'Missing font' +
              (ctx.missingFonts.value.length > 1 ? 's' : '') +
              ': ' +
              ctx.missingFonts.value.join(', ')
            "
            class="size-3.5 shrink-0 text-warning-action"
          />
        </Tip>
      </PanelFieldGroup>

      <PanelGrid :columns="2" class="mb-3">
        <PanelFieldGroup :label="panels.fontWeight">
          <AppSelect
            :label="panels.fontWeight"
            :model-value="picked(ctx.faceName.value)"
            :options="ctx.faces.value"
            :placeholder="panels.mixed"
            @update:model-value="ctx.actions.setFace(String($event))"
          />
        </PanelFieldGroup>
        <PanelFieldGroup :label="panels.fontSize">
          <VariableNumberField
            :model-value="ctx.merged('fontSize')"
            :aria-label="panels.fontSize"
            :min="1"
            :max="1000"
            :node-id="ctx.node.value.id"
            :node-ids="ctx.nodes.value.map((text) => text.id)"
            binding-path="fontSize"
            @update:model-value="ctx.actions.updateProp('fontSize', $event)"
            @commit="(v: number, p: number) => ctx.actions.commitProp('fontSize', v, p)"
            @cancel="ctx.actions.cancelProp('fontSize')"
          />
        </PanelFieldGroup>
      </PanelGrid>

      <PanelGrid
        v-if="ctx.axes.value.length > 0"
        :columns="2"
        class="mb-3"
        data-property="variable-axes"
      >
        <PanelFieldGroup
          v-for="axis in ctx.axes.value"
          :key="axis.tag"
          :label="fontAxisName(typography, axis.tag, axis.name)"
        >
          <FontAxisField
            :axis="axis"
            :label="fontAxisName(typography, axis.tag, axis.name)"
            :optical-size-auto="ctx.opticalSizeAuto.value"
            @preview="ctx.actions.previewAxis(axis.tag, $event)"
            @commit="ctx.actions.setAxis(axis.tag, $event)"
            @cancel="ctx.actions.cancelAxis()"
            @update:optical-size-auto="ctx.actions.setOpticalSizeAuto($event)"
          />
        </PanelFieldGroup>
      </PanelGrid>

      <PanelGrid :columns="2" class="mb-3">
        <PanelFieldGroup :label="panels.lineHeight">
          <LineHeightField
            :nodes="ctx.nodes.value"
            @update="ctx.actions.updateProp('lineHeight', $event)"
            @commit="(v, p) => ctx.actions.commitProp('lineHeight', v, p)"
            @cancel="ctx.actions.cancelProp('lineHeight')"
          />
        </PanelFieldGroup>
        <PanelFieldGroup :label="panels.letterSpacing">
          <LetterSpacingField
            :nodes="ctx.nodes.value"
            @update="ctx.actions.updateProp('letterSpacing', $event)"
            @commit="(v, p) => ctx.actions.commitProp('letterSpacing', v, p)"
            @cancel="ctx.actions.cancelProp('letterSpacing')"
          />
        </PanelFieldGroup>
      </PanelGrid>

      <div class="border-t border-border pt-3">
        <PanelFieldGroup :label="panels.direction" class="mb-3">
          <AppSelect
            :label="panels.direction"
            :model-value="picked(ctx.merged('textDirection'))"
            :placeholder="panels.mixed"
            :options="[
              { value: 'AUTO', label: panels.auto },
              { value: 'LTR', label: 'LTR' },
              { value: 'RTL', label: 'RTL' }
            ]"
            @update:model-value="ctx.actions.setDirection($event as 'AUTO' | 'LTR' | 'RTL')"
          />
        </PanelFieldGroup>

        <PanelFieldGroup :label="panels.textAlignment" class="mb-3">
          <LeftToRight>
            <SegmentedControl
              :model-value="picked(ctx.merged('textAlignHorizontal'))"
              :options="alignmentOptions"
              :label="panels.textAlignment"
              @change="ctx.actions.align($event as 'LEFT' | 'CENTER' | 'RIGHT' | 'JUSTIFIED')"
            >
              <template #option="{ option }">
                <icon-lucide-align-left v-if="option.value === 'LEFT'" class="size-3.5" />
                <icon-lucide-align-center v-else-if="option.value === 'CENTER'" class="size-3.5" />
                <icon-lucide-align-right v-else-if="option.value === 'RIGHT'" class="size-3.5" />
                <icon-lucide-align-justify v-else class="size-3.5" />
              </template>
            </SegmentedControl>
          </LeftToRight>
        </PanelFieldGroup>

        <PanelFieldGroup :label="panels.verticalTextAlignment" class="mb-3">
          <SegmentedControl
            :model-value="picked(ctx.merged('textAlignVertical'))"
            :options="verticalAlignmentOptions"
            :label="panels.verticalTextAlignment"
            @change="ctx.actions.setVerticalAlign($event as 'TOP' | 'CENTER' | 'BOTTOM')"
          >
            <template #option="{ option }">
              <icon-lucide-align-vertical-justify-start
                v-if="option.value === 'TOP'"
                class="size-3.5"
              />
              <icon-lucide-align-vertical-justify-center
                v-else-if="option.value === 'CENTER'"
                class="size-3.5"
              />
              <icon-lucide-align-vertical-justify-end v-else class="size-3.5" />
            </template>
          </SegmentedControl>
        </PanelFieldGroup>

        <PanelFieldGroup :label="typography.verticalTrim" class="mb-3">
          <AppSelect
            :label="typography.verticalTrim"
            :model-value="picked(ctx.merged('leadingTrim'))"
            :placeholder="panels.mixed"
            :options="verticalTrimOptions"
            data-property="vertical-trim"
            @update:model-value="ctx.actions.setLeadingTrim($event as 'NONE' | 'CAP_HEIGHT')"
          />
        </PanelFieldGroup>
      </div>

      <div class="border-t border-border pt-3">
        <PanelFieldGroup
          :label="panels.textFormatting"
          class="mb-3"
          :ui="{ container: 'flex-row gap-1.5' }"
        >
          <PanelToolbar :label="panels.textFormatting">
            <IconButton
              :label="`${menu.bold} (${appMenuShortcutLabel('text.bold')})`"
              size="xs"
              :active="ctx.activeFormatting.value.includes('bold')"
              @click="ctx.actions.toggleBold"
            >
              <icon-lucide-bold class="size-3.5" />
            </IconButton>
            <IconButton
              :label="`${menu.italic} (${appMenuShortcutLabel('text.italic')})`"
              size="xs"
              :active="ctx.activeFormatting.value.includes('italic')"
              @click="ctx.actions.toggleItalic"
            >
              <icon-lucide-italic class="size-3.5" />
            </IconButton>
            <IconButton
              :label="`${menu.underline} (${appMenuShortcutLabel('text.underline')})`"
              size="xs"
              :active="ctx.activeFormatting.value.includes('underline')"
              @click="ctx.actions.toggleDecoration('UNDERLINE')"
            >
              <icon-lucide-underline class="size-3.5" />
            </IconButton>
            <IconButton
              :label="menu.strikethrough"
              size="xs"
              :active="ctx.activeFormatting.value.includes('strikethrough')"
              @click="ctx.actions.toggleDecoration('STRIKETHROUGH')"
            >
              <icon-lucide-strikethrough class="size-3.5" />
            </IconButton>
          </PanelToolbar>
        </PanelFieldGroup>

        <DecorationSettings
          v-if="decorated(ctx.merged('textDecoration'))"
          :node="ctx.node.value"
          :decoration="ctx.merged('textDecoration') as 'UNDERLINE' | 'STRIKETHROUGH'"
          :decoration-style="picked(ctx.merged('textDecorationStyle'))"
          :skip-ink="picked(ctx.merged('textDecorationSkipInk'))"
          :fills="shared(ctx.merged('textDecorationFills'))"
          :thickness="ctx.merged('textDecorationThickness')"
          :offset="ctx.merged('textUnderlineOffset')"
          @style="ctx.actions.setDecorationStyle($event)"
          @skip-ink="ctx.actions.setDecorationSkipInk($event)"
          @update="(key, value) => ctx.actions.updateProp(key, value)"
          @commit="(key) => ctx.actions.commitProp(key, null, null)"
          @cancel="(key) => ctx.actions.cancelProp(key)"
        />

        <LinkField v-if="ctx.nodes.value.length === 1" :node-id="ctx.node.value.id" />

        <PanelGrid :columns="2" class="mb-3">
          <PanelFieldGroup :label="panels.textCase">
            <AppSelect
              :label="panels.textCase"
              :model-value="picked(ctx.merged('textCase'))"
              :placeholder="panels.mixed"
              :options="textCaseOptions(ctx.fontFeatures.value)"
              @update:model-value="ctx.actions.setTextCase($event as TextCase)"
            />
          </PanelFieldGroup>
          <PanelFieldGroup :label="panels.truncation">
            <AppSelect
              :label="panels.truncation"
              :model-value="picked(ctx.merged('textTruncation'))"
              :placeholder="panels.mixed"
              :options="truncationOptions"
              @update:model-value="ctx.actions.setTruncation($event as 'DISABLED' | 'ENDING')"
            />
          </PanelFieldGroup>
        </PanelGrid>

        <PanelFieldGroup
          v-if="ctx.merged('textTruncation') === 'ENDING'"
          :label="panels.maxLines"
          class="mb-3"
        >
          <NumberField
            :model-value="ctx.merged('maxLines') ?? 1"
            :aria-label="panels.maxLines"
            :min="1"
            :step="1"
            data-property="max-lines"
            @update:model-value="
              ctx.actions.updateProp('maxLines', Math.max(1, Math.round($event)))
            "
            @commit="
              (value: number, previous: number) =>
                ctx.actions.commitProp('maxLines', value, previous)
            "
            @cancel="ctx.actions.cancelProp('maxLines')"
          />
        </PanelFieldGroup>
      </div>

      <div class="border-t border-border pt-3">
        <PanelFieldGroup
          :label="panels.listsAndParagraphs"
          class="mb-3"
          data-property="lists-and-paragraphs"
        >
          <div class="flex flex-col gap-1.5">
            <div class="flex items-center gap-1.5">
              <SegmentedControl
                class="flex-1"
                :model-value="ctx.listType.value ?? ''"
                :options="listOptions"
                :label="panels.listStyle"
                data-property="list-style"
                @change="ctx.actions.setListType($event as TextListType)"
              >
                <template #option="{ option }">
                  <icon-lucide-list v-if="option.value === 'UNORDERED'" class="size-3.5" />
                  <icon-lucide-list-ordered
                    v-else-if="option.value === 'ORDERED'"
                    class="size-3.5"
                  />
                  <icon-lucide-list-todo
                    v-else-if="option.value === 'CHECKLIST'"
                    class="size-3.5"
                  />
                  <icon-lucide-minus v-else class="size-3.5" />
                </template>
              </SegmentedControl>
              <IconButton
                :label="panels.hangingLists"
                :active="ctx.merged('hangingList') === true"
                data-property="hanging-lists"
                @click="ctx.actions.setHangingList(ctx.merged('hangingList') !== true)"
              >
                <icon-lucide-list-indent-decrease class="size-3.5" />
              </IconButton>
            </div>
            <PanelGrid :columns="3">
              <Tip v-for="field in paragraphFields" :key="field.key" :label="field.label">
                <NumberField
                  :model-value="ctx.paragraphSpacing(field.key)"
                  :aria-label="field.label"
                  :min="0"
                  :disabled="field.key === 'listSpacing' && ctx.listType.value === 'NONE'"
                  :data-property="field.property"
                  @update:model-value="
                    ctx.actions.previewParagraphSpacing(field.key, Math.max(0, $event))
                  "
                  @commit="
                    (value: number) =>
                      ctx.actions.setParagraphSpacing(field.key, Math.max(0, value))
                  "
                  @cancel="ctx.actions.cancelParagraphSpacing()"
                >
                  <template #icon>
                    <icon-lucide-between-vertical-start
                      v-if="field.key === 'listSpacing'"
                      class="size-3"
                    />
                    <icon-lucide-pilcrow
                      v-else-if="field.key === 'paragraphSpacing'"
                      class="size-3"
                    />
                    <icon-lucide-arrow-right-to-line v-else class="size-3" />
                  </template>
                </NumberField>
              </Tip>
            </PanelGrid>
          </div>
        </PanelFieldGroup>
      </div>

      <div class="grid gap-2.5 border-t border-border pt-3">
        <label
          v-for="feature in commonFeatures"
          :key="feature.tag"
          class="flex items-center justify-between gap-1.5 text-2xs text-muted"
        >
          <span>{{ feature.label }}</span>
          <AppSwitch
            :model-value="ctx.fontFeature(feature.tag) === true"
            :label="feature.label"
            :data-property="`font-feature-${feature.tag.toLowerCase()}`"
            @update:model-value="ctx.actions.setFontFeature(feature.tag, $event)"
          />
        </label>
        <!-- Shown once the font's features are read, so it opens on them, not on an empty list. -->
        <FontFeaturesPopover
          v-if="ctx.fontFeatures.value"
          :sections="ctx.fontFeatures.value"
          :feature-sets="ctx.nodes.value.map((node) => node.fontFeatures)"
          :enabled="ctx.fontFeature"
          @set="(label, changes) => ctx.actions.setFontFeatures(label, changes)"
        />
      </div>
    </PanelSection>
  </TypographyControlsRoot>
</template>
