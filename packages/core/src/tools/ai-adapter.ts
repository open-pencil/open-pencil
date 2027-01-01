import type { JSONValue, ToolResultPart, ToolSet, tool as createTool } from 'ai'
/**
 * Adapter: tool definitions → Vercel AI SDK `tool()` objects.
 *
 * Consumes native tool input schemas and wraps execution with FigmaAPI instantiation.
 */
import { isEmptyObject } from 'es-toolkit'

import { appendAll } from '@open-pencil/std/arrays'
import { errorMessage } from '@open-pencil/std/errors'
import { isRecord } from '@open-pencil/std/records'

import type { FigmaAPI } from '#core/figma-api'

import { isToolExposed, toolInputFor, toolStandardJSONSchema, type ToolDef } from './schema'

export interface ToolLogEntry {
  tool: string
  args: Record<string, unknown>
  result: unknown
  error?: string
  /** What the tool threw, kept for diagnostics; the model gets only `error`. */
  cause?: unknown
  timestamp: number
  durationMs: number
  mutates: boolean
}

export interface StepBudget {
  current: number
  max: number
}

export interface AIAdapterOptions {
  /**
   * The API a call runs on. `signal` aborts when the model's turn is stopped, so waits the call
   * makes through it, such as a page import, stop with it.
   */
  getFigma: (signal?: AbortSignal) => FigmaAPI
  onBeforeExecute?: (def: ToolDef) => void
  executeTool?: (
    def: ToolDef,
    figma: FigmaAPI,
    args: Record<string, unknown>,
    call: { toolCallId: string }
  ) => Promise<unknown>
  onAfterExecute?: (def: ToolDef) => Promise<void> | void
  onFlashNodes?: (nodeIds: string[]) => void
  onToolLog?: (entry: ToolLogEntry) => void
  getStepBudget?: () => StepBudget
  /**
   * Encodes a tool's image again for the model, such as a PNG as WebP for a provider that takes
   * it. The result keeps the tool's own image, so another connection can still be sent that one.
   */
  encodeModelImage?: (image: ModelImage) => Promise<ModelImage>
}

export interface ModelImage {
  /** Base64. */
  data: string
  mediaType: string
}

const STEP_WARNING_THRESHOLD = 5

function appendStepWarning(result: unknown, budget: StepBudget): unknown {
  const remaining = budget.max - budget.current
  if (remaining > STEP_WARNING_THRESHOLD) return result
  const warning = `⚠ ${remaining} steps remaining out of ${budget.max}. Wrap up: finish critical fixes, skip polish. User can send "continue" for more steps.`
  if (isRecord(result)) {
    return { ...result, _warning: warning }
  }
  return { result, _warning: warning }
}

function extractIdsFromArray(arr: unknown[]): string[] {
  const ids: string[] = []
  for (const item of arr) {
    if (item && typeof item === 'object' && 'id' in item && typeof item.id === 'string') {
      ids.push(item.id)
    }
  }
  return ids
}

function extractNodeIds(result: unknown): string[] {
  if (!result || typeof result !== 'object') return []
  if ('deleted' in result && typeof result.deleted === 'string') return []
  const ids: string[] = []
  if ('id' in result && typeof result.id === 'string') ids.push(result.id)
  if ('selection' in result && Array.isArray(result.selection))
    appendAll(ids, extractIdsFromArray(result.selection))
  if ('results' in result && Array.isArray(result.results))
    appendAll(ids, extractIdsFromArray(result.results))
  return ids
}

function emitToolLog(
  options: AIAdapterOptions,
  def: ToolDef,
  args: Record<string, unknown>,
  startTime: number,
  execResult: unknown,
  failure?: { error: string; cause: unknown }
): void {
  options.onToolLog?.({
    tool: def.name,
    args,
    result: execResult,
    error: failure?.error,
    cause: failure?.cause,
    timestamp: startTime,
    durationMs: Date.now() - startTime,
    mutates: !!def.mutates
  })
}

