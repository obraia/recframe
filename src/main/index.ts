import { existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, screen, session, shell, type MenuItemConstructorOptions } from 'electron'
import type { AppCommand, InputEvent, MediaMeta, Preset, Rect, TakeMeta } from '../shared/types'
import { cursorAssets, warmCursors } from './cursors'
import { forcedLocale, getMainLocale, isUiLocale, setMainLocale, tm } from './i18n'
import { addImports, forgetImport, listImports, pickImports, setImportMeta } from './imports'
import { PageView } from './page'
import { getProject, listProjects, removeProject, renameProject, saveProject } from './projects'
import {
  abortFile,
  beginTake,
  closeFile,
  discardTake,
  finishTake,
  listTakes,
  moveLegacyTakes,
  openForWrite,
  removeTake,
  removeTakeFile,
  renameTake,
  revealTake,
  serveMedia,
  takeEvents,
  takeFilePath,
  writeAt,
} from './takes'

app.setName('RecFrame')
// Tests run with their own profile (settings, cookies) and recordings folder.
if (process.env.RECFRAME_USER_DATA) app.setPath('userData', process.env.RECFRAME_USER_DATA)
else moveLegacy(join(app.getPath('appData'), 'Web Recorder'), app.getPath('userData'))

/** The app was called Web Recorder: its data folder (settings, cookies, imports) moves to the new name once. */
function moveLegacy(from: string, to: string) {
  try {
    if (existsSync(from) && !existsSync(to)) renameSync(from, to)
  } catch (e) {
    console.warn(`could not move ${from} to ${to}:`, e)
  }
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, bypassCSP: true } },
])

let win: BrowserWindow | null = null
let page: PageView | null = null
/** Set by `takes:begin`: the next screen capture request records the page. */
let armed = false

function send(channel: string, ...args: unknown[]) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}

/** App icon (the window icon on Windows and Linux, the Dock icon on macOS when not packaged). */
const icon = join(import.meta.dirname, '../../resources/icon.png')

function createWindow() {
  const area = screen.getPrimaryDisplay().workAreaSize
  win = new BrowserWindow({
    width: Math.min(1600, area.width),
    height: Math.min(1000, area.height),
    minWidth: 900,
    minHeight: 600,
    title: 'RecFrame',
    backgroundColor: '#0b0b0c',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 14, y: 14 },
    icon,
    show: false,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/ui.cjs'),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
      additionalArguments: forcedLocale ? [`--recframe-locale=${forcedLocale}`] : [],
    },
  })
  win.once('ready-to-show', () => win?.show())

  page = new PageView(
    win,
    (s) => send('browser:state', s),
    (e: InputEvent) => send('browser:input', e),
  )

  // The app window asks for a screen capture only to record the page (tab capture: no cursor, no
  // window chrome, rendered at the emulated size).
  win.webContents.session.setDisplayMediaRequestHandler((_req, cb) => {
    if (!armed || !page) {
      cb(null)
      return
    }
    armed = false
    cb({ video: page.wc.mainFrame, audio: page.wc.mainFrame, enableLocalEcho: true })
  })

  // The app's window never leaves its own page (a dropped file would open in it).
  win.webContents.on('will-navigate', (e, url) => {
    if (!process.env.ELECTRON_RENDERER_URL || !url.startsWith(process.env.ELECTRON_RENDERER_URL)) e.preventDefault()
  })

  // External links of the app itself open in the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))

  void page.navigate(process.env.RECFRAME_START_URL ?? 'about:blank')

  win.on('closed', () => {
    win = null
    page = null
  })
}

function command(c: AppCommand) {
  send('app:command', c)
}

