import 'fake-indexeddb/auto'
import { afterEach, expect, spyOn, test } from 'bun:test'

import { ref } from 'vue'

import { SceneGraph } from '@open-pencil/scene-graph'

import { focusNodesByName } from '@/app/editor/selection/focus'
import { createEditorStore } from '@/app/editor/session/create'
import { createAppPageSwitching } from '@/app/editor/session/page-switch'
import { toast } from '@/app/shell/ui'
import { onTabDocumentShown, showImportedGraph } from '@/app/tabs/open/show'

afterEach(() => {
  toast.toasts.value = []
})

test('a linked page waits for its code components before presentation', async () => {
  const store = createEditorStore()
  const page = store.graph.addPage('Linked')
  const started = Promise.withResolvers<undefined>()
  const drawn = Promise.withResolvers<undefined>()
  const order: string[] = []
  const switching = createAppPageSwitching(
    store,
    store.state,
    store.preparationController,
    async (preparation, current, pageId) => {
      expect(pageId).toBe(page.id)
      expect(store.state.currentPageId).toBe(page.id)
      expect(current?.kind).toBe('page-switch')
      preparation.update({ phase: 'drawing-components' })
      order.push('drawing')
      started.resolve(undefined)
      await drawn.promise
      order.push('drawn')
    }
  )
  store.onPreparationEvent('preparation:updated', (preparation) => {
    if (preparation.phase === 'preparing-render') {
      order.push('presenting')
      store.preparationController.acknowledgePresentation(store.state)
    }
  })

  try {
    const switched = switching.switchPage(page.id, {
      beforePresentation: () => {
        order.push('focused')
      }
    })
    expect(
      await Promise.race([started.promise.then(() => 'drawing'), switched.then(() => 'finished')])
    ).toBe('drawing')
    expect(store.state.preparation?.phase).toBe('drawing-components')
    expect(order).toEqual(['drawing'])
    drawn.resolve(undefined)
    await switched
    expect(order).toEqual(['drawing', 'drawn', 'presenting', 'focused'])
    expect(store.state.preparation).toBeNull()
  } finally {
    drawn.resolve(undefined)
    switching.clearDeferredPage()
    store.dispose()
  }
})

test('a page switch overtaken by another resolves instead of rejecting', async () => {
  const store = createEditorStore()
  // Stand in for the canvas, which acknowledges each scene it presents.
  store.onPreparationEvent('preparation:updated', (preparation) => {
    if (preparation.phase === 'preparing-render')
      store.preparationController.acknowledgePresentation(store.state)
  })
  const b = store.graph.addPage('B').id
  const c = store.graph.addPage('C').id

  const first = store.switchPage(b)
  const second = store.switchPage(c)

  await expect(first).resolves.toBeUndefined()
  await second
  expect(store.state.currentPageId).toBe(c)
})

test('a page that cannot be shown stays in and fails its preparation as a render', async () => {
  const store = createEditorStore()
  const failures: string[] = []
  store.onPreparationEvent('preparation:failed', (failure) => failures.push(failure.code))
  // No canvas can present the scene, as when the only one stopped drawing it.
  store.preparationController.failCanvas(new Error('canvas stalled'))
  const b = store.graph.addPage('B').id
  const load = store.preparationController.begin({ kind: 'document-open', subject: 'b.fig' })

  await expect(store.switchPage(b, { preparation: load })).resolves.toBeUndefined()

  expect(store.state.currentPageId).toBe(b)
  expect(failures).toEqual(['render-failed'])
  expect(store.state.preparation).toBeNull()
  expect(toast.toasts.value.map((entry) => entry.variant)).toEqual(['error'])
})

test('a background link selects a layer on another page without waiting for a canvas', async () => {
  const store = createEditorStore()
  const page = store.graph.addPage('Linked')
  const layer = store.graph.createNode('RECTANGLE', page.id, { name: 'Target' })
  try {
    expect(await focusNodesByName(store, layer.name, () => false)).toBe('found')
    expect(store.state.currentPageId).toBe(page.id)
    expect([...store.state.selectedIds]).toEqual([layer.id])
    expect(store.state.preparation).toBeNull()
  } finally {
    store.dispose()
  }
})

test('a background link covers the page when its editor becomes visible', async () => {
  const store = createEditorStore()
  const page = store.graph.addPage('Linked')
  const layer = store.graph.createNode('RECTANGLE', page.id, { name: 'Target' })
  const shown = ref(false)
  // The prior surface presented this page just before its tab gave up the renderer.
  store.onPreparationEvent('preparation:updated', (preparation) => {
    if (!shown.value && preparation.phase === 'preparing-render') {
      store.preparationController.acknowledgePresentation(store.state)
    }
  })

  try {
    expect(await focusNodesByName(store, layer.name, () => shown.value)).toBe('found')
    expect(store.state.preparation).toBeNull()
    shown.value = true
    const first = store.resumeDeferredPagePresentation()
    await Promise.resolve()
    await Promise.resolve()
    expect(store.state.preparation?.phase).toBe('preparing-render')

    shown.value = false
    await first
    expect(store.state.preparation).toBeNull()

    shown.value = true
    const next = store.resumeDeferredPagePresentation()
    expect(store.state.preparation?.phase).toBe('preparing-render')
    store.preparationController.acknowledgePresentation(store.state)
    await next
    expect(store.state.preparation).toBeNull()
    expect([...store.state.selectedIds]).toEqual([layer.id])
  } finally {
    store.dispose()
  }
})

