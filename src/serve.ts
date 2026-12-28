// golara serve --watch in a terminal of its own (or golara dock up -d
// for an application in golara dock), a status bar item that shows
// it, and the golara task type.
import * as vscode from 'vscode'
import { spawn, execFile, ChildProcess } from 'node:child_process'
import path from 'node:path'
import { golaraBinary, pickApp, requireTrust, golaraApps, usesDock, dockUrl, dockRunning, commandExecution } from './project'

export interface ServeState {
  running: boolean
  root?: string
  url?: string
  dock?: boolean // served by golara dock's app container
}

const changed = new vscode.EventEmitter<ServeState>()
export const onServeChanged = changed.event
let state: ServeState = { running: false }
let execution: vscode.TaskExecution | undefined
let item: vscode.StatusBarItem

export function serveState(): ServeState {
  return state
}

function setState(s: ServeState): void {
  state = s
  void vscode.commands.executeCommand('setContext', 'golara.serving', s.running)
  if (s.running) {
    item.text = s.url ? `$(radio-tower) ${s.url.replace(/^https?:\/\//, '')}` : '$(sync~spin) Golara: building'
    const by = s.dock ? 'golara dock' : 'Golara'
    item.tooltip = s.url
      ? `${by} is serving ${path.basename(s.root ?? '')} on ${s.url} (click to open; stop from the command palette${s.dock ? ': golara dock stop' : ''})`
      : s.dock
        ? 'golara dock up -d is starting the containers'
        : 'golara serve --watch is building the application'
    item.command = s.url ? { command: 'vscode.open', title: 'Open', arguments: [vscode.Uri.parse(s.url)] } : undefined
  } else {
    item.text = '$(play) Serve'
    item.tooltip = 'Golara: Serve (watch)'
    item.command = 'golara.serve'
  }
  changed.fire(s)
}

/** Kills a process and its children: golara serve runs the application as its child. */
function killTree(p: ChildProcess): void {
  if (p.pid === undefined || p.exitCode !== null) return
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }, () => undefined)
  } else {
    p.kill('SIGINT')
  }
}

/** The terminal golara serve writes to, with the URL taken from "Server running on [http://…]". */
class ServeTerminal implements vscode.Pseudoterminal {
  private writer = new vscode.EventEmitter<string>()
  private closer = new vscode.EventEmitter<number>()
  onDidWrite = this.writer.event
  onDidClose = this.closer.event
  private proc?: ChildProcess
  private tail = ''
  private stopping = false

  constructor(
    private root: string,
    private args: string[],
  ) {}

  open(): void {
    this.writer.fire(`\x1b[2m> golara ${this.args.join(' ')}\x1b[0m\r\n`)
    setState({ running: true, root: this.root })
    const p = spawn(golaraBinary(), this.args, { cwd: this.root, windowsHide: true })
    this.proc = p
    const take = (b: Buffer) => {
      const text = b.toString()
      this.writer.fire(text.replace(/\r?\n/g, '\r\n'))
      this.tail = (this.tail + text).slice(-4096)
      const m = /Server running on \[(https?:\/\/[^\]\s]+)\]/.exec(this.tail)
      if (m) {
        this.tail = ''
        if (state.url !== m[1]) setState({ running: true, root: this.root, url: m[1] })
      }
    }
    p.stdout?.on('data', take)
    p.stderr?.on('data', take)
    p.on('error', (err) => this.writer.fire(`\r\n${err.message}\r\n`))
    p.on('close', (code) => {
      this.proc = undefined
      setState({ running: false })
      this.writer.fire(`\r\n\x1b[2mgolara serve stopped (exit ${code ?? 0}).\x1b[0m\r\n`)
      // A failure stays readable; the user closes the terminal.
      if (!code || this.stopping) this.closer.fire(0)
    })
  }

  handleInput(data: string): void {
    if (data === '\x03' && this.proc) {
      this.stopping = true
      killTree(this.proc) // Ctrl+C
    }
  }

  /** The terminal was closed, or the task terminated. */
  close(): void {
    this.stopping = true
    if (this.proc) killTree(this.proc)
  }
}

function serveArgs(): string[] {
  const port = vscode.workspace.getConfiguration('golara').get<number>('serve.port', 0)
  const args = ['serve', './cmd/app', '--watch']
  if (port > 0) args.push('--', 'serve', `--port=${port}`)
  return args
}

function serveTask(root: string): vscode.Task {
  const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(root)) ?? vscode.TaskScope.Workspace
  const task = new vscode.Task(
    { type: 'golara', task: 'serve' },
    folder,
    'serve',
    'golara',
    new vscode.CustomExecution(async () => new ServeTerminal(root, serveArgs())),
  )
  task.isBackground = true
  task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, focus: false }
  return task
}

