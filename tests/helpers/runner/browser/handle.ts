import type { JSHandle, Page } from '@playwright/test'

/**
 * A handle to a module the page loaded from the browser tests' registry (`./modules.ts`): the
 * editor's own instance, by its path from the repository root, such as `/src/app/tabs/index.ts`.
 * Work on it with `handle.evaluate`, passing other handles as arguments.
 */
export function pageModule<Module>(page: Page, path: string): Promise<JSHandle<Module>> {
  return page.evaluateHandle(async (path) => {
    const load = window.openPencil?.test?.modules
    if (!load) throw new Error("The page is not the browser tests' build, which loads test modules")
    // The registry returns the module the build bundled at that path, whatever its type.
    return (await load(path)) as Module
  }, path)
}
