import type { AgentPlan } from '@/app/ai/agents/acp/plan'
import { currentRun, runPageId } from '@/app/ai/reply/run'
import { aiToolDefinitions } from '@/app/ai/tools/catalog'
import { isToolError, runEditorTool } from '@/app/ai/tools/runner'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import type { EditorStore } from '@/app/editor/active-store'

const createSpecTool = aiToolDefinitions.find((tool) => tool.name === 'create_spec')

/**
 * Keeps a plan the person approved for a coding agent as a spec beside the page's content, as the
 * built-in chat's Plan mode writes its plans. It is an edit of the agent's reply, tied to the call
 * that put the plan to the person, so Revert takes it back with the reply's other edits.
 */
export async function writeApprovedPlan(store: EditorStore, plan: AgentPlan): Promise<void> {
  if (!createSpecTool) return
  const run = currentRun(store)
  const result = await runEditorTool({
    store,
    figma: makeFigmaFromStore(store, runPageId(store)),
    def: createSpecTool,
    args: { markdown: plan.markdown },
    reply: run.active ? { run, toolCallId: plan.toolCallId } : null,
    source: 'Agent'
  })
  // The plan still went to the agent; only its copy on the canvas is missing.
  if (isToolError(result)) console.warn('Could not keep the approved plan as a spec', result.error)
}
