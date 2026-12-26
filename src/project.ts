// Finding Golara applications in the workspace, and running golara and
// go in them.
import * as vscode from 'vscode'
import { spawn, execFile } from 'node:child_process'
import path from 'node:path'
import { isInside } from './parse'

export { isInside }

export const FRAMEWORK = 'github.com/samehelhawary/golara-framework'
const requiresFramework = new RegExp(`^\\s*(?:require\\s+)?${FRAMEWORK.replace(/[.]/g, '\\.')}\\s+v`, 'm')

/** The golara binary: the golara.path setting, else golara on PATH. */
export function golaraBinary(): string {
  const configured = vscode.workspace.getConfiguration('golara').get<string>('path', '').trim()
  return configured || 'golara'
}

/** Runs golara with args and returns its standard output. */
export function runGolara(args: string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(golaraBinary(), args, { cwd, maxBuffer: 16 << 20, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr.trim() || stdout.trim() || err.message))
      else resolve(stdout)
    })
  })
}

/** The roots of the Golara applications in the workspace: folders whose go.mod requires the framework. */
export async function golaraApps(): Promise<string[]> {
  const mods = await vscode.workspace.findFiles('**/go.mod', '**/{node_modules,vendor,.git}/**', 50)
  const apps: string[] = []
  for (const mod of mods) {
    try {
      const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(mod))
      if (requiresFramework.test(text)) apps.push(path.dirname(mod.fsPath))
    } catch {
      // unreadable: not ours
    }
  }
  return apps.sort()
}

/** The application to act on: the active editor's, the only one, or the one picked. */
export async function pickApp(): Promise<string | undefined> {
  const apps = await golaraApps()
  if (apps.length === 0) {
    void vscode.window.showWarningMessage(`No Golara application here: no go.mod requires ${FRAMEWORK}.`)
    return undefined
  }
  const file = vscode.window.activeTextEditor?.document.uri.fsPath
  if (file) {
    const inside = apps.filter((a) => isInside(file, a)).sort((a, b) => b.length - a.length)
    if (inside.length > 0) return inside[0]
  }
  if (apps.length === 1) return apps[0]
  const pick = await vscode.window.showQuickPick(
    apps.map((a) => ({ label: path.basename(a), description: vscode.workspace.asRelativePath(a), root: a })),
    { placeHolder: 'Which application?' },
  )
  return pick?.root
}


/** Refuses, with a message, in a workspace VS Code does not trust. */
export function requireTrust(what: string): boolean {
  if (vscode.workspace.isTrusted) return true
  void vscode.window.showWarningMessage(`${what} runs the application's code, so it needs a trusted workspace.`)
  return false
}

/**
 * Runs golara with args in cwd, writing what it prints to the output
 * channel. Resolves with the exit code and the output.
 */
export function runInOutput(output: vscode.OutputChannel, args: string[], cwd: string): Promise<{ code: number; out: string }> {
  output.appendLine(`> golara ${args.join(' ')}`)
  return new Promise((resolve) => {
    let out = ''
    const p = spawn(golaraBinary(), args, { cwd, windowsHide: true })
    const take = (b: Buffer) => {
      const s = b.toString()
      out += s
      output.append(s)
    }
    p.stdout.on('data', take)
    p.stderr.on('data', take)
    p.on('error', (err) => {
      output.appendLine(err.message)
      resolve({ code: -1, out: out + err.message })
    })
    p.on('close', (code) => resolve({ code: code ?? -1, out }))
  })
}
