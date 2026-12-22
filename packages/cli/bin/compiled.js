// The entry `bun build --compile` starts from: Core's embedded files first, then the CLI.
import '@open-pencil/core/runtime-assets/embed'
import '../dist/index.mjs'
