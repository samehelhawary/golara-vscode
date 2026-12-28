// The Golara: … commands of the palette: make:*, gen and the
// application's console commands.
import * as vscode from 'vscode'
import { runGolara, runInOutput, pickApp, requireTrust, appCommandLine, usesDock, commandExecution } from './project'
import * as path from 'path'
import { parseUsage, parseMakeCommands, createdFiles, genMarker, MakeCommand, Usage } from './parse'

let makeCommands: MakeCommand[] | undefined

/** Arguments for golara.make, so it can run without asking (tests, keybindings). */
export interface MakeArgs {
  command?: string
  name?: string
  options?: string[] // as given on the command line: --migration, --model=Idea
}

/** Golara: Make… asks for the command, the name and the options, runs it and opens what it created. */
export async function make(output: vscode.OutputChannel, args: MakeArgs = {}): Promise<string[]> {
  const root = await pickApp()
  if (!root) return []
  let command = args.command
  if (!command) {
    try {
      makeCommands ??= parseMakeCommands(await runGolara(['--help'], root))
    } catch (err) {
      void vscode.window.showErrorMessage(`golara --help: ${(err as Error).message}`)
      return []
    }
    const pick = await vscode.window.showQuickPick(
      makeCommands.map((c) => ({ label: c.name, detail: c.description })),
      { placeHolder: 'What to make?', matchOnDetail: true },
    )
    if (!pick) return []
    command = pick.label
  }
  let usage: Usage
  try {
    usage = parseUsage(await runGolara([command, '--help'], root))
  } catch (err) {
    void vscode.window.showErrorMessage(`golara ${command} --help: ${(err as Error).message}`)
    return []
  }
  const argv = [command]
  let name = args.name
  if (usage.takesName && name === undefined) {
    name = await vscode.window.showInputBox({
      prompt: `${command}: ${usage.nameHelp || 'the name'}`,
      placeHolder: command === 'make:view' ? 'ideas.show' : 'Idea',
      validateInput: (v) => (v.trim() ? undefined : 'A name is needed'),
    })
    if (name === undefined) return []
  }
  if (usage.takesName && name) argv.push(name.trim())
  let options = args.options
  if (!options) {
    options = []
    if (usage.options.length > 0) {
      const picks = await vscode.window.showQuickPick(
        usage.options.map((o) => ({ label: `--${o.long}${o.value ? `=${o.value}` : ''}`, description: o.short ? `-${o.short}` : '', detail: o.description, option: o })),
        { canPickMany: true, placeHolder: `Options for ${command} (none: press Enter)`, matchOnDetail: true },
      )
      if (!picks) return []
      for (const p of picks) {
        if (!p.option.value) {
          options.push(`--${p.option.long}`)
          continue
        }
        const v = await vscode.window.showInputBox({ prompt: `--${p.option.long}: ${p.option.description}` })
        if (v === undefined) return []
        if (v.trim()) options.push(`--${p.option.long}=${v.trim()}`)
      }
    }
  }
  argv.push(...options, '--no-interaction')
  const { code, out } = await runInOutput(output, argv, root)
  if (code !== 0) {
    output.show(true)
    void vscode.window.showErrorMessage(`golara ${command} failed: see the Golara output.`)
    return []
  }
  const files = createdFiles(out, root)
  for (const [i, f] of files.entries()) {
    await vscode.window.showTextDocument(vscode.Uri.file(f), { preview: false, preserveFocus: i > 0 })
  }
  if (files.length === 0) void vscode.window.showInformationMessage(`golara ${argv.join(' ')}: done.`)
  return files
}

const generators = [
  { label: 'views', detail: 'Compile Katana templates (*.katana.html) into Go' },
  { label: 'models', detail: 'Strata model metadata for //golara:model structs' },
  { label: 'di', detail: 'Container wiring for annotated constructors, structs and handlers' },
  { label: 'events', detail: 'Discover event listeners and generate their registration' },
  { label: 'policies', detail: 'The ability dispatch of authorization policies' },
  { label: 'rules', detail: 'Form request Rules methods from validate struct tags' },
  { label: 'schemas', detail: 'The JSON Schemas of structs marked //golara:schema' },
]

