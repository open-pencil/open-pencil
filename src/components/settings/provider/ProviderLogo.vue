<script setup lang="ts">
import { computed } from 'vue'
import type { Component } from 'vue'
import IconAnthropic from '~icons/ai/anthropic'
import IconAntigravity from '~icons/ai/antigravity'
import IconClaudeCode from '~icons/ai/claudecode'
import IconCodex from '~icons/ai/codex'
import IconCursor from '~icons/ai/cursor'
import IconDeepSeek from '~icons/ai/deepseek'
import IconGemini from '~icons/ai/gemini'
import IconGeminiCLI from '~icons/ai/geminicli'
import IconGrok from '~icons/ai/grok'
import IconLMStudio from '~icons/ai/lmstudio'
import IconMiniMax from '~icons/ai/minimax'
import IconOllama from '~icons/ai/ollama'
import IconOpenAI from '~icons/ai/openai'
import IconOpenCode from '~icons/ai/opencode'
import IconOpenRouter from '~icons/ai/openrouter'
import IconZai from '~icons/ai/zai'
import IconBot from '~icons/lucide/bot'
import IconServer from '~icons/lucide/server'

/** A provider, agent, or server preset such as `ollama`. */
const { provider } = defineProps<{ provider: string }>()

const LOGOS: Record<string, Component> = {
  anthropic: IconAnthropic,
  openai: IconOpenAI,
  chatgpt: IconOpenAI,
  google: IconGemini,
  openrouter: IconOpenRouter,
  deepseek: IconDeepSeek,
  zai: IconZai,
  minimax: IconMiniMax,
  'opencode-go': IconOpenCode,
  ollama: IconOllama,
  lmstudio: IconLMStudio,
  'acp:claude-code': IconClaudeCode,
  'acp:codex': IconCodex,
  'acp:cursor': IconCursor,
  'acp:antigravity': IconAntigravity,
  'acp:gemini-cli': IconGeminiCLI,
  'acp:grok-build': IconGrok,
  'acp:opencode': IconOpenCode,
  'acp:atomcode': IconBot,
  'harness:pi': IconBot
}

const logo = computed(() => LOGOS[provider] ?? IconServer)
</script>

<template>
  <component :is="logo" class="size-4 shrink-0" aria-hidden="true" data-slot="provider-logo" />
</template>
