import { params } from '@nanostores/i18n'

export const automationMessageDefaults = {
  aiToolAccessDescription:
    'Choose tools for direct AI model connections. ACP and Pi agents use MCP access instead.',
  mcpToolAccessDescription:
    'Choose tools advertised by the local server to connected agents and clients.',
  aiToolsNotice:
    'Changes apply to your next message. Tool switches are not a sandbox: enabled script tools can still perform other design operations.',
  mcpFailureNotInstalled: 'MCP server is not installed',
  mcpFailureNotInstalledHint:
    'To keep the OpenPencil download small, the MCP server is installed separately.',
  mcpFailureOutdated: 'MCP server does not match this version of OpenPencil',
  mcpFailureOutdatedHint: params(
    'The installed MCP server is {running}, and this version of OpenPencil needs {version}. The server is installed separately to keep the download small, so it does not update with the app.'
  ),
  mcpInstallByHand: 'Install it from a terminal, or copy a prompt that asks your agent to do it.',
  mcpCopyAgentPrompt: 'Copy prompt for your agent',
  mcpUpdating: 'Updating…',
  mcpFailurePermission: 'OpenPencil cannot start the MCP server',
  mcpFailurePermissionHint:
    'The system denied the command. Reinstall OpenPencil with its shell permissions, or start the server manually.',
  mcpFailureExited: 'MCP server stopped during startup',
  mcpFailureExitedHint: 'The process exited before it became ready.',
  mcpFailureTimeout: 'MCP server did not respond in time',
  mcpFailureTimeoutHint: 'It did not become ready within the startup timeout.',
  mcpFailureRejected: 'MCP server rejected the local connection',
  mcpFailureRejectedHint: 'Restart the MCP server to issue a new token.',
  mcpFailureMalformed: 'MCP server returned an unexpected response',
  mcpFailureMalformedHint:
    'Restart it. If this keeps happening, copy the details and report the problem.',
  mcpFailureUnreachable: 'MCP server is not reachable',
  mcpFailureUnreachableHint: params(
    'Nothing answers at {endpoint}. Restart the server; if another app uses this address, close it first.'
  ),
  mcpFailurePortInUse: params('Port {port} is in use'),
  mcpFailurePortInUseHint:
    'Another program listens on this port. Choose another port, then restart the server.',
  mcpFailureUnknown: 'MCP server could not start',
  mcpFailureUnknownHint: 'Start it again, or check the diagnostic details below.',
  mcpFailureDetails: 'Details',
  mcpFailureCopy: 'Copy details',
  localServer: 'Local server',
  localServerDesktopOnly:
    'The local MCP server runs with the OpenPencil desktop app. In the browser, use WebMCP below.',
  agentPairing: 'Agent in this browser',
  agentPairingDescription:
    'Let a coding agent such as Claude Code, Codex, or Cursor design in OpenPencil in this browser, without an account. It works on the documents you have open, and you watch it work.',
  agentPairingConnect: 'Connect an agent',
  agentPairingDisconnect: 'Disconnect',
  agentPairingConnecting: 'Connecting…',
  agentPairingWaiting: 'Waiting for your agent',
  agentPairingWorking: 'Your agent is working in this browser',
  agentPairingFailed: 'OpenPencil Cloud refused the connection. Connect again.',
  agentPairingInstructions: 'Paste into your agent',
  agentPairingClaudeCode: 'Or run in a terminal, for Claude Code',
  agentPairingConfig: 'Or add to an MCP configuration, as in Cursor',
  agentPairingNote:
    'Anyone with this connection can change the designs open in this browser. It pauses while OpenPencil is closed and ends when you disconnect. Changes to local designs stay on this device until you save them; changes to Cloud documents reach everyone in them at once.',
  agentPairingSignIn:
    'Add to your agent, for Claude Code, then sign in from it and choose Use without an account',
  webmcpDescription:
    'Let browser agents use this document directly, without a local MCP server or bearer token. Local server settings do not apply here.',
  browserAccess: 'Browser agent access',
  accessOff: 'Off',
  accessInspect: 'Inspect',
  accessEdit: 'Edit',
  accessOffDescription: 'No tools are exposed to browser agents.',
  accessInspectDescription: 'Agents can inspect the document but cannot change it.',
  accessEditDescription:
    'Agents can also edit existing properties, text, and variable values. Edits are undoable; creating or deleting content, scripts, and file access are excluded.',
  webmcpFailed: 'WebMCP could not start',
  webmcpUnsupported:
    'This browser does not expose WebMCP. Use a supported Chrome version and enable WebMCP testing, then relaunch the browser.',
  noMatchingTools: 'No tools match your search.',
  connections: 'MCP connections',
  connectionsDescription:
    'Give the AI chat and its agents access to trusted remote tools and services.',
  addConnection: 'Add connection',
  addServerConnection: 'Add MCP connection',
  editConnection: 'Edit MCP connection',
  connectionName: 'Connection name',
  connectionNameHint: 'Use a unique name, up to 80 characters. The name open-pencil is reserved.',
  connectionNameInvalid: 'Choose a unique name of at most 80 characters, other than open-pencil.',
  serverURLHint:
    'The server must support Streamable HTTP. Use HTTPS. HTTP is allowed only for localhost or a loopback address. Do not include credentials in the URL.',
  serverURL: 'MCP server URL',
  enableConnection: 'Enable in the AI chat',
  connectionAuthentication: 'Authentication',
  authenticationNone: 'None',
  authenticationOAuth: 'Sign in with OAuth',
  bearerToken: 'Bearer token',
  bearerTokenPlaceholder: 'Enter bearer token',
  bearerTokenRequired: 'Enter a bearer token before enabling this connection.',
  signInAccount: 'Account',
  signInHint:
    'Sign in on the server’s own page. OpenPencil registers itself there and keeps the sign-in on this device.',
  signInDone: 'Signed in. The sign-in is saved with the connection.',
  signInWaiting: 'Finish signing in on the page that opened.',
  signIn: 'Sign in',
  signInAgain: 'Sign in again',
  signInReopen: 'Open the page again',
  signInBlocked: 'The sign-in window was blocked. Allow pop-ups for this site and try again.',
  signInExpired: 'The sign-in took too long. Try again.',
  signInFailed:
    'Could not sign in. Check that the server supports OAuth sign-in for MCP, then try again.',
  signInRequired: 'Sign in before enabling this connection.',
  connectionTestSuccess: params('Connected. Tools available: {count}'),
  connectionTestMissingToken: 'Enter a bearer token to test this connection.',
  connectionTestSignIn: 'Sign in to test this connection.',
  connectionTestAuthFailed:
    'The server refused the request. Check the bearer token, or choose the authentication the server needs.',
  connectionTestNotFound: 'Nothing answers at this URL. Check its path.',
  connectionTestServerError: 'The server ran into an error. Try again later.',
  connectionTestNotMCP: 'This URL did not answer as an MCP server over Streamable HTTP.',
  connectionTestBrowserNetwork:
    'Could not reach this server from the browser. It may not allow cross-origin requests; the desktop app can connect without them.',
  connectionTestNetwork: 'Could not reach this server. Check the URL and your network connection.',
  connectionTestTimeout: 'The server did not answer in time. Try again.',
  deleteConnection: 'Delete connection',
  deleteConnectionDescription:
    'Delete this MCP connection and remove its saved bearer token or sign-in?',
  noConnections: 'No external MCP connections configured.',
  description: 'Monitor and restart the local MCP server used by agents and automation.',
  status: 'Status',
  port: 'Port',
  address: 'Address',
  version: 'Version',
  authentication: 'Require authentication',
  authenticationDescription:
    'Protect the localhost MCP endpoint with a bearer token. Disable only on a trusted machine. Restart the server to apply changes.',
  selectionScope: 'Share only the selection',
  selectionScopeDescription:
    'Let MCP clients read only the layers you select, with get_selection, get_node, get_page_tree, describe, and export_image, and no other tools. Restart the server to apply changes.',
  portDescription:
    'Where MCP clients connect, from 1024 to 65535. Restart the MCP server to apply changes.',
  fileFolders: 'MCP folders',
  fileFoldersHint:
    "Where MCP clients may open, save, and export files. Turn on a folder's switch to let them use its files without asking. Restart the MCP server to apply changes.",
  addFolder: 'Add folder',
  allowUnattended:
    'Open, create and save documents, use images, and export images, SVG and PDF in this folder without asking',
  dontAskIn: params("Don't ask in {folder}"),
  removeFolder: params('Remove {folder}'),
  homeFolderDefault: 'No folders: clients may use your home folder and ask before each file.',
  noFileFolders: 'No folders selected. Add a folder before restarting the server.',
  rootDirectory: 'MCP root directory',
  rootDirectoryDefault: 'Server default directory',
  chooseRootDirectory: 'Choose folder',
  useDefaultRoot: 'Use default',
  rootDirectoryDescription:
    'File tools are limited to this folder. Restart the MCP server to apply changes.',
  tools: 'Available tools',
  toolsEnabled: params('{enabled} of {total} enabled'),
  enableAllTools: 'Enable all',
  searchTools: 'Search tools',
  readOnlyTools: 'Read-only tools',
  sideEffectTools: 'Tools with side effects',
  toolsRestartNotice:
    'Restart the MCP server, then reconnect stdio clients, to apply tool availability changes.',
  externalRestartNotice:
    'This server is managed by another process. Restart that process to apply changes.',
  restart: 'Restart MCP server',
  externallyManaged: 'Managed externally',
  starting: 'Starting…',
  statusIdle: 'Not initialized',
  statusStarting: 'Starting',
  statusRunning: 'Running',
  statusStopped: 'Stopped',
  statusError: 'Error'
} as const
