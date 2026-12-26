// The framework's documentation in the editor: Golara: Search Docs, and
// "Read the docs" on the hover of a Katana directive. The pages are
// those of the framework version the application's go.mod requires,
// as golara docs finds them in the Go module cache.
import * as vscode from 'vscode'
import { runGolara, golaraApps, isInside } from './project'
import { findDirective, findHeading, headingSlug, directiveCandidates } from './parse'

interface DocLine {
  text: string
  line: number
  heading?: string
}
interface SearchResult {
  name: string
  title: string
  file: string
  lines: DocLine[]
}
interface PageList {
  version: string
  pages: { name: string; title: string; section: string; file: string }[]
}
interface Page {
  version: string
  name: string
  title: string
  file: string
  markdown: string
}

/** Where golara docs runs: the application of the active file, else the first one, else the first folder. */
async function docsDir(file?: string): Promise<string | undefined> {
  const apps = await golaraApps()
  const at = file ?? vscode.window.activeTextEditor?.document.uri.fsPath
  const inside = at ? apps.filter((a) => isInside(at, a)).sort((a, b) => b.length - a.length) : []
  return inside[0] ?? apps[0] ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
}

async function docsJSON<T>(args: string[], cwd?: string): Promise<T> {
  return JSON.parse(await runGolara(['docs', ...args, '--json'], cwd)) as T
}

/** Opens a page's Markdown preview, at a heading when one is given. */
export async function openDocs(target: { file: string; heading?: string } | string): Promise<void> {
  let file: string
  let heading: string | undefined
  if (typeof target === 'string') {
    try {
      const page = await docsJSON<Page>([target], await docsDir())
      file = page.file
    } catch (err) {
      void vscode.window.showErrorMessage((err as Error).message)
      return
    }
  } else {
    file = target.file
    heading = target.heading
  }
  let uri = vscode.Uri.file(file)
  if (heading) uri = uri.with({ fragment: headingSlug(heading) })
  await vscode.commands.executeCommand('markdown.showPreview', uri)
}

type DocItem = vscode.QuickPickItem & { file?: string; heading?: string }

/** Golara: Search Docs: every page when nothing is typed, else the pages that match, with their best line. */
export async function searchDocs(initial = ''): Promise<void> {
  const cwd = await docsDir()
  const qp = vscode.window.createQuickPick<DocItem>()
  qp.placeholder = 'Search the Golara docs (for example: route model binding, @foreach, migrations)'
  qp.matchOnDescription = true
  qp.matchOnDetail = true
  qp.value = initial
  let all: DocItem[] = []
  let seq = 0
  let timer: NodeJS.Timeout | undefined
  const show = async (q: string) => {
    const mine = ++seq
    qp.busy = true
    try {
      if (!q.trim()) {
        if (all.length === 0) {
          const list = await docsJSON<PageList>([], cwd)
          qp.title = `Golara docs (${list.version})`
          let section = ''
          for (const p of list.pages) {
            if (p.section !== section) {
              section = p.section
              all.push({ label: section, kind: vscode.QuickPickItemKind.Separator })
            }
            all.push({ label: p.title || p.name, description: p.name, file: p.file })
          }
        }
        if (mine === seq) qp.items = all
        return
      }
      const found = await docsJSON<{ version: string; results: SearchResult[] }>(['--search', q], cwd)
      if (mine !== seq) return
      qp.title = `Golara docs (${found.version})`
      // The words are already matched by golara; VS Code must not filter again.
      qp.items = found.results.map((r) => ({
        label: r.title || r.name,
        description: r.lines[0]?.heading && r.lines[0].heading !== r.title ? `${r.name} › ${r.lines[0].heading}` : r.name,
        detail: r.lines[0]?.text,
        alwaysShow: true,
        file: r.file,
        heading: r.lines[0]?.heading,
      }))
      if (qp.items.length === 0) qp.items = [{ label: `No page contains “${q}”`, alwaysShow: true }]
    } catch (err) {
      if (mine === seq) qp.items = [{ label: '$(error) golara docs failed', detail: (err as Error).message.split('\n')[0], alwaysShow: true }]
    } finally {
      if (mine === seq) qp.busy = false
    }
  }
  qp.onDidChangeValue((q) => {
    clearTimeout(timer)
    timer = setTimeout(() => void show(q), 250)
  })
  qp.onDidAccept(async () => {
    const item = qp.selectedItems[0]
    if (!item?.file) return
    qp.hide()
    await openDocs({ file: item.file, heading: item.heading })
  })
  qp.onDidHide(() => {
    clearTimeout(timer)
    qp.dispose()
  })
  qp.show()
  await show(initial)
}

