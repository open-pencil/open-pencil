import { aiToolOverrides } from '@/app/ai/tools/preferences'
import { createToolLoopTransport } from '@/app/ai/transports/tool-loop'

import { createRenderStreamModel, type RenderStreamScenario } from './model'

/** Test-only browser entrypoint. Uses the existing transport override, not production test hooks. */
export function installBrowserRenderStream(scenario: RenderStreamScenario) {
  const store = window.openPencil?.getStore?.()
  const setTransport = window.openPencil?.setChatTransport
  if (!store || !setTransport) throw new Error('Editor/chat bridge unavailable')
  const { model, ...controls } = createRenderStreamModel(scenario)
  // Spec tools are off in the chat by default; turn the scenario's on, as Settings does.
  if (scenario.tool && scenario.tool !== 'render')
    aiToolOverrides.value = { ...aiToolOverrides.value, [scenario.tool]: true }
  setTransport(() =>
    createToolLoopTransport({
      store,
      model,
      providerID: 'openrouter',
      effectiveModelID: 'streaming-jsx',
      maxOutputTokens: 4096,
      thinkingLevel: () => 'default'
    })
  )
  return controls
}
