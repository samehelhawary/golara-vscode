// The Golara extension: starts `golara lsp` for Katana templates and
// Go files, and adds Golara's commands, serve, tasks and a Routes view.
import * as vscode from 'vscode'
import { LanguageClient, LanguageClientOptions, ServerOptions, TransportKind } from 'vscode-languageclient/node'
import { golaraBinary, runGolara, golaraApps, isInside, runInOutput, usesDock, dockRunning, appCommandLine } from './project'
import { make, gen, appCommand, MakeArgs } from './commands'
import { registerServe, serveState } from './serve'
import { registerRoutesView, RoutesView } from './routesView'
import { registerDocs, forTests as docs } from './docs'

export { golaraBinary, runGolara }

let client: LanguageClient | undefined
let output: vscode.OutputChannel

/** What activate returns: for the extension's tests. */
export interface Api {
  serveState: typeof serveState
  routesView: RoutesView
  genOnSave: () => Promise<void>
  docs: typeof docs
  appCommandLine: typeof appCommandLine
}

let apps: Promise<string[]> | undefined
/** The Golara applications of the workspace, found once and again when its folders change. */
function workspaceApps(): Promise<string[]> {
  apps ??= golaraApps().then((roots) => {
    void vscode.commands.executeCommand('setContext', 'golara.hasApp', roots.length > 0)
    return roots
  })
  return apps
}

export async function activate(context: vscode.ExtensionContext): Promise<Api> {
  output = vscode.window.createOutputChannel('Golara')
  const routesView = registerRoutesView(context, () => client, workspaceApps)
  context.subscriptions.push(
    output,
    vscode.commands.registerCommand('golara.restartLanguageServer', async () => {
      await stop()
      await start(context)
    }),
    vscode.commands.registerCommand('golara.openGeneratedGo', openGeneratedGo),
    vscode.commands.registerCommand('golara.make', (args?: MakeArgs) => make(output, args)),
    vscode.commands.registerCommand('golara.gen', (what?: string) => gen(output, what)),
    vscode.commands.registerCommand('golara.appCommand', (command?: string) => appCommand(command)),
    vscode.commands.registerCommand('golara.migrate', () => appCommand('migrate')),
    vscode.commands.registerCommand('golara.migrateFresh', () => appCommand('migrate:fresh')),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      apps = undefined
      void workspaceApps()
    }),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.languageId === 'katana') scheduleGen(doc.uri.fsPath)
    }),
    // Trust lets the server run the application (to list its routes).
    // The Routes view asked for trust until now: list the routes with the new server.
    vscode.workspace.onDidGrantWorkspaceTrust(async () => {
      await stop()
      await start(context)
      await routesView.refresh()
    }),
    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (e.affectsConfiguration('golara.path') || e.affectsConfiguration('golara.languageServer.enable')) {
        await stop()
        await start(context)
      }
    }),
  )
  registerServe(context, workspaceApps)
  registerDocs(context)
  void workspaceApps()
  await start(context)
  return { serveState, routesView, genOnSave: () => pendingGen ?? Promise.resolve(), docs, appCommandLine }
}

let genTimer: NodeJS.Timeout | undefined
let pendingGen: Promise<void> | undefined
let releaseGen: () => void = () => undefined
const genRoots = new Set<string>()

/**
 * Runs golara gen views in the template's application after a save,
 * unless golara serve --watch runs there (it regenerates them itself):
 * from Golara: Serve, or in golara dock's running app container. Or
 * golara.genViewsOnSave is off.
 */
function scheduleGen(file: string): void {
  if (!vscode.workspace.getConfiguration('golara').get<boolean>('genViewsOnSave', true)) return
  clearTimeout(genTimer)
  pendingGen ??= new Promise((resolve) => (releaseGen = resolve))
  genTimer = setTimeout(async () => {
    try {
      const roots = (await workspaceApps()).filter((r) => isInside(file, r)).sort((a, b) => b.length - a.length)
      const root = roots[0]
      if (!root) return
      const serving = serveState()
      if (serving.running && serving.root === root) return
      if (vscode.workspace.isTrusted && (await usesDock(root)) && (await dockRunning(root))) {
        vscode.window.setStatusBarMessage('$(check) golara dock regenerates the views', 2000)
        return
      }
      if (genRoots.has(root)) return
      genRoots.add(root)
      try {
        const { code } = await runInOutput(output, ['gen', 'views'], root)
        if (code !== 0) vscode.window.setStatusBarMessage('$(error) golara gen views failed: see the Golara output', 5000)
        else vscode.window.setStatusBarMessage('$(check) golara gen views', 2000)
      } finally {
        genRoots.delete(root)
      }
    } finally {
      pendingGen = undefined
      releaseGen()
    }
  }, 300)
}

export async function deactivate(): Promise<void> {
  await stop()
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
    // Go files changed on disk, also outside the editor (a git checkout,
    // a script): the server reloads the routes and the types they change.
    synchronize: { fileEvents: watcher('**/{*.go,go.mod}', context) },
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

/** A watcher of the workspace files matching glob, disposed with the extension. */
function watcher(glob: string, context: vscode.ExtensionContext): vscode.FileSystemWatcher {
  const w = vscode.workspace.createFileSystemWatcher(glob)
  context.subscriptions.push(w)
  return w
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
