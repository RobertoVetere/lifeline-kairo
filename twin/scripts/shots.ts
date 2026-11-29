// Takes screenshots of the built twin (dist/) at key moments, for review without a headset.
// usage: npm run build && npm run shots -- [out-dir]
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const root = join(import.meta.dirname, '..')
const out = process.argv[2] ?? join(root, 'shots')
mkdirSync(out, { recursive: true })

const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], { cwd: root, stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2500))

const shots: Array<{ name: string; query: string }> = [
  { name: '01-ev-start', query: 'scenario=ev-street&t=12&paused&still' },
  { name: '02-ev-alarm', query: 'scenario=ev-street&t=130&paused&still&select=qnx' },
  { name: '03-ev-crash', query: 'scenario=ev-street&t=905&paused&still&select=infotainment' },
  { name: '04-ev-ecall', query: 'scenario=ev-street&t=640&paused&still&select=climate' },
  { name: '05-garage', query: 'scenario=ice-garage&t=150&paused&still&select=power' },
  { name: '06-low-battery', query: 'scenario=ev-low-battery&t=60&paused&still&select=power' },
  { name: '07-bag', query: 'scenario=bag-on-seat&t=60&paused&still&select=radar' },
  { name: '08-sandbox', query: 'scenario=sandbox&t=200&paused&still&select=qnx' },
  { name: '09-radar-fault', query: 'scenario=radar-fault&t=260&paused&still&select=radar' },
]

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
  page.on('pageerror', (e) => console.error('page error:', e.message))
  for (const s of shots) {
    await page.goto(`http://localhost:4173/?${s.query}`)
    await page.waitForSelector('body[data-ready="1"]', { timeout: 60000, state: 'attached' })
    await page.waitForTimeout(2500)
    await page.screenshot({ path: join(out, `${s.name}.png`) })
    console.log('shot', s.name)
  }
} finally {
  await browser.close()
  server.kill()
}
