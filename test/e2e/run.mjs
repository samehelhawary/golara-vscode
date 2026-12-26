// Runs test/e2e/suite.cjs inside the installed VS Code (or, with
// --download, a VS Code test build), with a fresh
// profile (no user settings or extensions) and a workspace made from
// test/fixtures/idea. golara is $GOLARA, else .dev/golara(.exe).
import { runTests, downloadAndUnzipVSCode } from '@vscode/test-electron'
import { cpSync, mkdirSync, writeFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { execFileSync, spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const golara = process.env.GOLARA || path.join(root, '.dev', process.platform === 'win32' ? 'golara.exe' : 'golara')
if (!existsSync(golara)) throw new Error(`no golara at ${golara}`)

function codeExecutable() {
  if (process.env.VSCODE_EXECUTABLE) return process.env.VSCODE_EXECUTABLE
  const where = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['code'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim()
  const install = path.dirname(path.dirname(where))
  const exe = process.platform === 'win32' ? 'Code.exe' : 'code'
  if (existsSync(path.join(install, exe))) return path.join(install, exe)
  throw new Error('VS Code not found; set VSCODE_EXECUTABLE')
}

const tmp = mkdtempSync(path.join(tmpdir(), 'golara-e2e-'))
const workspace = path.join(tmp, 'app')
const views = path.join(workspace, 'resources', 'views')
mkdirSync(views, { recursive: true })
cpSync(path.join(root, 'test', 'fixtures', 'idea'), views, { recursive: true })
writeFileSync(path.join(views, 'helpers.go'), 'package views\n')
writeFileSync(path.join(views, 'zz_ideas_index.katana.go'), 'package views\n\n// generated\n')
// A stand-in application (test/fixtures/app): it answers route:list
// --json and serves, and its go.mod requires the framework, replaced by
// an empty module so nothing is downloaded.
// The docs and typed completion tests need the framework: $GOLARA_FRAMEWORK or a
// golang-framework checkout beside this repo, else they are skipped.
cpSync(path.join(root, 'test', 'fixtures', 'app'), workspace, { recursive: true })
const framework = process.env.GOLARA_FRAMEWORK || path.join(root, '..', 'golang-framework')
const hasDocs = existsSync(path.join(framework, 'site', 'content'))
let replacement = './.stub'
if (hasDocs) {
  replacement = framework.replace(/\\/g, '/')
  // Typed completion type-checks against the framework's packages.
  cpSync(path.join(framework, 'go.sum'), path.join(workspace, 'go.sum'))
}
else {
  mkdirSync(path.join(workspace, '.stub'))
  writeFileSync(path.join(workspace, '.stub', 'go.mod'), 'module github.com/samehelhawary/golara-framework\n\ngo 1.25\n')
}
writeFileSync(
  path.join(workspace, 'go.mod'),
  `module example.com/app\n\ngo 1.25\n\nrequire github.com/samehelhawary/golara-framework v1.7.31\n\nreplace github.com/samehelhawary/golara-framework => ${replacement}\n`,
)
const user = path.join(tmp, 'user', 'User')
mkdirSync(user, { recursive: true })
// --untrusted: the workspace opens in restricted mode (suite-untrusted.cjs),
// and sets a golara.path of its own that must be ignored.
const untrusted = process.argv.includes('--untrusted')
const settings = { 'golara.path': golara, 'golara.serve.port': 18123, 'workbench.startupEditor': 'none', 'extensions.autoUpdate': false }
if (untrusted) {
  Object.assign(settings, { 'security.workspace.trust.enabled': true, 'security.workspace.trust.startupPrompt': 'never', 'security.workspace.trust.banner': 'never' })
  mkdirSync(path.join(workspace, '.vscode'))
  writeFileSync(path.join(workspace, '.vscode', 'settings.json'), JSON.stringify({ 'golara.path': path.join(workspace, 'not-golara.exe') }))
}
writeFileSync(path.join(user, 'settings.json'), JSON.stringify(settings))

// --download: a separate VS Code test build in .vscode-test (from
// Microsoft's update server), instead of the installed one.
const download = process.argv.includes('--download')
const env = { GOLARA_E2E_VIEWS: views, GOWORK: 'off', GOFLAGS: '-mod=mod', GOLARA_E2E_DOCS: hasDocs ? '1' : '' }
const launchArgs = [workspace, '--user-data-dir', path.join(tmp, 'user'), '--extensions-dir', path.join(tmp, 'ext'), '--skip-welcome', '--skip-release-notes']
if (!untrusted) {
  await runTests({
    ...(download ? { version: 'stable' } : { vscodeExecutablePath: codeExecutable() }),
    extensionDevelopmentPath: root,
    extensionTestsPath: path.join(root, 'test', 'e2e', 'suite.cjs'),
    launchArgs,
    extensionTestsEnv: env,
  })
} else {
  // runTests always adds --disable-workspace-trust, so VS Code is
  // started here with the same arguments, without it.
  const exe = download ? await downloadAndUnzipVSCode('stable') : codeExecutable()
  const args = [...launchArgs, '--no-sandbox', '--disable-gpu-sandbox', '--disable-updates',
    `--extensionTestsPath=${path.join(root, 'test', 'e2e', 'suite-untrusted.cjs')}`, `--extensionDevelopmentPath=${root}`]
  const code = await new Promise((resolve) => {
    const p = spawn(exe, args, { env: { ...process.env, ...env }, stdio: 'inherit' })
    p.on('close', resolve)
  })
  if (code !== 0) throw new Error(`untrusted tests failed: exit ${code}`)
}
