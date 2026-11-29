import { params } from '@nanostores/i18n'

/** The permission window, which asks the person before an agent's tool, mode, or file. */
export const permissionMessageDefaults = {
  requestTitle: 'Permission request',
  runCommand: params('Let {agent} run this command?'),
  changeFile: params('Let {agent} change this file?'),
  deleteFile: params('Let {agent} delete this file?'),
  readFile: params('Let {agent} read this file?'),
  openPage: params('Let {agent} open this page?'),
  useTool: params('Let {agent} use {tool}?'),
  modeTitle: 'Run tools without asking?',
  modeRequest: params(
    '{agent} asks to switch to {mode}. In that mode it runs commands and changes files without asking you first.'
  ),
  modeAllow: 'Switch mode',
  modeKeep: 'Keep asking',
  moreWaiting: params('{count} more waiting'),
  fileTitle: 'Let an agent use a file?',
  fileRead: params('{client} asks to read {path}.'),
  fileWrite: params('{client} asks to write {path}.'),
  fileSomeAgent: 'An agent',
  fileAllow: 'Allow',
  fileRefuse: 'Don’t allow'
}
