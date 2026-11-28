// Copies the recorded QNX sessions (../sessions/*.jsonl) into public/sessions and writes their index.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const from = join(root, '..', 'sessions')
const to = join(root, 'public', 'sessions')
mkdirSync(to, { recursive: true })

const order = ['ev-street', 'ice-garage', 'ev-low-battery', 'carer-returns', 'bag-on-seat']
const files = existsSync(from) ? readdirSync(from).filter((f) => f.endsWith('.jsonl')) : []
const index: Array<{ id: string; title: string; file: string }> = []
for (const f of files) {
  copyFileSync(join(from, f), join(to, f))
  const first = readFileSync(join(from, f), 'utf8').split('\n')[0] ?? '{}'
  const header = JSON.parse(first) as { scenario?: string; title?: string }
  index.push({ id: header.scenario ?? f, title: header.title ?? f, file: f })
}
index.sort((a, b) => (order.indexOf(a.id) + 99) % 99 - (order.indexOf(b.id) + 99) % 99)
writeFileSync(join(to, 'index.json'), JSON.stringify(index, null, 2) + '\n')
console.log(`sessions: ${index.map((s) => s.id).join(', ')}`)
