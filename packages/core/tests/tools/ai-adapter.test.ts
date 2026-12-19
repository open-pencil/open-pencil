import { describe, expect, test } from 'bun:test'

import { tool } from 'ai'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { ALL_TOOLS, buildDebugLog, isToolExposed, toolsToAI } from '@open-pencil/core/tools'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined, expectFills } from '@open-pencil/test-support/assert'
type AdapterTool = { execute(args: Record<string, unknown>): Promise<unknown>; description: string }
type SDKTool = {
  execute(
    args: Record<string, unknown>,
    call: { toolCallId: string; abortSignal?: AbortSignal }
  ): Promise<unknown>
  description: string
}

interface PageTreeToolResult {
  page: unknown
  children: unknown[]
}

/** Calls a tool as the AI SDK does, with the call's options. */
function adapterTool(tools: Record<string, unknown>, name: string): AdapterTool {
  const sdkTool = tools[name] as SDKTool
  return {
    description: sdkTool.description,
    execute: (args) => sdkTool.execute(args, { toolCallId: `${name}-call` })
  }
}

function setup() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)

  const tools = toolsToAI(
    ALL_TOOLS,
    {
      getFigma: () => figma,
      onAfterExecute: () => undefined
    },
    { tool }
  )

  return { graph, figma, tools }
}

