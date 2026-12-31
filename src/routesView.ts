// The Golara Routes view in the Explorer: route:list, grouped by the
// first segment of the URI, each route opening where it is registered.
import * as vscode from 'vscode'
import path from 'node:path'
import type { LanguageClient } from 'vscode-languageclient/node'
import { groupOf, samePath } from './parse'

export interface RouteRow {
  name?: string
  method: string
  uri: string
  action: string
  file?: string // a file URI
  line?: number // 1-based
}

interface RoutesAnswer {
  root: string
  routes: RouteRow[]
  error?: string
}

type Node = { kind: 'app'; root: string; answer?: RoutesAnswer } | { kind: 'group'; root: string; prefix: string; routes: RouteRow[] } | { kind: 'route'; route: RouteRow } | { kind: 'message'; text: string; tooltip?: string }

export class RoutesView implements vscode.TreeDataProvider<Node> {
  private changed = new vscode.EventEmitter<Node | undefined>()
  onDidChangeTreeData = this.changed.event
  private answers = new Map<string, RoutesAnswer>()
  private loading = new Set<string>()

  constructor(
    private client: () => LanguageClient | undefined,
    private apps: () => Promise<string[]>,
  ) {}

  /** The routes last loaded, by application root; for tests. */
  routes(root: string): RouteRow[] | undefined {
    for (const [r, a] of this.answers) if (samePath(r, root)) return a.routes
    return undefined
  }

  /** Reloads the routes (runs route:list again) and redraws. */
  async refresh(): Promise<void> {
    const roots = await this.apps()
    await Promise.all(roots.map((r) => this.load(r, true)))
  }

  private async load(root: string, refresh: boolean): Promise<void> {
    const c = this.client()
    if (!c) {
      this.answers.set(root, { root, routes: [], error: 'The Golara language server is not running.' })
      this.changed.fire(undefined)
      return
    }
    if (this.loading.has(root)) return
    this.loading.add(root)
    this.changed.fire(undefined)
    try {
      const answer = await c.sendRequest<RoutesAnswer>('golara/routes', { uri: vscode.Uri.file(root).toString(), refresh })
      this.answers.set(root, answer)
    } catch (err) {
      this.answers.set(root, { root, routes: [], error: (err as Error).message })
    } finally {
      this.loading.delete(root)
      this.changed.fire(undefined)
    }
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (!node) {
      const roots = await this.apps()
      if (roots.length === 0) return [{ kind: 'message', text: 'No Golara application in this workspace.' }]
      if (!vscode.workspace.isTrusted) return [{ kind: 'message', text: 'Trust the workspace to list routes.', tooltip: 'Listing routes runs the application (go run ./cmd/app route:list --json).' }]
      if (roots.length > 1) return roots.map((root) => ({ kind: 'app', root }))
      return this.appChildren(roots[0])
    }
    if (node.kind === 'app') return this.appChildren(node.root)
    if (node.kind === 'group') return node.routes.map((route) => ({ kind: 'route', route }))
    return []
  }

  private appChildren(root: string): Node[] {
    const answer = this.answers.get(root)
    if (!answer) {
      void this.load(root, false)
      return [{ kind: 'message', text: 'Loading routes… (the first build of the application can take a while)' }]
    }
    if (this.loading.has(root) && answer.routes.length === 0) return [{ kind: 'message', text: 'Loading routes…' }]
    const out: Node[] = []
    if (answer.error) out.push({ kind: 'message', text: `$(warning) ${answer.error.split('\n')[0]}`, tooltip: answer.error })
    const groups = new Map<string, RouteRow[]>()
    for (const r of [...answer.routes].sort((a, b) => a.uri.localeCompare(b.uri) || a.method.localeCompare(b.method))) {
      const g = groupOf(r.uri)
      if (!groups.has(g)) groups.set(g, [])
      groups.get(g)!.push(r)
    }
    for (const [prefix, routes] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      out.push({ kind: 'group', root, prefix, routes })
    }
    if (answer.routes.length === 0 && !answer.error) out.push({ kind: 'message', text: 'No routes.' })
    return out
  }

  getTreeItem(node: Node): vscode.TreeItem {
    switch (node.kind) {
      case 'app': {
        const item = new vscode.TreeItem(path.basename(node.root), vscode.TreeItemCollapsibleState.Expanded)
        item.description = vscode.workspace.asRelativePath(node.root)
        item.iconPath = new vscode.ThemeIcon('server-environment')
        return item
      }
      case 'group': {
        const item = new vscode.TreeItem(node.prefix, vscode.TreeItemCollapsibleState.Expanded)
        item.description = `${node.routes.length}`
        item.iconPath = new vscode.ThemeIcon('folder')
        return item
      }
      case 'route': {
        const r = node.route
        const method = r.method.replace('GET|HEAD', 'GET')
        const item = new vscode.TreeItem(`${method} ${r.uri}`, vscode.TreeItemCollapsibleState.None)
        item.description = r.name ?? ''
        item.tooltip = new vscode.MarkdownString(`\`${r.method} ${r.uri}\`\n\n${r.name ? `name: \`${r.name}\`\n\n` : ''}action: \`${r.action}\``)
        item.iconPath = new vscode.ThemeIcon(methodIcon(method))
        item.contextValue = r.name ? 'golaraNamedRoute' : 'golaraRoute'
        if (r.file) {
          const line = Math.max((r.line ?? 1) - 1, 0)
          item.command = {
            command: 'vscode.open',
            title: 'Open',
            arguments: [vscode.Uri.parse(r.file), { selection: new vscode.Range(line, 0, line, 0), preview: true }],
          }
        }
        return item
      }
      case 'message': {
        const item = new vscode.TreeItem(node.text, vscode.TreeItemCollapsibleState.None)
        if (node.tooltip) item.tooltip = node.tooltip
        return item
      }
    }
  }
}

function methodIcon(method: string): string {
  if (method.startsWith('GET')) return 'arrow-down'
  if (method.startsWith('POST')) return 'add'
  if (method.startsWith('PUT') || method.startsWith('PATCH')) return 'edit'
  if (method.startsWith('DELETE')) return 'trash'
  return 'circle-small'
}

export function registerRoutesView(context: vscode.ExtensionContext, client: () => LanguageClient | undefined, apps: () => Promise<string[]>): RoutesView {
  const view = new RoutesView(client, apps)
  let timer: NodeJS.Timeout | undefined
  const later = (): void => {
    clearTimeout(timer)
    timer = setTimeout(() => void view.refresh(), 500)
  }
  // A Go file under routes/ changed on disk, maybe outside the editor
  // (a git checkout, a script): the lines of its routes may have moved.
  const routesFiles = vscode.workspace.createFileSystemWatcher('**/routes/*.go')
  routesFiles.onDidChange(later)
  routesFiles.onDidCreate(later)
  routesFiles.onDidDelete(later)
  context.subscriptions.push(
    routesFiles,
    vscode.window.createTreeView('golara.routes', { treeDataProvider: view, showCollapseAll: true }),
    vscode.commands.registerCommand('golara.refreshRoutes', () => view.refresh()),
    vscode.commands.registerCommand('golara.copyRouteName', (node: { route?: RouteRow }) => {
      if (node?.route?.name) void vscode.env.clipboard.writeText(node.route.name)
    }),
    // A saved Go file under routes/ may change them.
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (/[\\/]routes[\\/][^\\/]+\.go$/.test(doc.uri.fsPath)) later()
    }),
    { dispose: () => clearTimeout(timer) },
  )
  return view
}
