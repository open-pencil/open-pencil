#!/usr/bin/env bun
import { writeCloudMCPCatalog } from '#mcp-catalog/catalog'
import { writeCloudMCPWidget } from '#mcp-catalog/widget'

import { resolveWorkspaceRoot } from '@open-pencil/package-artifacts-tools'

const root = await resolveWorkspaceRoot(process.cwd())
await writeCloudMCPCatalog(root)
await writeCloudMCPWidget(root)
