/**
 * How a chat titles the steps of a reply: a coding agent's own tool calls by what they do, the
 * calls that only looked folded into one row, and a failure the reply went on past.
 */
export const stepMessageDefaults = {
  /** A call that failed before the reply went on past it. */
  recovered: 'Failed, then the reply went on',
  /** Calls that only looked, such as inspecting layers or reading files, folded into one row. */
  checks: 'Looked things over',
  checking: 'Looking things over',
  command: 'Run a command',
  readFile: 'Read a file',
  readFiles: 'Read files',
  edit: 'Edit a file',
  delete: 'Delete a file',
  move: 'Move a file',
  search: 'Search files',
  fetch: 'Fetch a page',
  think: 'Think it over',
  mode: 'Switch mode',
  image: 'Generate an image'
}
