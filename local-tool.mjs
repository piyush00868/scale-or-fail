// Keep framework caches, temporary profiles and browser binaries in this checkout.
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const commands = {
  next: 'next/dist/bin/next',
  playwright: '@playwright/test/cli.js',
  vitest: 'vitest/vitest.mjs',
  tsc: 'typescript/bin/tsc',
}
const [tool, ...args] = process.argv.slice(2)
if (!Object.hasOwn(commands, tool)) throw new Error('Unknown project tool')
const root = resolve('.local')
const tmp = resolve(root, 'tmp')
mkdirSync(tmp, { recursive: true })
const child = spawn(process.execPath, [resolve('node_modules', commands[tool]), ...args], {
  stdio: 'inherit',
  env: {
    ...process.env, HOME: root, USERPROFILE: root, TMP: tmp, TEMP: tmp, TMPDIR: tmp,
    APPDATA: root, LOCALAPPDATA: root, XDG_CACHE_HOME: root, XDG_CONFIG_HOME: root,
    NEXT_TELEMETRY_DISABLED: '1', PLAYWRIGHT_BROWSERS_PATH: resolve(root, 'browsers'),
    npm_config_cache: resolve('.npm-cache'), npm_config_update_notifier: 'false',
  },
})
child.on('exit', code => { process.exitCode = code ?? 1 })
