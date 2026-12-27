import { describe, expect, it, jest } from 'bun:test'

import { noop } from '@vueuse/core'

import type { TreeNode } from '@open-pencil/design-jsx'

import { createPreviewController, type PreviewArtifact } from '@/app/ai/preview/controller'
import {
  createPreviewReader,
  readPreviewInput,
  type PreviewRequest,
  type PreviewTool
} from '@/app/ai/preview/input'

function artifact() {
  return {
    shown: 0,
    disposed: 0,
    show() {
      this.shown++
    },
    dispose() {
      this.disposed++
    }
  }
}

function fixture(build?: (signal: AbortSignal) => Promise<PreviewArtifact | null>) {
  let current = 1
  const artifacts: ReturnType<typeof artifact>[] = []
  const trees: TreeNode[] = []
  const requests: PreviewRequest[] = []
  const controller = createPreviewController({
    capture: () => current,
    isCurrent: (target) => target === current,
    async build(_target, request, signal) {
      requests.push(request)
      if (request.kind === 'jsx') trees.push(request.tree)
      if (build) return build(signal)
      const resource = artifact()
      artifacts.push(resource)
      return resource
    }
  })
  return {
    controller,
    artifacts,
    trees,
    requests,
    changeTarget: () => {
      current++
    }
  }
}

const opening = '{"x":100,"y":80,"jsx":"<Frame w={400} h={200}>'