/** Most tools report a failure by returning `{ error }` rather than throwing. */
function returnedError(result: unknown): string | undefined {
  if (typeof result !== 'object' || result === null || !('error' in result)) return undefined
  return typeof result.error === 'string' ? result.error : undefined
}

function isImageOutput(
  output: unknown
): output is { base64: string; mimeType: string; [key: string]: unknown } {
  return (
    typeof output === 'object' &&
    output !== null &&
    'base64' in output &&
    typeof output.base64 === 'string' &&
    'mimeType' in output &&
    typeof output.mimeType === 'string' &&
    output.mimeType.startsWith('image/')
  )
}

export function toolsToAI(
  tools: ToolDef[],
  options: AIAdapterOptions,
  deps: {
    tool: typeof createTool
  }
): ToolSet {
  const { tool } = deps
  const result: ToolSet = {}
  // Every request sends the whole conversation, so each image is encoded once, not per request.
  const encodedImages = new Map<string, Promise<ModelImage>>()
  const modelImage = (toolCallId: string, image: ModelImage): Promise<ModelImage> => {
    const { encodeModelImage } = options
    if (!encodeModelImage) return Promise.resolve(image)
    let encoded = encodedImages.get(toolCallId)
    if (!encoded) {
      encoded = encodeModelImage(image).catch((error: unknown) => {
        console.warn('[AI] Sending a tool image as the tool returned it:', error)
        return image
      })
      encodedImages.set(toolCallId, encoded)
    }
    return encoded
  }

  for (const def of tools) {
    if (!isToolExposed(def, 'ai')) continue
    const toolOpts: Record<string, unknown> = {
      description: def.description,
      inputSchema: toolStandardJSONSchema(toolInputFor(def, 'ai')),
      execute: async (
        args: Record<string, unknown>,
        { toolCallId, abortSignal }: { toolCallId: string; abortSignal?: AbortSignal }
      ) => {
        const startTime = Date.now()
        const figma = options.getFigma(abortSignal)

        options.onBeforeExecute?.(def)
        try {
          let execResult = options.executeTool
            ? await options.executeTool(def, figma, args, { toolCallId })
            : await def.loadFonts(figma, args).then(() => def.execute(figma, args))
          if (def.mutates && options.onFlashNodes) {
            const ids = extractNodeIds(execResult)
            if (ids.length > 0) options.onFlashNodes(ids)
          }
          const error = returnedError(execResult)
          emitToolLog(
            options,
            def,
            args,
            startTime,
            execResult,
            error === undefined ? undefined : { error, cause: undefined }
          )
          if (options.getStepBudget) {
            execResult = appendStepWarning(execResult, options.getStepBudget())
          }
          return execResult
        } catch (err) {
          const errorMsg = errorMessage(err)
          emitToolLog(options, def, args, startTime, null, {
            error: errorMsg,
            cause: err
          })
          return { error: errorMsg }
        } finally {
          await options.onAfterExecute?.(def)
        }
      }
    }

    // Image results reach the model as files, with their metadata as text. Typed against the
    // SDK, because a shape it does not know fails the next step's prompt validation.
    toolOpts.toModelOutput = async ({
      toolCallId,
      output
    }: {
      toolCallId: string
      output: unknown
    }): Promise<ToolResultPart['output']> => {
      if (isImageOutput(output)) {
        const { base64, mimeType, ...metadata } = output
        const { data, mediaType } = await modelImage(toolCallId, {
          data: base64,
          mediaType: mimeType
        })
        const image = {
          type: 'file' as const,
          mediaType,
          data: { type: 'data' as const, data }
        }
        return !isEmptyObject(metadata)
          ? {
              type: 'content',
              value: [{ type: 'text', text: JSON.stringify(metadata) }, image]
            }
          : { type: 'content', value: [image] }
      }
      return { type: 'json', value: output as JSONValue }
    }

    result[def.name] = tool(toolOpts as never)
  }

  return result
}
