// README screenshots: drives the built app (`pnpm screenshots`) over a mock dashboard
// (fixtures/showcase.html), records a few takes, and saves framed window shots to docs/screenshots.
// Runs with its own profile and takes folder; needs ffmpeg for the mock soundtrack.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.join(root, 'docs/screenshots')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'recframe-shots-'))
const takesDir = path.join(work, 'takes')
const SIZE = { width: 1440, height: 900 }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.log('•', ...a)
fs.mkdirSync(out, { recursive: true })

// The mock app is served over http, as an app under development would be.
const html = fs.readFileSync(path.join(root, 'scripts/fixtures/showcase.html'))
const server = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(html))
await new Promise((resolve) => server.once('error', () => server.listen(0, resolve)).listen(4173, resolve))
const startUrl = `http://localhost:${server.address().port}/`

const app = await electron.launch({
  // The window may sit behind others while this runs: keep it painting anyway.
  args: [root, '--disable-backgrounding-occluded-windows'],
  env: {
    ...process.env,
    RECFRAME_USER_DATA: path.join(work, 'profile'),
    RECFRAME_TAKES_DIR: takesDir,
    RECFRAME_START_URL: startUrl,
    // English UI for the README (the selectors below use the English labels).
    RECFRAME_LOCALE: 'en',
  },
})

/**
 * The app window's content and, when shown, the page view on top of it, framed like a macOS window.
 * The UI is captured through Playwright (a fresh render: `capturePage` can return a frame from before
 * a resize), the page view with `capturePage` (Playwright would capture it at its emulated size).
 */
async function shot(name) {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.invalidate()))
  await sleep(400)
  const uiPng = (await ui.screenshot()).toString('base64')
  const parts = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow())
    const view = win.contentView.children[0]
    const png = async (wc) => (await wc.capturePage()).toPNG().toString('base64')
    const visible = view && view.getVisible() && view.getBounds().width > 0
    return {
      page: visible ? await png(view.webContents) : null,
      bounds: visible ? view.getBounds() : null,
      size: win.getContentSize(),
    }
  })
  parts.ui = uiPng
  const framed = await ui.evaluate(async (p) => {
    const bitmap = async (b64) => createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }))
    const s = 1.5 // output pixels per window point
    const [w, h] = p.size
    const m = 56 // margin around the window, in points
    const r = 12 // window corner radius
    const c = new OffscreenCanvas((w + m * 2) * s, (h + m * 2) * s)
    const g = c.getContext('2d')
    g.scale(s, s)
    const bg = g.createLinearGradient(0, 0, w + m * 2, h + m * 2)
    bg.addColorStop(0, '#2a1020')
    bg.addColorStop(0.5, '#120f24')
    bg.addColorStop(1, '#070812')
    g.fillStyle = bg
    g.fillRect(0, 0, w + m * 2, h + m * 2)
    const glow = g.createRadialGradient(m + w * 0.5, m + h * 0.35, 0, m + w * 0.5, m + h * 0.35, w * 0.7)
    glow.addColorStop(0, 'rgba(255, 40, 40, 0.10)')
    glow.addColorStop(1, 'rgba(255, 40, 40, 0)')
    g.fillStyle = glow
    g.fillRect(0, 0, w + m * 2, h + m * 2)
    const rect = () => {
      g.beginPath()
      g.roundRect(m, m, w, h, r)
    }
    g.save()
    g.shadowColor = 'rgba(0, 0, 0, 0.55)'
    g.shadowBlur = 40
    g.shadowOffsetY = 16
    rect()
    g.fillStyle = '#0b0b0c'
    g.fill()
    g.restore()
    g.save()
    rect()
    g.clip()
    g.drawImage(await bitmap(p.ui), m, m, w, h)
    if (p.page) g.drawImage(await bitmap(p.page), m + p.bounds.x, m + p.bounds.y, p.bounds.width, p.bounds.height)
    // macOS window buttons (trafficLightPosition 14,14).
    ;['#ff5f57', '#febc2e', '#28c840'].forEach((color, i) => {
      g.beginPath()
      g.arc(m + 20 + i * 20, m + 20, 6, 0, Math.PI * 2)
      g.fillStyle = color
      g.fill()
    })
    g.restore()
    rect()
    g.strokeStyle = 'rgba(255, 255, 255, 0.12)'
    g.lineWidth = 1
    g.stroke()
    const blob = await c.convertToBlob({ type: 'image/png' })
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let bin = ''
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(bin)
  }, parts)
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(framed, 'base64'))
  log('shot', name)
}