function buildMenu() {
  const isMac = process.platform === 'darwin'
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: tm('menu.recording'),
      submenu: [
        { label: tm('menu.toggleRecording'), accelerator: 'CmdOrCtrl+Shift+R', click: () => command('toggle-recording') },
        { label: tm('menu.focusUrl'), accelerator: 'CmdOrCtrl+L', click: () => command('focus-url') },
        { type: 'separator' },
        { label: tm('menu.reload'), accelerator: 'CmdOrCtrl+R', click: () => page?.wc.reload() },
        { label: tm('menu.pageDevtools'), accelerator: 'CmdOrCtrl+Alt+I', click: () => page?.wc.openDevTools({ mode: 'detach' }) },
      ],
    },
    {
      label: tm('menu.view'),
      submenu: [{ role: 'toggleDevTools', label: tm('menu.appDevtools') }, { type: 'separator' }, { role: 'togglefullscreen' }],
    },
    { role: 'windowMenu' },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function registerIpc() {
  // The UI's language (picked by the user or the system's): menus follow it.
  ipcMain.on('app:locale', (_e, locale: unknown) => {
    if (!isUiLocale(locale) || locale === getMainLocale()) return
    setMainLocale(locale)
    buildMenu()
  })
  ipcMain.handle('browser:navigate', (_e, url: string) => page?.navigate(url))
  ipcMain.on('browser:back', () => page?.wc.navigationHistory.goBack())
  ipcMain.on('browser:forward', () => page?.wc.navigationHistory.goForward())
  ipcMain.on('browser:reload', () => page?.wc.reload())
  ipcMain.on('browser:stop', () => page?.wc.stop())
  ipcMain.on('browser:devtools', () => page?.wc.openDevTools({ mode: 'detach' }))
  ipcMain.on('browser:visible', (_e, visible: boolean) => page?.setVisible(visible))
  ipcMain.on('browser:focus', () => page?.wc.focus())
  ipcMain.on('browser:lock', (_e, locked: boolean) => page?.setLocked(locked))
  ipcMain.on('browser:touchInput', (_e, on: boolean) => void page?.setTouchInput(on))
  ipcMain.handle('browser:layout', (_e, area: Rect, preset: Preset) => page?.layout(area, preset))
  ipcMain.handle('browser:state', () => page?.state())

  ipcMain.handle('takes:begin', async () => {
    const { id, rawPath } = await beginTake()
    const file = await openForWrite(rawPath)
    armed = true
    return { id, file }
  })
  ipcMain.handle('takes:finish', (_e, id: string, meta: Omit<TakeMeta, 'id'>, events: InputEvent[], poster: Uint8Array | null) => finishTake(id, meta, events, poster))
  ipcMain.handle('takes:openVideo', (_e, id: string) => openForWrite(takeFilePath(id, 'video.mp4')))
  ipcMain.handle('takes:removeRaw', (_e, id: string) => removeTakeFile(id, 'raw.mp4'))
  ipcMain.handle('takes:discard', (_e, id: string) => {
    armed = false
    return discardTake(id)
  })
  ipcMain.handle('takes:list', () => listTakes())
  ipcMain.handle('takes:rename', (_e, id: string, name: string) => renameTake(id, name))
  ipcMain.handle('takes:remove', (_e, id: string) => removeTake(id))
  ipcMain.on('takes:reveal', (_e, id: string) => revealTake(id))
  ipcMain.handle('takes:events', (_e, id: string) => takeEvents(id))

  ipcMain.handle('file:write', (_e, file: number, position: number, data: Uint8Array) => writeAt(file, position, data))
  ipcMain.handle('file:close', (_e, file: number) => closeFile(file).then(() => undefined))
  ipcMain.handle('file:abort', (_e, file: number) => abortFile(file))
  ipcMain.handle('file:saveDialog', async (_e, defaultName: string, filters: { name: string; extensions: string[] }[]) => {
    if (!win) return { file: null, path: null }
    const r = await dialog.showSaveDialog(win, { defaultPath: join(app.getPath('videos'), defaultName), filters })
    if (r.canceled || !r.filePath) return { file: null, path: null }
    return { file: await openForWrite(r.filePath), path: r.filePath }
  })
  ipcMain.on('file:reveal', (_e, path: string) => shell.showItemInFolder(path))
  ipcMain.handle('imports:list', () => listImports())
  ipcMain.handle('imports:pick', () => pickImports(win))
  ipcMain.handle('imports:add', (_e, paths: string[]) => addImports(paths))
  ipcMain.handle('imports:setMeta', (_e, id: string, meta: MediaMeta) => setImportMeta(id, meta))
  ipcMain.handle('imports:forget', (_e, id: string) => forgetImport(id))
  ipcMain.handle('projects:list', () => listProjects())
  ipcMain.handle('projects:get', (_e, id: string) => getProject(id))
  ipcMain.handle('projects:save', (_e, project: Parameters<typeof saveProject>[0]) => saveProject(project))
  ipcMain.handle('projects:rename', (_e, id: string, name: string) => renameProject(id, name))
  ipcMain.handle('projects:remove', (_e, id: string) => removeProject(id))
  ipcMain.handle('cursors:get', (_e, kinds: string[]) => cursorAssets(kinds))
}

void app.whenReady().then(async () => {
  await moveLegacyTakes()
  session.defaultSession.protocol.handle('media', serveMedia)
  buildMenu()
  registerIpc()
  if (process.platform === 'darwin') app.dock?.setIcon(icon)
  createWindow()
  setTimeout(warmCursors, 1500)
  app.on('activate', () => {
    if (!win) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
