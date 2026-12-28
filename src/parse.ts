// Parsing golara's output: no vscode here, so node --test can load it.
import path from 'node:path'

/** A make: command, from golara --help. */
export interface MakeCommand {
  name: string
  description: string
}

/** An option of a command, from golara <command> --help. */
export interface Option {
  short?: string
  long: string
  value?: string // the value's name for --type[=TYPE]
  description: string
}

/** What a command's --help says: whether it takes a name, and its options. */
export interface Usage {
  takesName: boolean
  nameHelp: string
  options: Option[]
}

// Options every command has, or that mean nothing in Go.
const commonOptions = new Set(['help', 'quiet', 'version', 'ansi', 'no-ansi', 'no-interaction', 'env', 'verbose', 'realpath'])

/** Reads the Usage, Arguments and Options of golara <command> --help. */
export function parseUsage(help: string): Usage {
  const lines = help.split(/\r?\n/)
  const usage: Usage = { takesName: false, nameHelp: '', options: [] }
  let section = ''
  for (const line of lines) {
    if (/^\S.*:\s*$/.test(line)) {
      section = line.trim().replace(/:$/, '')
      continue
    }
    if (section === 'Usage' && /<name>/.test(line)) usage.takesName = true
    if (section === 'Arguments') {
      const m = /^\s+name\s+(.*)$/.exec(line)
      if (m) usage.nameHelp = m[1].trim()
    }
    if (section === 'Options') {
      const m = /^\s+(?:-(\w),\s+)?--([\w-]+)(?:\[=(\w+)\])?\s{2,}(.*)$/.exec(line)
      if (!m || commonOptions.has(m[2]) || /Go has one test runner/.test(m[4])) continue
      usage.options.push({ short: m[1], long: m[2], value: m[3], description: m[4].trim() })
    }
  }
  return usage
}

/** The make: commands golara has, from its --help. */
export function parseMakeCommands(help: string): MakeCommand[] {
  const out: MakeCommand[] = []
  for (const m of help.matchAll(/^\s+(make:[\w-]+)\s+(.+)$/gm)) out.push({ name: m[1], description: m[2].trim() })
  return out
}

/** The files a make: command reports: "Model [app/models/tag.go] created successfully." */
export function createdFiles(out: string, cwd: string): string[] {
  const files: string[] = []
  for (const m of out.matchAll(/\[([^\]\r\n]+)\]\s+created successfully/g)) {
    files.push(path.isAbsolute(m[1]) ? m[1] : path.join(cwd, m[1]))
  }
  return files
}

/** The group of a route: /ideas/{idea} → /ideas; / → /. */
export function groupOf(uri: string): string {
  const seg = uri.split('/').filter(Boolean)[0]
  return seg && !seg.startsWith('{') ? `/${seg}` : '/'
}

/** Whether file lies inside dir. */
export function isInside(file: string, dir: string): boolean {
  const fold = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p)
  const rel = path.relative(fold(dir), fold(file))
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

/** Whether two paths name the same file; Windows paths ignore case. */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))
  return norm(a) === norm(b)
}

/** The id VS Code's Markdown preview (and GitHub) gives a heading: "5. The routes" → 5-the-routes. */
export function headingSlug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

/**
 * Where a page first mentions @name, outside code blocks first: the
 * heading of that section and the line (from 1). Directive names are
 * matched whole and ignoring case.
 */
export function findDirective(markdown: string, name: string): { heading: string; line: number } | undefined {
  const re = new RegExp(`@${name.replace(/[^\w]/g, '')}(?![\\w])`, 'i')
  let heading = ''
  let fence = false
  let inCode: { heading: string; line: number } | undefined
  const lines = markdown.split(/\r?\n/)
  for (const [i, l] of lines.entries()) {
    if (/^\s*```/.test(l)) {
      fence = !fence
      continue
    }
    if (!fence && /^#{1,6}\s/.test(l)) heading = l.replace(/^#+\s*/, '').trim()
    if (!re.test(l)) continue
    if (!fence) return { heading, line: i + 1 }
    inCode ??= { heading, line: i + 1 }
  }
  return inCode
}

/** The first heading that names a directive (### @push and @prepend), outside code. */
export function findHeading(markdown: string, name: string): { heading: string; line: number } | undefined {
  const re = new RegExp(`@${name.replace(/[^\w]/g, '')}(?![\\w])`, 'i')
  let fence = false
  for (const [i, l] of markdown.split(/\r?\n/).entries()) {
    if (/^\s*```/.test(l)) fence = !fence
    else if (!fence && /^#{1,6}\s/.test(l) && re.test(l)) return { heading: l.replace(/^#+\s*/, '').trim(), line: i + 1 }
  }
  return undefined
}

/** The names to look up for a directive: itself, then its opener (@endcan, @elsecan → can). */
export function directiveCandidates(name: string): string[] {
  const out = [name]
  const base = name.replace(/^(end|else)/i, '')
  if (base && base !== name) out.push(base.charAt(0).toLowerCase() + base.slice(1))
  return out
}

/**
 * Whether a compose file is golara dock's: written by golara dock:install,
 * whose app service builds ./docker/dev.
 */
export function isDockCompose(text: string): boolean {
  return /golara dock:install/.test(text) || /^\s*context:\s*\.\/docker\/dev\s*$/m.test(text)
}

/** The application's port on the host in golara dock: APP_PORT in .env, else 8000. */
export function dockAppPort(env: string): number {
  const m = /^\s*APP_PORT\s*=\s*["']?(\d+)/m.exec(env)
  const port = m ? Number(m[1]) : 8000
  return port > 0 && port < 65536 ? port : 8000
}

/** The service names golara dock ps --services prints, one a line. */
export function serviceNames(out: string): string[] {
  return out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
}

/**
 * The marker a golara gen command that works on one package looks for, or
 * undefined for the commands that find their own folder (views, events,
 * policies, schemas).
 */
export function genMarker(what: string): RegExp | undefined {
  switch (what) {
    case 'models':
      return /^\s*\/\/golara:model\b/m
    case 'di':
      return /^\s*\/\/golara:(inject|bind|singleton|scoped)\b/m
    case 'rules':
      return /`[^`]*\b(validate|each):"/
  }
  return undefined
}
