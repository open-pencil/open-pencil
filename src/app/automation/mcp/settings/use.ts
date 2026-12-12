import { open } from '@tauri-apps/plugin-dialog'
import { onMounted } from 'vue'

import { mcpDirectories, mcpRootDirectory } from '@/app/automation/mcp/preferences'
import { refreshMCPRuntime, restartMCPRuntime } from '@/app/automation/mcp/runtime'
import { canRunHostProcesses } from '@/app/tauri/capabilities'
import { isTauri } from '@/app/tauri/env'

export function useMCPSettings() {
  onMounted(() => {
    void refreshMCPRuntime()
  })

  function restart(): void {
    void restartMCPRuntime()
  }

  async function chooseRootDirectory(): Promise<void> {
    if (!isTauri()) return

    const directory = await open({ directory: true, multiple: false })
    if (typeof directory === 'string') mcpRootDirectory.value = directory
  }

  async function addDirectory(): Promise<void> {
    if (import.meta.env.DEV || !canRunHostProcesses()) return
    const path = await open({ directory: true, multiple: false })
    const current = mcpDirectories.value ?? []
    if (typeof path === 'string' && path && !current.some((directory) => directory.path === path)) {
      mcpDirectories.value = [...current, { path, trusted: false }]
    }
  }

  function removeDirectory(path: string) {
    mcpDirectories.value = mcpDirectories.value?.filter((entry) => entry.path !== path) ?? []
  }

  function setTrusted(path: string, trusted: boolean) {
    mcpDirectories.value =
      mcpDirectories.value?.map((entry) => (entry.path === path ? { path, trusted } : entry)) ?? []
  }

  return { restart, chooseRootDirectory, addDirectory, removeDirectory, setTrusted }
}
