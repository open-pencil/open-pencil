<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'
import { acpPermissionOptionTestId, vTestId } from '@open-pencil/vue/testing'

import { ALLOW_MODE, type PermissionQuestion } from '@/app/shell/permission/questions'
import { summarizeToolCall } from '@/app/shell/permission/tool-call'
import BrandMark from '@/components/brand/BrandMark.vue'
import MarkdownContent from '@/components/markdown/MarkdownContent.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import permissionStyles from '@/theme/permission'

const { question, waiting = 0 } = defineProps<{
  question: PermissionQuestion
  /** How many more questions wait behind this one. */
  waiting?: number
}>()

const emit = defineEmits<{
  /** One of the question's options, or null to refuse it. */
  answer: [option: string | null]
}>()

const permissionTheme = tv(permissionStyles)
const ai = useMessages('ai')
const t = useMessages('permission')

const toolCall = computed(() => (question.kind === 'tool' ? question.params.toolCall : null))
const summary = computed(() => (toolCall.value ? summarizeToolCall(toolCall.value) : null))

const toolHeading = computed(() => {
  if (question.kind !== 'tool' || !summary.value) return ''
  const agent = question.agent
  const subject = summary.value.subject
  switch (subject.kind) {
    case 'command':
      return t.value.runCommand({ agent })
    case 'files':
      return {
        change: t.value.changeFile,
        delete: t.value.deleteFile,
        read: t.value.readFile
      }[subject.action]({ agent })
    case 'page':
      return t.value.openPage({ agent })
    default:
      return t.value.useTool({
        agent,
        tool: toolCall.value?.title || ai.value.unknownTool
      })
  }
})

const options = computed(() => (question.kind === 'tool' ? question.params.options : []))
// The refusal comes first and the agent's first allowing answer last, as dialogs order Cancel and
// the main action; its other allowing answers sit between.
const rejectOptions = computed(() => options.value.filter((o) => o.kind.startsWith('reject')))
const allowOptions = computed(() => options.value.filter((o) => o.kind.startsWith('allow')))
const mainOption = computed(() => allowOptions.value[0] ?? null)
const otherAllowOptions = computed(() => allowOptions.value.slice(1))
/**
 * More than one other allowing answer, as Claude Code offers to approve a plan, stack in full
 * from the main one down, as the agent's own prompt lists them, rather than shortening in a row.
 */
const stacked = computed(() => otherAllowOptions.value.length > 1)
const ui = computed(() => permissionTheme({ stacked: stacked.value }))
</script>

