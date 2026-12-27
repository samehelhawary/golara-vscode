// Runs test/e2e/suite-fresh.cjs in the portable VS Code in .dev/vscode,
// with the extension as installed there from the .vsix, on the app made
// by "golara new" in .dev/apps/blog. Serve uses port 18123.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const code = path.join(root, '.dev', 'vscode', 'Code.exe')
const app = process.env.GOLARA_FRESH_APP || path.join(root, '.dev', 'apps', 'blog')
const extensions = path.join(root, '.dev', 'vscode', 'data', 'extensions')
const installed = readdirSync(extensions).find((d) => d.startsWith('samehelhawary.golara-'))
if (!existsSync(code) || !installed) throw new Error('install the .vsix in .dev/vscode first')

mkdirSync(path.join(app, '.vscode'), { recursive: true })
const settings = path.join(app, '.vscode', 'settings.json')
writeFileSync(settings, JSON.stringify({ 'golara.serve.port': 18123 }))

const args = [
  app,
  '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-updates', '--new-window',
  `--extensionDevelopmentPath=${path.join(extensions, installed)}`,
  `--extensionTestsPath=${path.join(root, 'test', 'e2e', 'suite-fresh.cjs')}`,
]
const env = { ...process.env, GOLARA_FRESH_APP: app, GOWORK: 'off' }
delete env.ELECTRON_RUN_AS_NODE
const child = spawn(code, args, { stdio: 'inherit', env })
child.on('exit', (status) => {
  rmSync(path.join(app, '.vscode'), { recursive: true, force: true })
  process.exit(status ?? 1)
})
