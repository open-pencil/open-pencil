import { ref } from 'vue'

import { getWebMCPTools } from '@/app/automation/webmcp/policy'
import { type WebMCPMode } from '@/app/automation/webmcp/schema'
import type { WebMCPRuntimeState } from '@/app/automation/webmcp/service'

import preview from '#storybook/preview'

import WebMCPSettingsPanel from './WebMCPSettingsPanel.vue'

type Args = { modelValue: WebMCPMode; state: WebMCPRuntimeState }
const meta = preview.type<{ args: Args }>().meta({
  title: 'App/Settings/MCP/WebMCP',
  args: { modelValue: 'off', state: { status: 'off', toolCount: 0, error: null } },
  render: (args) => ({
    components: { WebMCPSettingsPanel },
    setup: () => ({ args, mode: ref(args.modelValue) }),
    template:
      '<div class="max-w-lg bg-panel p-4"><WebMCPSettingsPanel v-model="mode" :state="args.state" /></div>'
  })
})
export const Off = meta.story()
export const Inspect = meta.story({
  args: {
    modelValue: 'inspect',
    state: { status: 'ready', toolCount: getWebMCPTools('inspect').length, error: null }
  }
})
export const Edit = meta.story({
  args: {
    modelValue: 'edit',
    state: { status: 'ready', toolCount: getWebMCPTools('edit').length, error: null }
  }
})
export const Unsupported = meta.story({
  args: { state: { status: 'unsupported', toolCount: 0, error: null } }
})
export const Starting = meta.story({
  args: { modelValue: 'inspect', state: { status: 'starting', toolCount: 0, error: null } }
})
export const Rejected = meta.story({
  args: {
    modelValue: 'inspect',
    state: { status: 'error', toolCount: 0, error: 'The browser denied tool registration.' }
  }
})
