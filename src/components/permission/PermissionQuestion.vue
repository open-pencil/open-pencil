<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger
} from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed, useId } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'
import { acpPermissionOptionTestId, vTestId } from '@open-pencil/vue/testing'

import { ALLOW_MODE, type PermissionQuestion } from '@/app/shell/permission/questions'
import { summarizeToolCall } from '@/app/shell/permission/tool-call'
import BrandMark from '@/components/brand/BrandMark.vue'
import MarkdownContent from '@/components/markdown/MarkdownContent.vue'
import PermissionFields from '@/components/permission/PermissionFields.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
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
    case 'plan':
      return t.value.approvePlan({ agent })
    default: {
      const tool = summary.value.tool
      if (tool?.server)
        return t.value.useServerTool({ agent, tool: tool.name, server: tool.server })
      return t.value.useTool({ agent, tool: tool?.name ?? ai.value.unknownTool })
    }
  }
})

/** The tool's exact title, where the heading names it by a readable one or by its plan alone. */
const exactTitle = computed(() => {
  const { subject, tool } = summary.value ?? {}
  if (!tool) return undefined
  const isHidden =
    subject?.kind === 'plan' || (subject?.kind === 'tool' && tool.title !== tool.name)
  return isHidden ? tool.title : undefined
})
const exactTitleId = useId()

const options = computed(() => (question.kind === 'tool' ? question.params.options : []))
// The refusal comes first and the agent's first allowing answer last, as dialogs order Cancel and
// the main action. Its other allowing answers, such as a rule it offers to keep or Claude Code's
// ways to approve a plan, are the agent's own words and may run long: they wait in a menu joined
// to the main answer, where each reads whole, so the answers keep to one row.
const rejectOptions = computed(() => options.value.filter((o) => o.kind.startsWith('reject')))
const allowOptions = computed(() => options.value.filter((o) => o.kind.startsWith('allow')))
const mainOption = computed(() => allowOptions.value[0] ?? null)
const otherAllowOptions = computed(() => allowOptions.value.slice(1))
const ui = permissionTheme()
const menu = useMenuUI()
</script>

<template>
  <div data-slot="permission-question" :data-kind="question.kind" :class="ui.root()">
    <header :class="ui.header()">
      <BrandMark variant="app-icon" decorative :class="ui.icon()" />
      <div :class="ui.heading()">
        <template v-if="question.kind === 'tool' && summary">
          <Tip :label="exactTitle" side="bottom">
            <!-- Focusable, so the keyboard reaches the exact title as the pointer does. -->
            <h1
              :tabindex="exactTitle ? 0 : undefined"
              :aria-describedby="exactTitle ? exactTitleId : undefined"
              :class="ui.title()"
            >
              {{ toolHeading }}
            </h1>
          </Tip>
          <span v-if="exactTitle" :id="exactTitleId" hidden>{{ exactTitle }}</span>
          <p v-if="summary.reason" :class="ui.subtitle()">{{ summary.reason }}</p>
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
    </header>

    <template v-if="question.kind === 'tool' && summary">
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
      <PermissionFields
        v-else-if="summary.subject.fields.length > 0"
        :fields="summary.subject.fields"
        :class="ui.detail()"
      />
    </template>

    <footer :class="ui.footer()">
      <p v-if="waiting > 0" :class="ui.waiting()">
        {{ t.moreWaiting({ count: String(waiting) }) }}
      </p>
      <div :class="ui.actions()">
        <template v-if="question.kind === 'tool'">
          <!-- The tooltip wraps the button, so keyboard focus on it shows a cut-off answer. -->
          <Tip
            v-for="option in rejectOptions"
            :key="option.optionId"
            truncated
            :label="option.name"
          >
            <AppButton
              v-test-id="acpPermissionOptionTestId(option.kind)"
              color="neutral"
              variant="ghost"
              :class="ui.reject()"
              @click="emit('answer', option.optionId)"
            >
              <span :class="ui.rejectLabel()">{{ option.name }}</span>
            </AppButton>
          </Tip>
          <div v-if="mainOption" :class="ui.split()">
            <Tip truncated :label="mainOption.name">
              <AppButton
                v-test-id="acpPermissionOptionTestId(mainOption.kind)"
                color="primary"
                variant="solid"
                :data-split="otherAllowOptions.length > 0 ? '' : undefined"
                :class="ui.main()"
                @click="emit('answer', mainOption.optionId)"
              >
                <span :class="ui.mainLabel()">{{ mainOption.name }}</span>
              </AppButton>
            </Tip>
            <AppDropdownMenuRoot v-if="otherAllowOptions.length > 0">
              <DropdownMenuTrigger as-child>
                <AppButton
                  color="primary"
                  variant="solid"
                  :aria-label="t.moreAnswers"
                  :class="ui.more()"
                >
                  <icon-lucide-chevron-down class="size-3.5" aria-hidden="true" />
                </AppButton>
              </DropdownMenuTrigger>
              <DropdownMenuPortal>
                <DropdownMenuContent
                  :class="[menu.content, ui.menu()]"
                  align="end"
                  side="top"
                  :side-offset="4"
                  :collision-padding="8"
                >
                  <MenuScrollArea>
                    <DropdownMenuItem
                      v-for="option in otherAllowOptions"
                      :key="option.optionId"
                      v-test-id="acpPermissionOptionTestId(option.kind)"
                      :class="[menu.item, ui.menuItem()]"
                      @select="emit('answer', option.optionId)"
                    >
                      {{ option.name }}
                    </DropdownMenuItem>
                  </MenuScrollArea>
                </DropdownMenuContent>
              </DropdownMenuPortal>
            </AppDropdownMenuRoot>
          </div>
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
