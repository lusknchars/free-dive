#!/usr/bin/env node
// Starts the MCP server. AI app settings point at this file, so it stays here.
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { run } from './mcp-server.mjs'

export * from './mcp-server.mjs'

function isMain() {
  if (!process.argv[1]) return false
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
  } catch {
    return false
  }
}

if (isMain()) run()
