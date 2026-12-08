import { getTabsSnapshot, type Tab } from '@/app/tabs'

/** Stands in for each tab's canvas once its page waits to be shown. */
function presentPendingPages(present: (store: Tab['store']) => void): void {
  for (const tab of getTabsSnapshot()) {
    if (tab.store.state.preparation?.phase !== 'preparing-render') continue
    present(tab.store)
  }
}

export function acknowledgePresentation(store: Tab['store']): void {
  store.preparationController.acknowledgePresentation(store.state)
}

type FileOpenOutcome = { status: 'fulfilled' } | { status: 'rejected'; reason: unknown }

/** Waits for an open to finish, showing each tab's page as its canvas would. */
export async function settleFileOpen(
  opening: Promise<unknown>,
  present: (store: Tab['store']) => void = acknowledgePresentation
): Promise<void> {
  const outcome: Promise<FileOpenOutcome> = opening.then(
    () => ({ status: 'fulfilled' }),
    (reason: unknown) => ({ status: 'rejected', reason })
  )

  const awaitOutcome = async (): Promise<FileOpenOutcome> => {
    presentPendingPages(present)
    const result = await Promise.race([
      outcome,
      new Promise<null>((resolve) => {
        setTimeout(resolve, 0)
      })
    ])
    return result ?? awaitOutcome()
  }

  const result = await awaitOutcome()
  if (result.status === 'rejected') throw result.reason
}
