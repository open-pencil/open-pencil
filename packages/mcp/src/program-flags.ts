import { MCP_VERSION } from '#mcp/server'

/** Answers `--version` and `--help` for a program of this package, and exits. */
export function answerInfoFlags(help: string): void {
  const flags = process.argv
  if (flags.includes('--version')) {
    process.stdout.write(`${MCP_VERSION}\n`)
    process.exit(0)
  }
  if (flags.includes('--help') || flags.includes('-h')) {
    process.stdout.write(help)
    process.exit(0)
  }
}
