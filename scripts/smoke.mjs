// End-to-end check: records the demo page with clicks, checks the take, opens it in the editor and
// exports it. Runs against the built app (`npm run smoke`), with its own profile and takes folder.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { _electron as electron } from 'playwright-core'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'recframe-smoke-'))
const takesDir = path.join(work, 'takes')
const exported = path.join(work, 'export.mp4')
const preset = process.env.PRESET ?? 'Full HD'
const log = (...a) => console.log('•', ...a)

/**
 * Buttons inside window-dragging areas (the macOS title bar) must opt out, or real clicks move the
 * window instead (Playwright's clicks skip that check, so it is checked here). Also the header sizes.
 */
async function checkHeaders(ui, where) {
  const r = await ui.evaluate(() => {
    const region = (el) => getComputedStyle(el).getPropertyValue('app-region') || getComputedStyle(el).getPropertyValue('-webkit-app-region')
    const bad = []
    const sizes = []
    for (const area of document.querySelectorAll('*')) {
      if (region(area) !== 'drag') continue
      const h = area.getBoundingClientRect().height
      for (const b of area.querySelectorAll('button, input, a')) {
        if (region(b) !== 'no-drag') bad.push(b.getAttribute('aria-label') || b.textContent.trim() || b.tagName)
        const bh = b.getBoundingClientRect().height
        if (bh > 0) sizes.push(`${b.getAttribute('aria-label') || b.textContent.trim()}:${Math.round(bh)}/${Math.round(h)}`)
      }
    }
    return { bad: [...new Set(bad)], sizes: [...new Set(sizes)] }
  })
  log(`header ${where}`, r.sizes.join(' '))
  if (r.bad.length) throw new Error(`buttons in a window-drag area of ${where} that do not take clicks: ${r.bad.join(', ')}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const app = await electron.launch({
  args: [root],
  env: {
    ...process.env,
    RECFRAME_USER_DATA: path.join(work, 'profile'),
    RECFRAME_TAKES_DIR: takesDir,
    RECFRAME_START_URL: pathToFileURL(path.join(root, 'scripts/fixtures/demo.html')).href,
    // The checks below look for the Portuguese labels.
    RECFRAME_LOCALE: 'pt-BR',
  },
})
try {
  // Two web contents: the app's own window (index.html) and the recorded page.
  let ui = null
  for (let i = 0; i < 100 && !ui; i++) {
    ui = app.windows().find((w) => /index\.html$|localhost:\d+\/?$/.test(w.url())) ?? null
    if (!ui) await sleep(100)
  }
  if (!ui) throw new Error('app window not found: ' + app.windows().map((w) => w.url()).join(', '))
  ui.on('console', (m) => (m.type() === 'error' || m.text().startsWith('[recorder]')) && console.log('  [ui]', m.text()))
  await ui.getByRole('button', { name: 'Gravar' }).waitFor()
  await checkHeaders(ui, 'browser')
  await ui.getByRole('button', { name: preset, exact: false }).first().click()
  await ui.getByRole('button', { name: 'Não' }).click()
  await sleep(1500)

  // The recorded page is another web contents in the same app.
  const page = app.windows().find((w) => w.url().endsWith('demo.html'))
  if (!page) throw new Error('page view not found: ' + app.windows().map((w) => w.url()).join(', '))
  const info = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, touch: navigator.maxTouchPoints, ua: navigator.userAgent }))
  log('page', JSON.stringify(info))

  // The page is shown scaled down: input sent through the DevTools protocol lands in view pixels.
  const k = await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].contentView.children[0].getBounds().width / w, info.w)
  log('view scale', k.toFixed(3))
  const center = async (sel) => {
    const b = await page.locator(sel).boundingBox()
    return { x: (b.x + b.width / 2) * k, y: (b.y + b.height / 2) * k }
  }
  // With touch emulation the page takes touches (mouse input is turned into touch and never acked).
  // Mouse input (as the app uses by default); TOUCH=1 sends real touch events instead.
  const cdp = process.env.TOUCH ? await page.context().newCDPSession(page) : null
  log('pointer type on press', await (async () => {
    const at = await center('#count')
    const p = page.evaluate(() => new Promise((r) => addEventListener('pointerdown', (e) => r(e.pointerType), { once: true })))
    await page.mouse.click(at.x, at.y)
    return p
  })())
  const tap = async (x, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await sleep(80)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await ui.getByRole('button', { name: 'Gravar' }).click()
  await sleep(800)
  const pointerState = async () => {
    const ov = await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((w) => !w.getParentWindow())
      const o = BrowserWindow.getAllWindows().find((w) => w.getParentWindow())
      return { content: main.getContentBounds(), overlay: o?.isVisible() ? o.getBounds() : null }
    })
    const appCursor = await ui.evaluate(() => getComputedStyle(document.querySelector('aside') ?? document.body).cursor)
    const covers = !!ov.overlay && JSON.stringify(ov.overlay) === JSON.stringify(ov.content)
    return `app cursor ${appCursor}, overlay ${ov.overlay ? (covers ? 'covers the window' : JSON.stringify(ov.overlay)) : 'hidden'}`
  }
  log('while recording:', await pointerState())
  const btn = await center('#b')
  for (let i = 0; i < 3; i++) {
    if (cdp) {
      await tap(btn.x, btn.y)
    } else {
      await page.mouse.move((100 + i * 200) * k, 500 * k, { steps: 15 })
      await sleep(150)
      await page.mouse.move(btn.x, btn.y, { steps: 20 })
      await page.mouse.down()
      await sleep(80)
      await page.mouse.up()
    }
    await sleep(500)
  }
  log('button count', await page.locator('#count').textContent())
  // Pointer kinds: hover each element (and drag on the canvas: grab → grabbing).
  if (!cdp) {
    const overlayKind = () =>
      app.evaluate(({ BrowserWindow }) => {
        const ov = BrowserWindow.getAllWindows().find((w) => w.getParentWindow())
        return ov?.webContents.executeJavaScript('(() => { const s = document.getElementById("p").style; return s.width + "x" + s.height + " " + (s.backgroundImage ? s.backgroundImage.slice(5, 27) : "-") })()')
      })
    for (const sel of ['#lnk', '#txt', '#na', '#rs', '#wt', 'canvas']) {
      const at = await center(sel)
      await page.mouse.move(at.x, at.y, { steps: 6 })
      await sleep(350)
      log(`  hover ${sel}`, '→ overlay', await overlayKind())
      if (process.env.OVERLAY_SHOTS && (sel === '#lnk' || sel === '#wt')) {
        // The real pointer is elsewhere: put the picture where this hover is, then capture it.
        const png = await app.evaluate(async ({ BrowserWindow }, p) => {
          const ov = BrowserWindow.getAllWindows().find((w) => w.getParentWindow())
          ov.webContents.send('overlay:pointer', Math.round(p.x), Math.round(p.y))
          await new Promise((r) => setTimeout(r, 150))
          return (await ov.webContents.capturePage({ x: Math.round(p.x) - 30, y: Math.round(p.y) - 30, width: 70, height: 70 })).toPNG().toString('base64')
        }, at)
        fs.writeFileSync(path.join(work, `overlay-${sel.slice(1)}.png`), Buffer.from(png, 'base64'))
      }
    }
    await page.mouse.down()
    await sleep(350)
    log('  drag canvas → overlay', await overlayKind())
    await page.mouse.move((await center('canvas')).x + 40, (await center('canvas')).y, { steps: 5 })
    await page.mouse.up()
    await sleep(300)
  }
  const pw = await center('#pw')
  if (cdp) await tap(pw.x, pw.y)
  else await page.mouse.click(pw.x, pw.y)
  await page.keyboard.type('segredo', { delay: 40 })
  await sleep(600)
  await ui.getByRole('button', { name: /Parar/ }).click()
  await ui.getByText(/Gravação salva/).waitFor({ timeout: 30_000 })
  log('after recording:', await pointerState())

  const [take] = fs.readdirSync(takesDir)
  const dir = path.join(takesDir, take)
  log('take files', fs.readdirSync(dir).join(', '))
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'))
  const events = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8'))
  const probe = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,avg_frame_rate:format=duration', '-of', 'compact', path.join(dir, 'video.mp4')]).toString().trim()
  log('meta', `${meta.width}x${meta.height} ${meta.fps}fps ${meta.duration.toFixed(2)}s audio=${meta.hasAudio}`)
  log('ffprobe', probe.replace(/\n/g, ' | '))
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', '1', '-i', path.join(dir, 'video.mp4'), '-frames:v', '1', path.join(work, 'take.png')])
  const kinds = events.reduce((m, e) => ((m[e.type] = (m[e.type] ?? 0) + 1), m), {})
  log('events', JSON.stringify(kinds), 'keys:', events.filter((e) => e.type === 'key').map((e) => e.key).join(''))
  log('pointer kinds', events.filter((e) => e.type === 'cursor').map((e) => `${e.t.toFixed(2)}:${e.kind}`).join(' '))
  const downs = events.filter((e) => e.type === 'down').map((e) => `${e.t.toFixed(2)}s@${e.x.toFixed(3)},${e.y.toFixed(3)}`)
  log('clicks', downs.join(' '))
  if (events.some((e) => e.type === 'key' && /[a-z]/.test(e.key))) throw new Error('password keys leaked into the log')

  // Editor + export (the save dialog answers by itself).
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
  }, exported)
  await ui.getByRole('button', { name: 'Editar' }).click()
  await ui.getByRole('button', { name: 'Exportar' }).waitFor({ timeout: 20_000 })
  await sleep(1500)
  await checkHeaders(ui, 'editor')

  // Imports: a video with sound, a sound, a picture, and a ProRes video WebCodecs can't decode.
  const media = path.join(work, 'media')
  fs.mkdirSync(media)
  const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a])
  ff('-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(media, 'clipe.mp4'))
  ff('-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:a', 'libmp3lame', path.join(media, 'musica.mp3'))
  ff('-f', 'lavfi', '-i', 'color=c=0xff3366:size=800x600', '-frames:v', '1', path.join(media, 'imagem.png'))
  ff('-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=30:duration=1', '-c:v', 'prores_ks', path.join(media, 'prores.mov'))
  await app.evaluate(({ dialog }, files) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files })
  }, ['clipe.mp4', 'imagem.png', 'musica.mp3', 'prores.mov'].map((f) => path.join(media, f)))
  await ui.getByRole('button', { name: 'Adicionar mídia' }).click()
  await ui.getByRole('button', { name: /Importar arquivos/ }).click()
  await sleep(800)
  await ui.screenshot({ path: path.join(work, 'picker.png') })
  await ui.getByRole('button', { name: /Adicionar \(4\)/ }).click()
  await ui.getByText(/codec de vídeo/).waitFor({ timeout: 15_000 })
  log('import refusal', await ui.getByText(/codec de vídeo/).first().textContent())
  await sleep(1500)
  log('timeline', await ui.evaluate(() => [...document.querySelectorAll('[data-track]')].map((r) => `${r.dataset.kind}:${r.querySelectorAll('[data-clip]').length}`).join(' ')))
  log('imports.json', JSON.stringify(JSON.parse(fs.readFileSync(path.join(work, 'profile', 'imports.json'), 'utf8')).map((m) => [m.name, m.kind, m.meta && `${m.meta.duration.toFixed(1)}s ${m.meta.width}x${m.meta.height} v${+m.meta.hasVideo}a${+m.meta.hasAudio}`])))
  await ui.getByRole('tab', { name: 'Cursor' }).click()
  await sleep(300)
  await ui.screenshot({ path: path.join(work, 'editor.png') })
  // Further in, so the clips scroll under the track controls.
  for (let i = 0; i < 5; i++) await ui.keyboard.press('Shift+ArrowRight')
  await sleep(400)
  await ui.screenshot({ path: path.join(work, 'editor-scrolled.png') })
  await ui.getByRole('button', { name: 'Exportar' }).click()
  await ui.getByRole('button', { name: /Salvar como/ }).click()
  await ui.getByText(/exportado/).waitFor({ timeout: 120_000 })
  const shot = (t, name) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', exported, '-frames:v', '1', '-vf', 'scale=480:-1', path.join(work, name)])
  const takeLen = meta.duration
  shot(takeLen + 1.5, 'imported-video.png')
  shot(takeLen + 3 + 2.5, 'imported-image.png')
  const vol = (a, b) => spawnSync('ffmpeg', ['-v', 'info', '-ss', String(a), '-t', String(b - a), '-i', exported, '-af', 'volumedetect', '-f', 'null', '-']).stderr.toString()
  log('audio 0-3s (recording + mp3)', /mean_volume: ([-\d.]+ dB)/.exec(vol(0.5, 3))?.[1])
  log('audio in imported video', /mean_volume: ([-\d.]+ dB)/.exec(vol(takeLen + 0.5, takeLen + 2.5))?.[1])
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,avg_frame_rate:format=duration', '-of', 'compact', exported]).toString().trim()
  log('export', out.replace(/\n/g, ' | '))
  // A frame right after the first click, to look at the cursor and the ripple.
  const first = events.find((e) => e.type === 'down')
  if (first) execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(first.t + 0.12), '-i', exported, '-frames:v', '1', path.join(work, 'click.png')])
  // Frames while hovering the link, the resize box and the canvas (hand, ↔, grab).
  for (const kind of ['pointer', 'ew-resize', 'progress', 'grab', 'grabbing']) {
    const e = events.find((x) => x.type === 'cursor' && x.kind === kind)
    if (e) execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(e.t + 0.25), '-i', exported, '-frames:v', '1', path.join(work, `kind-${kind}.png`)])
  }

  // Saved project: save, close, reopen from the library, change it, and save on close.
  const trackCounts = () => ui.evaluate(() => [...document.querySelectorAll('[data-track]')].map((r) => `${r.dataset.kind}:${r.querySelectorAll('[data-clip]').length}`).join(' '))
  const before = await trackCounts()
  await ui.getByRole('button', { name: 'Salvar', exact: true }).first().click()
  const naming = ui.getByRole('dialog', { name: 'Salvar projeto' })
  await naming.getByRole('textbox').fill('Projeto smoke')
  await naming.getByRole('button', { name: 'Salvar', exact: true }).click()
  await ui.getByText('Projeto “Projeto smoke” salvo').waitFor({ timeout: 10_000 })
  const projectsDir = path.join(takesDir, 'Projects')
  const [projectName] = fs.readdirSync(projectsDir)
  const readProject = () => JSON.parse(fs.readFileSync(path.join(projectsDir, projectName), 'utf8'))
  log('project file', projectName, JSON.stringify(readProject().media.map((m) => m.name)))
  // Saved and unchanged: closes without asking.
  await ui.keyboard.press('Escape')
  await ui.getByRole('button', { name: 'Exportar' }).waitFor({ state: 'detached', timeout: 5_000 })
  await ui.getByRole('button', { name: /^Gravações/ }).click()
  await ui.getByText('Projeto smoke', { exact: true }).waitFor()
  await ui.getByRole('button', { name: /Abrir o projeto no editor/ }).click()
  await ui.getByRole('button', { name: 'Exportar' }).waitFor({ timeout: 20_000 })
  await sleep(800)
  const after = await trackCounts()
  log('project reopened', before, '→', after)
  if (before !== after) throw new Error(`reopened project differs: ${before} vs ${after}`)
  await ui.getByRole('button', { name: 'Silenciar trilha' }).first().click()
  await ui.keyboard.press('Escape')
  await ui.getByRole('dialog', { name: 'Salvar antes de fechar?' }).getByRole('button', { name: 'Salvar', exact: true }).click()
  await ui.getByRole('button', { name: 'Exportar' }).waitFor({ state: 'detached', timeout: 10_000 })
  const mutedTracks = readProject().timeline.tracks.filter((t) => t.muted).length
  log('project saved on close, muted tracks:', mutedTracks)
  if (mutedTracks !== 1) throw new Error('the change was not saved on close')
  await ui.screenshot({ path: path.join(work, 'library-projects.png') })

  log('work dir', work)
} catch (e) {
  const ui = app.windows().find((w) => w.url().endsWith('index.html'))
  await ui?.screenshot({ path: path.join(work, 'failure.png') }).catch(() => undefined)
  console.log('• failure screenshot', path.join(work, 'failure.png'))
  throw e
} finally {
  await app.close()
}
