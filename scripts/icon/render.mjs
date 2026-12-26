// Draws icon.png (128 px) from icon.html with Chrome: node scripts/icon/render.mjs
// Needs playwright-core; it is not a dependency of the extension:
// NODE_PATH=<a node_modules with playwright-core> node scripts/icon/render.mjs
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require(require.resolve('playwright-core', { paths: (process.env.NODE_PATH || '').split(path.delimiter) }))
const here = path.dirname(fileURLToPath(import.meta.url))
const b = await chromium.launch({ channel: 'chrome' })
const p = await b.newPage({ viewport: { width: 256, height: 256 }, deviceScaleFactor: 0.5 })
await p.goto(pathToFileURL(path.join(here, 'icon.html')).href)
await p.evaluate(() => document.fonts.ready)
await p.screenshot({ path: path.join(here, '..', '..', 'icon.png'), omitBackground: true })
await b.close()
console.log('wrote icon.png')