describe('JSX tool preview controller', () => {
  it('decodes incomplete JSON without inventing a partial number', () => {
    expect(readPreviewInput(opening)?.jsx).toBe('<Frame w={400} h={200}>')
    expect(readPreviewInput('{"jsx":"<Frame/>","x":1e')).toEqual({ jsx: '<Frame/>' })
    expect(readPreviewInput('{"jsx":12}')).toBeNull()
  })

  it('coalesces deltas and publishes immutable progressive snapshots', async () => {
    const { controller, artifacts, trees } = fixture()
    try {
      controller.start('call', 'render')
      controller.delta('call', opening)
      controller.delta('call', '<Text>Hello')
      await controller.flush('call')
      expect(artifacts).toHaveLength(1)
      expect(artifacts[0]?.shown).toBe(1)
      expect(trees[0]?.children).toMatchObject([{ type: 'text', children: ['Hello'] }])
      controller.delta('call', ' world</Text>')
      await controller.flush('call')
      expect(artifacts[0]?.disposed).toBe(1)
      expect(artifacts[1]?.shown).toBe(1)
      expect(trees[0]?.children).toMatchObject([{ type: 'text', children: ['Hello'] }])
      controller.finish('call')
      expect(artifacts[1]?.disposed).toBe(1)
    } finally {
      controller.clear()
    }
  })

  it('previews a lone delta once the interval passes, without an explicit flush', async () => {
    jest.useFakeTimers()
    try {
      const shown = Promise.withResolvers<boolean>()
      const { controller, trees } = fixture(async () => ({
        show: () => shown.resolve(true),
        dispose: noop
      }))
      controller.start('call', 'render')
      controller.delta('call', opening)
      jest.advanceTimersByTime(119)
      expect(trees).toHaveLength(0)
      jest.advanceTimersByTime(1)
      expect(trees).toHaveLength(1)
      await shown.promise
    } finally {
      jest.useRealTimers()
    }
  })

  it('holds the last valid picture while an attribute is incomplete', async () => {
    const { controller, artifacts } = fixture()
    try {
      controller.start('call', 'render')
      controller.delta('call', opening)
      await controller.flush('call')
      controller.delta('call', '<Rect w={')
      await controller.flush('call')
      expect(artifacts.at(-1)?.shown).toBe(1)
    } finally {
      controller.clear()
    }
  })

  it('cleans up on abort and ignores further deltas', async () => {
    const { controller, artifacts } = fixture()
    const abort = new AbortController()
    try {
      controller.start('call', 'render', abort.signal)
      controller.delta('call', opening)
      await controller.flush('call')
      abort.abort()
      expect(artifacts[0]?.disposed).toBe(1)
      controller.delta('call', '<Rect/>')
      await controller.flush('call')
      expect(artifacts).toHaveLength(1)
    } finally {
      controller.clear()
    }
  })

  it('disposes a late async result after final execution starts', async () => {
    const pending = Promise.withResolvers<PreviewArtifact>()
    const resource = artifact()
    const { controller } = fixture(async () => pending.promise)
    try {
      controller.start('call', 'render')
      controller.delta('call', opening)
      const rendering = controller.flush('call')
      controller.finish('call')
      pending.resolve(resource)
      await rendering
      expect(resource.shown).toBe(0)
      expect(resource.disposed).toBe(1)
    } finally {
      controller.clear()
    }
  })

  it('shows a slow build, then renders the newer revision, one build at a time', async () => {
    const pending = Promise.withResolvers<PreviewArtifact>()
    const slow = artifact()
    const next = artifact()
    const results = [pending.promise, Promise.resolve(next)]
    const { controller, trees } = fixture(async () => results.shift() ?? null)
    try {
      controller.start('call', 'render')
      controller.delta('call', opening)
      const rendering = controller.flush('call')
      controller.delta('call', '<Rect/>')
      await controller.flush('call')
      expect(trees).toHaveLength(1)
      pending.resolve(slow)
      await rendering
      expect(slow.shown).toBe(1)
      await controller.flush('call')
      expect(trees).toHaveLength(2)
      expect(slow.disposed).toBe(1)
      expect(next.shown).toBe(1)
    } finally {
      controller.clear()
    }
  })

  it('rebuilds after a document edit and keeps following the call', async () => {
    const { controller, artifacts, trees } = fixture()
    try {
      controller.start('call', 'render')
      controller.delta('call', opening)
      await controller.flush('call')
      controller.invalidate()
      expect(artifacts[0]?.disposed).toBe(1)
      await controller.flush('call')
      expect(trees).toHaveLength(2)
      expect(artifacts[1]?.shown).toBe(1)
      controller.delta('call', '<Rect/>')
      await controller.flush('call')
      expect(trees).toHaveLength(3)
    } finally {
      controller.clear()
    }
  })

  it('discards async work after changing the target editor/page', async () => {
    const pending = Promise.withResolvers<PreviewArtifact>()
    const resource = artifact()
    const { controller, changeTarget } = fixture(async () => pending.promise)
    try {
      controller.start('call', 'render')
      controller.delta('call', opening)
      const rendering = controller.flush('call')
      changeTarget()
      pending.resolve(resource)
      await rendering
      expect(resource.shown).toBe(0)
      expect(resource.disposed).toBe(1)
    } finally {
      controller.clear()
    }
  })

  it('isolates concurrent calls and removes only the completed preview', async () => {
    const { controller, artifacts } = fixture()
    try {
      for (const id of ['one', 'two']) {
        controller.start(id, 'render')
        controller.delta(id, opening)
        await controller.flush(id)
      }
      controller.finish('one')
      expect(artifacts[0]?.disposed).toBe(1)
      expect(artifacts[1]?.disposed).toBe(0)
    } finally {
      controller.clear()
    }
    expect(artifacts[1]?.disposed).toBe(1)
  })

  it('bounds input and treats rendering errors as preview-only failures', async () => {
    const { controller, trees } = fixture(async () => {
      throw new Error('preview unavailable')
    })
    try {
      controller.start('oversized', 'render')
      controller.delta('oversized', 'x'.repeat(256_001))
      await controller.flush('oversized')
      expect(trees).toHaveLength(0)
      controller.start('call', 'render')
      controller.delta('call', opening)
      await expect(controller.flush('call')).resolves.toBeUndefined()
      controller.delta('call', '<Rect/>')
      await controller.flush('call')
      expect(trees).toHaveLength(1)
    } finally {
      controller.clear()
    }
  })
})