/** Golara: Generate… runs golara gen <what>. */
export async function gen(output: vscode.OutputChannel, what?: string): Promise<boolean> {
  const root = await pickApp()
  if (!root) return false
  if (!what) {
    const pick = await vscode.window.showQuickPick(generators, { placeHolder: 'golara gen …' })
    if (!pick) return false
    what = pick.label
  }
  // models, di and rules work on one package, the current folder by
  // default: run them in each folder of the app that has their marker.
  const marker = genMarker(what)
  const dirs = marker ? await markedPackages(root, marker) : ['']
  if (dirs.length === 0) {
    void vscode.window.showWarningMessage(`golara gen ${what}: no Go package in this application needs it.`)
    return false
  }
  for (const dir of dirs) {
    const { code } = await runInOutput(output, dir ? ['gen', what, dir] : ['gen', what], root)
    if (code !== 0) {
      output.show(true)
      void vscode.window.showErrorMessage(`golara gen ${what} failed: see the Golara output.`)
      return false
    }
  }
  vscode.window.setStatusBarMessage(`golara gen ${what}: done`, 3000)
  return true
}

/** The folders of root, as ./relative paths, with a Go file matching marker. */
async function markedPackages(root: string, marker: RegExp): Promise<string[]> {
  const files = await vscode.workspace.findFiles(
    new vscode.RelativePattern(root, '**/*.go'),
    '{**/vendor/**,**/node_modules/**,**/zz_*.go,**/*_test.go}',
  )
  const dirs = new Set<string>()
  for (const f of files) {
    const dir = path.dirname(f.fsPath)
    if (dirs.has(dir)) continue
    const text = new TextDecoder().decode(await vscode.workspace.fs.readFile(f))
    if (marker.test(text)) dirs.add(dir)
  }
  return [...dirs].map((d) => './' + path.relative(root, d).split(path.sep).join('/')).map((d) => (d === './' ? '.' : d)).sort()
}

const appCommands = [
  { label: 'migrate', detail: 'Run the database migrations' },
  { label: 'migrate:status', detail: 'Show the status of each migration' },
  { label: 'migrate:rollback', detail: 'Roll back the last batch of migrations' },
  { label: 'migrate:fresh', detail: 'Drop all tables and run every migration again', dangerous: true },
  { label: 'db:seed', detail: 'Seed the database' },
  { label: 'route:list', detail: 'List all registered routes' },
  { label: 'about', detail: 'Basic information about the application' },
  { label: 'list', detail: 'Every console command of the application' },
  { label: 'Other…', detail: 'Type a command and its arguments' },
]

/**
 * Golara: Run App Command… runs go run ./cmd/app <command> in a
 * terminal, so a command that asks something can be answered. With
 * golara dock it runs golara dock app <command>, in the app container,
 * where the database and the other services resolve.
 */
export async function appCommand(command?: string): Promise<void> {
  if (!requireTrust('An application command')) return
  const root = await pickApp()
  if (!root) return
  if (!command) {
    const how = (await usesDock(root)) ? 'golara dock app …' : 'go run ./cmd/app …'
    const pick = await vscode.window.showQuickPick(appCommands, { placeHolder: how, matchOnDetail: true })
    if (!pick) return
    command = pick.label
    if (command === 'Other…') {
      command = await vscode.window.showInputBox({ prompt: how, placeHolder: 'queue:work --once' })
      if (!command?.trim()) return
    }
  }
  const args = command.trim().split(/\s+/)
  if (args[0] === 'migrate:fresh' || args[0] === 'db:wipe' || args[0] === 'migrate:reset') {
    const yes = 'Drop the tables'
    const ok = await vscode.window.showWarningMessage(
      `${args[0]} drops every table of the application's database, with their data.`,
      { modal: true },
      yes,
    )
    if (ok !== yes) return
  }
  const line = await appCommandLine(root, args)
  const task = new vscode.Task(
    { type: 'golara', task: 'app', args },
    vscode.TaskScope.Workspace,
    args.join(' '),
    'golara',
    commandExecution(line.command, line.args, root),
  )
  task.presentationOptions = { reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Dedicated, clear: true }
  await vscode.tasks.executeTask(task)
}
