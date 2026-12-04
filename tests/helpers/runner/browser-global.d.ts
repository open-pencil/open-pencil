declare global {
  interface Window {
    /**
     * Loads a module the browser tests' build bundles with the editor
     * (`tests/helpers/runner/browser-modules.ts`): a path from the repository root, such as
     * `/src/app/shell/theme.ts`, or a package name. Present only in that build.
     */
    __openPencilTestImport: <T = unknown>(specifier: string) => Promise<T>
  }
}

export {}
