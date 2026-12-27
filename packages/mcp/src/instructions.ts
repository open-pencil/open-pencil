/**
 * Which design tools read a design, build one, and change it. A Cloud server that pairs an agent
 * with an editor says the same, from the tool list its build generates.
 */
export const DESIGN_TOOLS_INSTRUCTIONS =
  'Read with get_page_tree, get_node, and describe; build layers from JSX with render, and change them with update_node and the set_* tools. Call get_authoring_reference before writing JSX for render.'

/**
 * What an MCP client tells its model about OpenPencil's tools before the first call. The tools that
 * work on a document take `document_id` and `page_id`, and every tool takes `agent_name`, described
 * here once instead of in each schema.
 */
export const MCP_SERVER_INSTRUCTIONS = [
  'OpenPencil is a design editor; these tools read and edit the documents open in it.',
  DESIGN_TOOLS_INSTRUCTIONS,
  "A call that names no document works on the one this session last worked on (at first, the active one), or an app chat's own document.",
  'Tools that work on a document take document_id and page_id from list_documents: page_id alone picks a page of that document, and a page in another document needs both.',
  'Every tool also takes agent_name: when you were given a name to work under, pass it with every call, so your work shows under that name in the editor. Through call_mcp_tool, put it inside arguments.'
].join(' ')