<template>
  <div data-slot="permission-question" :data-kind="question.kind" :class="ui.root()">
    <div :class="ui.main()">
      <BrandMark variant="app-icon" decorative :class="ui.icon()" />
      <div :class="ui.content()">
        <template v-if="question.kind === 'tool' && summary">
          <h1 :class="ui.title()">{{ toolHeading }}</h1>
          <p v-if="summary.reason" :class="ui.subtitle()">{{ summary.reason }}</p>
          <div v-if="summary.subject.kind === 'plan'" :class="ui.detail()">
            <MarkdownContent :content="summary.subject.plan" density="compact" :class="ui.plan()" />
          </div>
          <div v-else-if="summary.subject.kind === 'command'" :class="ui.detail()">
            <code dir="ltr" :class="ui.code()">{{ summary.subject.command }}</code>
          </div>
          <div v-else-if="summary.subject.kind === 'files'" :class="ui.detail()">
            <code v-for="path in summary.subject.paths" :key="path" dir="ltr" :class="ui.code()">{{
              path
            }}</code>
          </div>
          <div v-else-if="summary.subject.kind === 'page'" :class="ui.detail()">
            <code dir="ltr" :class="ui.code()">{{ summary.subject.url }}</code>
          </div>
          <dl v-else-if="summary.subject.fields.length > 0" :class="ui.detail()">
            <div v-for="field in summary.subject.fields" :key="field.name" :class="ui.field()">
              <dt :class="ui.fieldName()">{{ field.name }}</dt>
              <dd dir="ltr" :class="ui.fieldValue()">{{ field.value }}</dd>
            </div>
          </dl>
        </template>
        <template v-else-if="question.kind === 'file'">
          <h1 :class="ui.title()">{{ t.fileTitle }}</h1>
          <p :class="ui.subtitle()">
            {{
              (question.write ? t.fileWrite : t.fileRead)({
                client: question.client || t.fileSomeAgent,
                path: question.path
              })
            }}
          </p>
        </template>
        <template v-else-if="question.kind === 'mode'">
          <h1 :class="ui.title()">{{ t.modeTitle }}</h1>
          <p :class="ui.subtitle()">
            {{ t.modeRequest({ agent: question.agent, mode: question.mode }) }}
          </p>
        </template>
      </div>
    </div>

    <footer :class="ui.footer()">
      <p v-if="waiting > 0" :class="ui.waiting()">
        {{ t.moreWaiting({ count: String(waiting) }) }}
      </p>
      <div :class="ui.actions()">
        <template v-if="question.kind === 'tool' && stacked">
          <AppButton
            v-if="mainOption"
            v-test-id="acpPermissionOptionTestId(mainOption.kind)"
            color="primary"
            variant="solid"
            :class="ui.option()"
            @click="emit('answer', mainOption.optionId)"
          >
            <span :class="ui.optionLabel()">{{ mainOption.name }}</span>
          </AppButton>
          <AppButton
            v-for="option in otherAllowOptions"
            :key="option.optionId"
            v-test-id="acpPermissionOptionTestId(option.kind)"
            color="neutral"
            variant="outline"
            :class="ui.option()"
            @click="emit('answer', option.optionId)"
          >
            <span :class="ui.optionLabel()">{{ option.name }}</span>
          </AppButton>
          <AppButton
            v-for="option in rejectOptions"
            :key="option.optionId"
            v-test-id="acpPermissionOptionTestId(option.kind)"
            color="neutral"
            variant="ghost"
            :class="ui.option()"
            @click="emit('answer', option.optionId)"
          >
            <span :class="ui.optionLabel()">{{ option.name }}</span>
          </AppButton>
        </template>
        <template v-else-if="question.kind === 'tool'">
          <AppButton
            v-for="option in rejectOptions"
            :key="option.optionId"
            v-test-id="acpPermissionOptionTestId(option.kind)"
            color="neutral"
            variant="ghost"
            @click="emit('answer', option.optionId)"
          >
            {{ option.name }}
          </AppButton>
          <!-- The tooltip wraps the button, so keyboard focus on it shows a cut-off rule. -->
          <Tip
            v-for="option in otherAllowOptions"
            :key="option.optionId"
            truncated
            :label="option.name"
          >
            <AppButton
              v-test-id="acpPermissionOptionTestId(option.kind)"
              color="neutral"
              variant="outline"
              :class="ui.option()"
              @click="emit('answer', option.optionId)"
            >
              <span :class="ui.optionLabel()">{{ option.name }}</span>
            </AppButton>
          </Tip>
          <AppButton
            v-if="mainOption"
            v-test-id="acpPermissionOptionTestId(mainOption.kind)"
            color="primary"
            variant="solid"
            @click="emit('answer', mainOption.optionId)"
          >
            {{ mainOption.name }}
          </AppButton>
        </template>
        <template v-else>
          <AppButton color="neutral" variant="ghost" @click="emit('answer', null)">
            {{ question.kind === 'file' ? t.fileRefuse : t.modeKeep }}
          </AppButton>
          <AppButton color="primary" variant="solid" @click="emit('answer', ALLOW_MODE)">
            {{ question.kind === 'file' ? t.fileAllow : t.modeAllow }}
          </AppButton>
        </template>
      </div>
    </footer>
  </div>
</template>
