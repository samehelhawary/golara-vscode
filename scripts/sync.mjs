// npm run sync: reads the directive table from `golara lsp --directives`
// and rebuilds the grammar and the language configuration from it.
// The golara binary is $GOLARA, else .dev/golara(.exe), else golara on PATH.
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { files } from './grammar.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

export function golaraBinary() {
  if (process.env.GOLARA) return process.env.GOLARA
  const dev = path.join(root, '.dev', process.platform === 'win32' ? 'golara.exe' : 'golara')
  return existsSync(dev) ? dev : 'golara'
}

export function directiveTable() {
  const out = execFileSync(golaraBinary(), ['lsp', '--directives'], { encoding: 'utf8' })
  return JSON.stringify(JSON.parse(out), null, 2) + '\n'
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(path.join(root, 'syntaxes/directives.json'), directiveTable())
  console.log('wrote syntaxes/directives.json')
  for (const [name, body] of Object.entries(files())) {
    writeFileSync(path.join(root, name), body)
    console.log('wrote', name)
  }
}