/** Where the docs explain a directive, by docs directory and name. */
const directiveLinks = new Map<string, Promise<{ file: string; heading: string; page: string } | undefined>>()

function directiveLink(cwd: string | undefined, name: string) {
  const key = `${cwd}\0${name.toLowerCase()}`
  let link = directiveLinks.get(key)
  if (!link) {
    link = (async () => {
      // The directive reference first (its headings, then its text), the
      // Katana page next (older versions have no reference), else the
      // best match of a search.
      const ref = await docsJSON<Page>(['basics/katana-directives'], cwd).catch(() => undefined)
      for (const n of directiveCandidates(name)) {
        const at = ref && (findHeading(ref.markdown, n) ?? findDirective(ref.markdown, n))
        if (ref && at) return { file: ref.file, heading: at.heading, page: ref.title }
      }
      const views = await docsJSON<Page>(['basics/views'], cwd).catch(() => undefined)
      for (const n of directiveCandidates(name)) {
        const at = views && findDirective(views.markdown, n)
        if (views && at) return { file: views.file, heading: at.heading, page: views.title }
      }
      const found = await docsJSON<{ results: SearchResult[] }>(['--search', `@${name}`], cwd).catch(() => undefined)
      const top = found?.results[0]
      if (!top) return undefined
      const p = await docsJSON<Page>([top.name], cwd).catch(() => undefined)
      const hit = p && findDirective(p.markdown, name)
      return hit ? { file: top.file, heading: hit.heading, page: top.title } : undefined
    })()
    directiveLinks.set(key, link)
    // A failure (no golara yet) is not remembered.
    link.then((l) => l ?? directiveLinks.delete(key), () => directiveLinks.delete(key))
  }
  return link
}

/** The hover of @directive: a link to where the docs explain it. */
const hover: vscode.HoverProvider = {
  async provideHover(doc, pos) {
    const range = doc.getWordRangeAtPosition(pos, /@[A-Za-z]+/)
    if (!range) return undefined
    const text = doc.getText(range)
    if (range.start.character > 0 && /[\w@]/.test(doc.lineAt(range.start.line).text[range.start.character - 1])) return undefined
    const link = await directiveLink(await docsDir(doc.uri.fsPath), text.slice(1))
    if (!link) return undefined
    const args = encodeURIComponent(JSON.stringify([{ file: link.file, heading: link.heading }]))
    const md = new vscode.MarkdownString(`[$(book) Read the docs: ${link.page}${link.heading && link.heading !== link.page ? ` › ${link.heading}` : ''}](command:golara.openDocs?${args})`, true)
    md.isTrusted = { enabledCommands: ['golara.openDocs'] }
    return new vscode.Hover(md, range)
  },
}

export function registerDocs(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('golara.searchDocs', (q?: string) => searchDocs(q)),
    vscode.commands.registerCommand('golara.openDocs', openDocs),
    vscode.languages.registerHoverProvider({ scheme: 'file', language: 'katana' }, hover),
    // Another version of the framework may have other docs.
    vscode.workspace.onDidSaveTextDocument((d) => {
      if (d.fileName.endsWith('go.mod')) directiveLinks.clear()
    }),
  )
}

export const forTests = { directiveLink, docsDir }