test.each(['a busy reveal', 'a cancelled replacement'] as const)(
  'a background link still presents after %s',
  async (event) => {
    const store = createEditorStore()
    const linked = store.graph.addPage('Linked')
    const replacement = store.graph.addPage('Replacement')
    const layer = store.graph.createNode('RECTANGLE', linked.id, { name: 'Target' })
    const shown = ref(false)
    try {
      expect(await focusNodesByName(store, layer.name, () => shown.value)).toBe('found')
      if (event === 'a busy reveal') {
        const retry = store.preparationController.begin({ kind: 'font-retry' })
        shown.value = true
        await store.resumeDeferredPagePresentation()
        expect(store.state.preparation?.kind).toBe('font-retry')
        retry.complete()
      } else {
        const preparation = store.preparationController.begin({ kind: 'page-switch' })
        const switching = store.switchPage(replacement.id, { preparation })
        preparation.cancel()
        await expect(switching).rejects.toMatchObject({ name: 'AbortError' })
        shown.value = true
      }

      expect(store.state.currentPageId).toBe(linked.id)
      const presenting = store.resumeDeferredPagePresentation()
      expect(store.state.preparation?.phase).toBe('preparing-render')
      store.preparationController.acknowledgePresentation(store.state)
      await presenting
      expect(store.state.preparation).toBeNull()
    } finally {
      store.dispose()
    }
  }
)

test.each(['the canvas presents', 'the tab moves to the background'])(
  'a foreground link waits until %s',
  async (step) => {
    const store = createEditorStore()
    const page = store.graph.addPage('Linked')
    const layer = store.graph.createNode('RECTANGLE', page.id, { name: 'Target' })
    const shown = ref(true)
    const registered = Promise.withResolvers<undefined>()
    const wait = store.preparationController.waitForPresentation
    const presentation = spyOn(
      store.preparationController,
      'waitForPresentation'
    ).mockImplementation((...args) => {
      const waiting = wait(...args)
      registered.resolve(undefined)
      return waiting
    })
    let finished = false

    try {
      const focusing = focusNodesByName(store, layer.name, () => shown.value).then((result) => {
        finished = true
        return result
      })
      expect(
        await Promise.race([
          registered.promise.then(() => 'registered'),
          focusing.then(() => 'finished')
        ])
      ).toBe('registered')
      // Drain the focus promise's continuations if the waiter returned without a frame.
      await new Promise((resolve) => {
        setImmediate(resolve)
      })
      expect(finished).toBe(false)
      expect(store.state.selectedIds.size).toBe(0)
      if (step === 'the canvas presents') {
        store.preparationController.acknowledgePresentation(store.state)
      } else {
        shown.value = false
      }
      expect(await focusing).toBe('found')
      expect([...store.state.selectedIds]).toEqual([layer.id])
    } finally {
      presentation.mockRestore()
      store.dispose()
    }
  }
)

test.each([
  ['keeps a display failure', false],
  ['accepts an AbortError reported by the interrupted work', true]
] as const)('a page switch taking over an open %s', async (_label, aborted) => {
  const store = createEditorStore()
  const graph = new SceneGraph()
  const page = graph.addPage('Next')
  const fitting = Promise.withResolvers<undefined>()
  const started = Promise.withResolvers<undefined>()
  const fit = spyOn(store, 'fitCurrentPageToViewport').mockImplementationOnce(() => {
    started.resolve(undefined)
    return fitting.promise
  })
  const load = store.preparationController.begin({ kind: 'document-open' })
  const shown: boolean[] = []
  const { off } = onTabDocumentShown((editor) => {
    shown.push(editor === store)
  })
  store.onPreparationEvent('preparation:updated', (preparation) => {
    if (preparation.kind === 'page-switch' && preparation.phase === 'preparing-render') {
      store.preparationController.acknowledgePresentation(store.state)
    }
  })
  const showing = showImportedGraph(store, graph, undefined, load).catch((error: unknown) => error)

  try {
    await started.promise
    const failure = aborted
      ? new DOMException('Aborted', 'AbortError')
      : new Error('Could not fit the viewport')
    fitting.reject(failure)
    const next = store.switchPage(page.id)
    expect(await showing).toBe(aborted ? undefined : failure)
    await next
    // Checks made when a document opens still run once its page is handed over.
    expect(shown).toEqual(aborted ? [true] : [])
  } finally {
    off()
    fit.mockRestore()
    store.dispose()
  }
})