let ui = null
for (let i = 0; i < 100 && !ui; i++) {
  ui = app.windows().find((w) => /index\.html$|localhost:\d+\/?$/.test(w.url())) ?? null
  if (!ui) await sleep(100)
}
if (!ui) throw new Error('app window not found')
try {
  await app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow())
    win.setContentSize(size.width, size.height)
    win.center()
  }, SIZE)
  await ui.getByRole('button', { name: 'Record', exact: true }).waitFor()
  await ui.getByRole('button', { name: 'Off', exact: true }).click()
  await sleep(1500)
  const page = app.windows().find((w) => w.url() === startUrl)
  if (!page) throw new Error('page view not found')

  /** Page coordinates → the input space of the page view (shown scaled down). */
  const viewScale = async () => {
    const w = await page.evaluate(() => innerWidth)
    return app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows().find((x) => !x.getParentWindow()).contentView.children[0].getBounds().width / w, w)
  }
  const at = async (sel, k) => {
    const b = await page.locator(sel).first().boundingBox()
    return { x: (b.x + b.width / 2) * k, y: (b.y + b.height / 2) * k }
  }
  const clickOn = async (sel, k) => {
    const p = await at(sel, k)
    await page.mouse.move(p.x, p.y, { steps: 25 })
    await sleep(250)
    await page.mouse.down()
    await sleep(90)
    await page.mouse.up()
    await sleep(600)
  }
  const record = async (steps, midShot) => {
    await ui.getByRole('button', { name: 'Record', exact: true }).click()
    await sleep(900)
    const k = await viewScale()
    for (const [i, sel] of steps.entries()) {
      await clickOn(sel, k)
      if (midShot && i === 1) await shot(midShot)
    }
    await sleep(500)
    await ui.getByRole('button', { name: /^Stop ·/ }).click()
    await ui.getByText(/Recording saved/).waitFor({ timeout: 30_000 })
    await ui.getByText(/Recording saved/).waitFor({ state: 'hidden', timeout: 15_000 })
  }
  const preset = async (name) => {
    await ui.getByRole('button', { name, exact: false }).first().click()
    await sleep(1500)
  }

  // Desktop: the browser, then a take (with a shot while recording).
  await page.mouse.move(-10, -10)
  await shot('browser')
  await record(['nav a:nth-of-type(2)', '#range button:nth-child(1)', '#range button:nth-child(3)', 'tr.row:nth-child(2)', 'nav a:nth-of-type(1)', '#new'], 'recording')

  // Phone.
  await preset('Phone 6.1')
  await shot('mobile')
  await record(['#range button:nth-child(1)', '#range button:nth-child(3)', '#new'])

  // A few more formats for the library.
  await preset('Square 1:1')
  await record(['#range button:nth-child(3)', 'tr.row:nth-child(1)', '#new'])
  await preset('Tablet landscape')
  await record(['nav a:nth-of-type(3)', '#range button:nth-child(1)', 'tr.row:nth-child(4)'])
  await preset('Vertical 9:16')
  await record(['#range button:nth-child(1)', '#range button:nth-child(2)', '#new'])

  // Friendly names, newest first in the library.
  const names = ['Vertical story cut', 'Tablet orders review', 'Square teaser', 'Mobile dashboard walkthrough', 'Revenue overview tour']
  await ui.evaluate(async (names) => {
    const list = await window.recorder.takes.list()
    for (const [i, t] of list.entries()) if (names[i]) await window.recorder.takes.rename(t.id, names[i])
  }, names)
  await preset('Full HD')
  await ui.getByRole('button', { name: /^Recordings/ }).click()
  await sleep(300)
  await ui.getByRole('button', { name: 'Browser', exact: true }).click()
  await sleep(300)
  await ui.getByRole('button', { name: /^Recordings/ }).click()
  await sleep(1500)
  await shot('library')

  // Editor: the desktop take with a soundtrack, the playhead right after a click.
  const take = fs.readdirSync(takesDir).sort()[0]
  const { duration } = JSON.parse(fs.readFileSync(path.join(takesDir, take, 'meta.json'), 'utf8'))
  const events = JSON.parse(fs.readFileSync(path.join(takesDir, take, 'events.json'), 'utf8'))
  const click = events.filter((e) => e.type === 'down')[2]
  await ui.locator('article', { hasText: names.at(-1) }).getByTitle('Open in the editor').click()
  await ui.getByRole('button', { name: 'Export', exact: true }).waitFor({ timeout: 20_000 })
  await sleep(1500)
  const music = path.join(work, 'soundtrack.mp3')
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-f', 'lavfi',
    '-i', `aevalsrc='0.3*sin(2*PI*220*t)*(0.55+0.45*sin(2*PI*0.5*t))*exp(-3*mod(t,0.5))+0.2*sin(2*PI*330*t)*exp(-2*mod(t+0.25,1))':s=44100:d=${duration.toFixed(2)}`,
    '-c:a', 'libmp3lame', music,
  ])
  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, [music])
  await ui.getByRole('button', { name: 'Add media' }).click()
  await ui.getByRole('button', { name: /Import files/ }).click()
  await sleep(800)
  await ui.getByRole('button', { name: /Add \(1\)/ }).click()
  await sleep(1500)
  await ui.getByRole('tab', { name: 'Cursor' }).click()
  const timeline = ui.getByRole('group', { name: /^Timeline/ })
  await timeline.focus()
  const t = click.t + 0.12
  for (let i = 0; i < Math.floor(t); i++) await timeline.press('Shift+ArrowRight')
  for (let i = 0; i < Math.round((t % 1) * 30); i++) await timeline.press('ArrowRight')
  await sleep(1200)
  await shot('editor')
} finally {
  await app.close()
  server.close()
  fs.rmSync(work, { recursive: true, force: true })
}
