// The Golara extension: starts `golara lsp` for Katana templates.
import * as vscode from 'vscode'
import { execFile } from 'node:child_process'
import { LanguageClient, LanguageClientOptions, ServerOptions, TransportKind } from 'vscode-languageclient/node'

let client: LanguageClient | undefined
let output: vscode.OutputChannel

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel('Golara')
  context.subscriptions.push(
    output,
    vscode.commands.registerCommand('golara.restartLanguageServer', async () => {
      await stop()
      await start(context)
    }),
    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (e.affectsConfiguration('golara.path') || e.affectsConfiguration('golara.languageServer.enable')) {
        await stop()
        await start(context)
      }
    }),
  )
  await start(context)
}

export async function deactivate(): Promise<void> {
  await stop()
}

/** The golara binary: the golara.path setting, else golara on PATH. */
export function golaraBinary(): string {
  const configured = vscode.workspace.getConfiguration('golara').get<string>('path', '').trim()
  return configured || 'golara'
}

/** Runs golara with args and returns its standard output. */
export function runGolara(args: string[], cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(golaraBinary(), args, { cwd, maxBuffer: 16 << 20, windowsHide: true }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr.trim() || err.message))
      else resolve(stdout)
    })
  })
}

async function start(context: vscode.ExtensionContext): Promise<void> {
  if (!vscode.workspace.getConfiguration('golara').get<boolean>('languageServer.enable', true)) return
  const bin = golaraBinary()
  try {
    // An older golara has no lsp command; --directives answers at once.
    await runGolara(['lsp', '--directives'])
  } catch (err) {
    output.appendLine(`${bin} lsp: ${(err as Error).message}`)
    void offerInstall(bin)
    return
  }
  const serverOptions: ServerOptions = {
    run: { command: bin, args: ['lsp'], transport: TransportKind.stdio },
    debug: { command: bin, args: ['lsp'], transport: TransportKind.stdio },
  }
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{ scheme: 'file', language: 'katana' }],
    outputChannel: output,
  }
  client = new LanguageClient('golara', 'Golara', serverOptions, clientOptions)
  context.subscriptions.push(client)
  try {
    await client.start()
    output.appendLine(`Started ${bin} lsp`)
  } catch (err) {
    output.appendLine(`Could not start ${bin} lsp: ${(err as Error).message}`)
    client = undefined
  }
}

async function stop(): Promise<void> {
  const c = client
  client = undefined
  if (c) await c.stop().catch(() => undefined)
}

async function offerInstall(bin: string): Promise<void> {
  const install = 'Install Golara'
  const setPath = 'Set golara.path'
  const pick = await vscode.window.showWarningMessage(
    `Katana errors and completion need a golara with the lsp command (${bin} has none, or was not found).`,
    install,
    setPath,
  )
  if (pick === install) {
    const term = vscode.window.createTerminal('Golara install')
    term.show()
    term.sendText('go install github.com/samehelhawary/golara-framework/cmd/golara@latest')
  } else if (pick === setPath) {
    await vscode.commands.executeCommand('workbench.action.openSettings', 'golara.path')
  }
}