/** Golara: Serve (watch). */
export async function serve(): Promise<void> {
  if (state.running) {
    if (state.url) await vscode.env.openExternal(vscode.Uri.parse(state.url))
    return
  }
  if (!requireTrust('Serving')) return
  const root = await pickApp()
  if (!root) return
  if (await usesDock(root)) return dockUp(root)
  execution = await vscode.tasks.executeTask(serveTask(root))
}

/** Runs golara dock args in a task of its own; resolves with its exit code. */
async function dockTask(root: string, args: string[]): Promise<number> {
  const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(root)) ?? vscode.TaskScope.Workspace
  const task = new vscode.Task({ type: 'golara', task: `dock ${args[0]}` }, folder, `dock ${args.join(' ')}`, 'golara', commandExecution(golaraBinary(), ['dock', ...args], root))
  task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, clear: true, focus: false }
  const run = await vscode.tasks.executeTask(task)
  return new Promise((resolve) => {
    const done = vscode.tasks.onDidEndTaskProcess((e) => {
      if (e.execution !== run) return
      done.dispose()
      resolve(e.exitCode ?? -1)
    })
  })
}

/**
 * Serve for an application in golara dock: golara dock up -d starts its
 * containers, whose app service already runs golara serve --watch.
 */
async function dockUp(root: string): Promise<void> {
  setState({ running: true, root, dock: true })
  const code = await dockTask(root, ['up', '-d'])
  if (code === 0) setState({ running: true, root, dock: true, url: await dockUrl(root) })
  else {
    setState({ running: false })
    void vscode.window.showErrorMessage('golara dock up -d failed: see its terminal.')
  }
}

/** Golara: Stop Serving. */
export async function stopServe(): Promise<void> {
  if (state.dock && state.root) {
    const root = state.root
    const code = await dockTask(root, ['stop'])
    if (code === 0) setState({ running: false })
    return
  }
  const run = vscode.tasks.taskExecutions.find((e) => e.task.definition.type === 'golara' && e.task.definition.task === 'serve')
  ;(run ?? execution)?.terminate()
  execution = undefined
}

/** The golara task type: serve, test and gen views (test runs in the container with golara dock). */
async function provideTasks(apps: string[]): Promise<vscode.Task[]> {
  const tasks: vscode.Task[] = []
  for (const root of apps) {
    const dock = await usesDock(root)
    const folder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(root)) ?? vscode.TaskScope.Workspace
    const name = (n: string) => (apps.length > 1 ? `${n} (${path.basename(root)})` : n)
    const s = serveTask(root)
    s.name = name('serve')
    tasks.push(s)
    const test = new vscode.Task({ type: 'golara', task: 'test' }, folder, name('test'), 'golara', dock ? commandExecution(golaraBinary(), ['dock', 'test'], root) : new vscode.ProcessExecution('go', ['test', './...'], { cwd: root }), '$go')
    test.group = vscode.TaskGroup.Test
    tasks.push(test)
    const views = new vscode.Task({ type: 'golara', task: 'gen views' }, folder, name('gen views'), 'golara', new vscode.ProcessExecution(golaraBinary(), ['gen', 'views'], { cwd: root }))
    views.group = vscode.TaskGroup.Build
    tasks.push(views)
  }
  return tasks
}

export function registerServe(context: vscode.ExtensionContext, apps: () => Promise<string[]>): void {
  item = vscode.window.createStatusBarItem('golara.serve', vscode.StatusBarAlignment.Left, 50)
  item.name = 'Golara serve'
  setState({ running: false })
  const showItem = async () => {
    if ((await apps()).length > 0) item.show()
    else item.hide()
  }
  void showItem()
  void findRunningDock()
  context.subscriptions.push(
    item,
    changed,
    vscode.workspace.onDidChangeWorkspaceFolders(showItem),
    vscode.commands.registerCommand('golara.serve', serve),
    // Trust granted after the start: look for running containers then.
    vscode.workspace.onDidGrantWorkspaceTrust(() => void findRunningDock()),
    vscode.commands.registerCommand('golara.stopServe', stopServe),
    vscode.tasks.registerTaskProvider('golara', {
      provideTasks: async () => provideTasks(await apps()),
      resolveTask: async (task) => {
        const roots = await apps()
        if (roots.length === 0) return undefined
        const def = task.definition as { task?: string }
        const t = (await provideTasks([roots[0]])).find((x) => x.definition.task === def.task)
        if (!t) return undefined
        return new vscode.Task(task.definition, task.scope ?? vscode.TaskScope.Workspace, task.name, 'golara', t.execution, t.problemMatchers)
      },
    }),
  )
}

/** At start, shows an application whose golara dock containers already run. */
async function findRunningDock(): Promise<void> {
  if (!vscode.workspace.isTrusted) return
  for (const root of await golaraApps()) {
    if (state.running) return
    if ((await usesDock(root)) && (await dockRunning(root))) setState({ running: true, root, dock: true, url: await dockUrl(root) })
  }
}