/** What a fresh reader of `tool` makes of each of `inputs`, read as one call's input growing. */
function readAll(tool: PreviewTool, inputs: string[]) {
  const read = createPreviewReader(tool)
  return inputs.map((input) => read(input))
}

describe('spec tool previews', () => {
  it('draws a new spec from its Markdown as it streams, with open syntax closed', () => {
    const [empty, title, bold] = readAll('create_spec', [
      '{"x":40,"markdown":"',
      '{"x":40,"markdown":"# Ti',
      '{"x":40,"markdown":"# Title\\n\\nSome **bold'
    ])
    expect(empty).toBeNull()
    expect(title).toEqual({ kind: 'spec', spec: { markdown: '# Ti', x: 40 } })
    expect(bold).toMatchObject({ spec: { markdown: '# Title\n\nSome **bold**' } })
  })

  it("holds a component's line until its attributes end", () => {
    const [pending, written] = readAll('create_spec', [
      '{"markdown":"# Title\\n\\n::instance{component=\\"But',
      '{"markdown":"# Title\\n\\n::instance{component=\\"Button\\"}\\n'
    ])
    expect(pending).toMatchObject({ spec: { markdown: '# Title\n\n' } })
    expect(written).toMatchObject({
      spec: { markdown: expect.stringContaining('component="Button"') }
    })
  })

  it('replaces a spec only once its ID is known', () => {
    const [unknown, known] = readAll('set_spec', [
      '{"markdown":"# New',
      '{"id":"0:5","markdown":"# New'
    ])
    expect(unknown).toBeNull()
    expect(known).toEqual({ kind: 'spec', spec: { id: '0:5', markdown: '# New' } })
  })

  it('waits for a layer ID to end, since its prefix can name another layer', () => {
    const [partial, whole] = readAll('set_spec', [
      '{"markdown":"# New","id":"0:5',
      '{"markdown":"# New","id":"0:50"'
    ])
    expect(partial).toBeNull()
    expect(whole).toEqual({ kind: 'spec', spec: { id: '0:50', markdown: '# New' } })
    // Only the unfinished ID holds these back: each already has something to draw.
    const [placing, placed] = readAll('create_spec', [
      '{"markdown":"# Ti","parent":"1:',
      '{"parent":"1:2","markdown":"# Ti'
    ])
    expect(placing).toBeNull()
    expect(placed).toEqual({ kind: 'spec', spec: { parent: '1:2', markdown: '# Ti' } })
    const [replacing, replaced] = readAll('render', [
      '{"jsx":"<Frame/>","replace_id":"2:1',
      '{"jsx":"<Frame/>","replace_id":"2:10"'
    ])
    expect(replacing).toBeNull()
    expect(replaced).toMatchObject({ kind: 'jsx', placement: { replace_id: '2:10' } })
  })

  it('streams a <Spec> rendered as JSX as it streams a spec tool', () => {
    const [empty, partial] = readAll('render', [
      '{"jsx":"<Spec x={80} markdown={\\"',
      '{"jsx":"<Spec x={80} markdown={\\"# Title\\\\n\\\\nSome **bo'
    ])
    expect(empty).toBeNull()
    expect(partial).toMatchObject({
      kind: 'jsx',
      tree: { type: 'spec', props: { x: 80, markdown: '# Title\n\nSome **bo**' } }
    })
  })

  it('builds the preview the reader of its tool reads', async () => {
    const { controller, requests } = fixture()
    try {
      controller.start('call', 'set_spec')
      controller.delta('call', '{"id":"0:5","markdown":"- one')
      await controller.flush('call')
      expect(requests).toEqual([{ kind: 'spec', spec: { id: '0:5', markdown: '- one' } }])
    } finally {
      controller.clear()
    }
  })
})