describe('AI adapter', () => {
  test('honors AI exclusions independently of MCP and WebMCP exposure', () => {
    const base = ALL_TOOLS[0]
    if (!base) throw new Error('Missing tool fixture')
    const { figma } = setup()
    const tools = toolsToAI(
      [
        { ...base, name: 'default', exposure: {} },
        { ...base, name: 'hidden', exposure: { ai: false } },
        { ...base, name: 'other-interface', exposure: { webmcp: false, mcp: false } }
      ],
      { getFigma: () => figma },
      { tool }
    )
    expect(Object.keys(tools)).toEqual(['default', 'other-interface'])
  })

  test('generates a tool for every definition exposed to AI', () => {
    const { tools } = setup()
    const exposed = ALL_TOOLS.filter((def) => isToolExposed(def, 'ai'))
    expect(Object.keys(tools).toSorted()).toEqual(exposed.map((def) => def.name).toSorted())
    expect(tools.diff_jsx).toBeUndefined()
  })

  test('each tool has description and execute', () => {
    const { tools } = setup()
    for (const aiTool of Object.values(tools)) {
      expect(aiTool.description).toBeTruthy()
      expect(typeof aiTool.execute).toBe('function')
    }
  })

  test('create_shape tool works through adapter', async () => {
    const { tools, figma } = setup()
    const createShape = adapterTool(tools, 'create_shape')
    const result = (await createShape.execute({
      type: 'RECTANGLE',
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      name: 'Test Rect'
    })) as { id: string; type: string; name: string }

    expect(result.id).toBeTruthy()
    expect(result.type).toBe('RECTANGLE')
    expect(result.name).toBe('Test Rect')

    const node = expectDefined(figma.getNodeById(result.id), 'created node')
    expect(node.x).toBe(10)
    expect(node.y).toBe(20)
    expect(node.width).toBe(100)
  })

  test('set_fill tool works through adapter', async () => {
    const { tools, figma } = setup()
    const rect = figma.createRectangle()
    rect.resize(100, 100)

    const setFill = adapterTool(tools, 'set_fill')
    await setFill.execute({ id: rect.id, color: '#00ff00' })

    const fills = expectFills(expectDefined(figma.getNodeById(rect.id), 'filled rectangle').fills)
    expect(fills).toEqual([expect.objectContaining({ color: { r: 0, g: 1, b: 0 } })])
  })

  test('get_page_tree tool returns structure', async () => {
    const { tools, figma } = setup()
    const frame = figma.createFrame()
    frame.name = 'TestFrame'
    frame.resize(200, 200)
    const rect = figma.createRectangle()
    rect.resize(50, 50)
    frame.appendChild(rect)

    const getTree = adapterTool(tools, 'get_page_tree')
    const result = (await getTree.execute({})) as PageTreeToolResult
    expect(result.page).toBeTruthy()
    expect(result.children.length).toBeGreaterThan(0)
  })

  test('builds the API for each call with the signal that stops the turn', async () => {
    const figma = new FigmaAPI(new SceneGraph())
    const signals: (AbortSignal | undefined)[] = []
    const getPage = ALL_TOOLS.find((candidate) => candidate.name === 'get_current_page')
    if (!getPage) throw new Error('get_current_page tool missing')
    const tools = toolsToAI(
      [getPage],
      {
        getFigma: (signal) => {
          signals.push(signal)
          return figma
        }
      },
      { tool }
    )
    const stop = new AbortController()
    const sdkTool = tools.get_current_page as SDKTool

    await sdkTool.execute({}, { toolCallId: 'page-call', abortSignal: stop.signal })

    expect(signals).toEqual([stop.signal])
  })

  test('uses an execution wrapper when provided', async () => {
    const calls: string[] = []
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const createShape = ALL_TOOLS.find((candidate) => candidate.name === 'create_shape')
    if (!createShape) throw new Error('create_shape tool missing')
    const tools = toolsToAI(
      [createShape],
      {
        getFigma: () => figma,
        executeTool: async (def, target, args) => {
          calls.push(def.name)
          return def.execute(target, args)
        }
      },
      { tool }
    )

    await adapterTool(tools, 'create_shape').execute({ type: 'RECTANGLE' })

    expect(calls).toEqual(['create_shape'])
  })

  test('onBeforeExecute and onAfterExecute are called', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    const calls: string[] = []

    const tools = toolsToAI(
      ALL_TOOLS,
      {
        getFigma: () => figma,
        onBeforeExecute: () => calls.push('before'),
        onAfterExecute: () => {
          calls.push('after')
        }
      },
      { tool }
    )

    const listPages = adapterTool(tools, 'list_pages')
    await listPages.execute({})

    expect(calls).toEqual(['before', 'after'])
  })

  test('onAfterExecute called even on error', async () => {
    const graph = new SceneGraph()
    const figma = new FigmaAPI(graph)
    let afterCalled = false

    const tools = toolsToAI(
      ALL_TOOLS,
      {
        getFigma: () => figma,
        onAfterExecute: () => {
          afterCalled = true
        }
      },
      { tool }
    )

    const evalTool = adapterTool(tools, 'eval')
    try {
      await evalTool.execute({ code: 'throw new Error("test")' })
    } catch (error) {
      expect(error).toBeInstanceOf(Error)
    }

    expect(afterCalled).toBe(true)
  })

  test('find_nodes works through adapter', async () => {
    const { tools, figma } = setup()
    figma.createRectangle().name = 'Button'
    figma.createText().name = 'Label'
    figma.createRectangle().name = 'Button Secondary'

    const findNodes = adapterTool(tools, 'find_nodes')
    const result = (await findNodes.execute({ name: 'button' })) as { count: number }
    expect(result.count).toBe(2)
  })

  test('set_layout works through adapter', async () => {
    const { tools, figma } = setup()
    const frame = figma.createFrame()
    frame.resize(300, 200)

    const setLayout = adapterTool(tools, 'set_layout')
    await setLayout.execute({
      id: frame.id,
      direction: 'HORIZONTAL',
      spacing: 8,
      padding: 16
    })

    const node = expectDefined(figma.getNodeById(frame.id), 'layout frame')
    expect(node.layoutMode).toBe('HORIZONTAL')
    expect(node.itemSpacing).toBe(8)
    expect(node.paddingLeft).toBe(16)
  })

  test('render JSX works through adapter', async () => {
    const { tools } = setup()
    const render = adapterTool(tools, 'render')
    const result = (await render.execute({
      jsx: '<Frame name="Card" w={200} h={100}><Text>Hello</Text></Frame>'
    })) as { name: string; type: string }
    expect(result.name).toBe('Card')
    expect(result.type).toBe('FRAME')
  })

  test('delete + get returns error for removed node', async () => {
    const { tools, figma } = setup()
    const rect = figma.createRectangle()
    const id = rect.id

    const deleteTool = adapterTool(tools, 'delete_nodes')
    await deleteTool.execute({ ids: [id] })

    const getNode = adapterTool(tools, 'get_node')
    const result = (await getNode.execute({ id })) as { error: string }
    expect(result.error).toContain('not found')
  })
})

test('a call that failed with an empty message is not a mutation that changed nothing', () => {
  const entry = {
    tool: 'set_fill',
    args: {},
    result: { error: '' },
    error: '',
    timestamp: 0,
    durationMs: 1,
    mutates: true,
    unchangedProps: ['fills']
  }

  expect(buildDebugLog([entry]).noopMutations).toHaveLength(0)
})
