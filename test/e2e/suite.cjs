// Runs inside VS Code: the extension talks to golara lsp for real.
const assert = require('node:assert/strict')
const path = require('node:path')
const Mocha = require('mocha')
const vscode = require('vscode')

const views = process.env.GOLARA_E2E_VIEWS

async function until(what, fn, ms = 20000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    try {
      const v = await fn()
      if (v) return v
    } catch (e) {
      last = e
    }
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`timed out waiting for ${what}${last ? ': ' + last.message : ''}`)
}

async function open(rel) {
  const doc = await vscode.workspace.openTextDocument(path.join(views, rel))
  const editor = await vscode.window.showTextDocument(doc)
  return { doc, editor }
}

function tests() {
  suite('golara', function () {
    this.timeout(60000)

    test('a template is Katana', async () => {
      const { doc } = await open('ideas/index.katana.html')
      assert.equal(doc.languageId, 'katana')
      const ext = vscode.extensions.getExtension('samehelhawary.golara')
      await until('the extension to activate', () => ext.isActive)
    })

    test('components complete after <x-', async () => {
      const { doc, editor } = await open('ideas/index.katana.html')
      const end = doc.lineAt(doc.lineCount - 1).range.end
      await editor.edit((e) => e.insert(end, '\n<x-id'))
      const at = doc.lineAt(doc.lineCount - 1).range.end
      const list = await until('component completion', async () => {
        const l = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', doc.uri, at)
        return l.items.some((i) => (i.label.label ?? i.label) === 'idea.card') && l
      })
      assert.ok(list.items.some((i) => (i.label.label ?? i.label) === 'idea.modal'))
      await vscode.commands.executeCommand('workbench.action.files.revert')
    })

    test('errors show while typing and go when fixed', async () => {
      const { doc, editor } = await open('welcome.katana.html')
      await editor.edit((e) => e.insert(new vscode.Position(0, 0), '@if(broken\n'))
      const diags = await until('a katana diagnostic', () => {
        const d = vscode.languages.getDiagnostics(doc.uri).filter((x) => x.source === 'katana')
        return d.length > 0 && d
      })
      assert.equal(diags[0].range.start.line, 0)
      assert.match(diags[0].message, /not closed/)
      await editor.edit((e) => e.delete(new vscode.Range(0, 0, 1, 0)))
      await until('the diagnostic to go', () => vscode.languages.getDiagnostics(doc.uri).filter((x) => x.source === 'katana').length === 0)
      await vscode.commands.executeCommand('workbench.action.files.revert')
    })

    test('go to definition of a component', async () => {
      const { doc } = await open('ideas/index.katana.html')
      const line = [...Array(doc.lineCount).keys()].find((i) => doc.lineAt(i).text.includes('<x-idea.card'))
      const col = doc.lineAt(line).text.indexOf('<x-idea.card') + 5
      const locs = await until('a definition', async () => {
        const l = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', doc.uri, new vscode.Position(line, col))
        return l.length > 0 && l
      })
      const target = (locs[0].targetUri ?? locs[0].uri).fsPath
      assert.ok(target.endsWith(path.join('components', 'idea', 'card.katana.html')), target)
    })

    test('open generated Go', async () => {
      await open('ideas/index.katana.html')
      await vscode.commands.executeCommand('golara.openGeneratedGo')
      await until('the generated file', () => vscode.window.activeTextEditor?.document.fileName.endsWith('zz_ideas_index.katana.go'))
    })

    test('hover explains a directive', async () => {
      const { doc } = await open('ideas/index.katana.html')
      const line = [...Array(doc.lineCount).keys()].find((i) => doc.lineAt(i).text.includes('@foreach'))
      const col = doc.lineAt(line).text.indexOf('@foreach') + 2
      const hovers = await until('a hover', async () => {
        const h = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, new vscode.Position(line, col))
        return h.length > 0 && h
      })
      const text = hovers.flatMap((h) => h.contents.map((c) => c.value ?? String(c))).join('\n')
      assert.match(text, /\*\*@foreach\*\*/)
    })
  })
}

exports.run = function () {
  const mocha = new Mocha({ ui: 'tdd', color: false, timeout: 60000 })
  mocha.suite.emit('pre-require', global, 'suite', mocha)
  tests()
  return new Promise((resolve, reject) => mocha.run((failures) => (failures ? reject(new Error(`${failures} failed`)) : resolve())))
}
