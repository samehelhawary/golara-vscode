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
    vscode.commands.registerCommand('golara.openGeneratedGo', openGeneratedGo),
    // Trust lets the server run the application (to list its routes).
    vscode.workspace.onDidGrantWorkspaceTrust(async () => {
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
    // Go files too: view and route names in strings, views.IdeasIndex.
    documentSelector: [
      { scheme: 'file', language: 'katana' },
      { scheme: 'file', language: 'go' },
    ],
    // The server runs the application only in a trusted workspace.
    initializationOptions: { runApp: vscode.workspace.isTrusted },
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

/** Opens the zz_*.katana.go golara gen views wrote for the template. */
async function openGeneratedGo(): Promise<void> {
  const editor = vscode.window.activeTextEditor
  if (!editor || editor.document.languageId !== 'katana') {
    void vscode.window.showInformationMessage('Open a Katana template first.')
    return
  }
  if (!client) {
    void vscode.window.showWarningMessage('The Golara language server is not running.')
    return
  }
  const res = await client.sendRequest<{ uri: string; exists: boolean } | null>('golara/generatedFile', { uri: editor.document.uri.toString() })
  if (!res) return
  if (!res.exists) {
    void vscode.window.showInformationMessage('This template has no generated Go yet: run golara gen views.')
    return
  }
  await vscode.window.showTextDocument(vscode.Uri.parse(res.uri), { preview: true })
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
