import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { AppCommand, BrowserState, InputEvent, RecorderApi } from '../shared/types'

function listen<T>(channel: string, cb: (value: T) => void): () => void {
  const fn = (_e: IpcRendererEvent, value: T) => cb(value)
  ipcRenderer.on(channel, fn)
  return () => ipcRenderer.off(channel, fn)
}

const forced = process.argv.find((a) => a.startsWith('--recframe-locale='))?.split('=')[1]

const api: RecorderApi = {
  platform: process.platform,
  forcedLocale: forced === 'en' || forced === 'es' || forced === 'pt-BR' ? forced : null,
  setLocale: (locale) => ipcRenderer.send('app:locale', locale),
  browser: {
    navigate: (url) => ipcRenderer.invoke('browser:navigate', url),
    back: () => ipcRenderer.send('browser:back'),
    forward: () => ipcRenderer.send('browser:forward'),
    reload: () => ipcRenderer.send('browser:reload'),
    stop: () => ipcRenderer.send('browser:stop'),
    devtools: () => ipcRenderer.send('browser:devtools'),
    layout: (area, preset) => ipcRenderer.invoke('browser:layout', area, preset),
    setVisible: (visible) => ipcRenderer.send('browser:visible', visible),
    focus: () => ipcRenderer.send('browser:focus'),
    lock: (locked) => ipcRenderer.send('browser:lock', locked),
    setTouchInput: (on) => ipcRenderer.send('browser:touchInput', on),
    onState: (cb) => {
      void ipcRenderer.invoke('browser:state').then((s: BrowserState | undefined) => s && cb(s))
      return listen<BrowserState>('browser:state', cb)
    },
    onInput: (cb) => listen<InputEvent>('browser:input', cb),
  },
  takes: {
    begin: () => ipcRenderer.invoke('takes:begin'),
    openVideo: (id) => ipcRenderer.invoke('takes:openVideo', id),
    removeRaw: (id) => ipcRenderer.invoke('takes:removeRaw', id),
    finish: (id, meta, events, poster) => ipcRenderer.invoke('takes:finish', id, meta, events, poster),
    discard: (id) => ipcRenderer.invoke('takes:discard', id),
    list: () => ipcRenderer.invoke('takes:list'),
    rename: (id, name) => ipcRenderer.invoke('takes:rename', id, name),
    remove: (id) => ipcRenderer.invoke('takes:remove', id),
    reveal: (id) => ipcRenderer.send('takes:reveal', id),
    events: (id) => ipcRenderer.invoke('takes:events', id),
  },
  file: {
    write: (file, position, data) => ipcRenderer.invoke('file:write', file, position, data),
    close: (file) => ipcRenderer.invoke('file:close', file),
    abort: (file) => ipcRenderer.invoke('file:abort', file),
    saveDialog: (name, filters) => ipcRenderer.invoke('file:saveDialog', name, filters),
    reveal: (path) => ipcRenderer.send('file:reveal', path),
  },
  imports: {
    list: () => ipcRenderer.invoke('imports:list'),
    pick: () => ipcRenderer.invoke('imports:pick'),
    addFiles: (files) => ipcRenderer.invoke('imports:add', files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
    setMeta: (id, meta) => ipcRenderer.invoke('imports:setMeta', id, meta),
    forget: (id) => ipcRenderer.invoke('imports:forget', id),
    reveal: (path) => ipcRenderer.send('file:reveal', path),
  },
  projects: {
    list: () => ipcRenderer.invoke('projects:list'),
    get: (id) => ipcRenderer.invoke('projects:get', id),
    save: (project) => ipcRenderer.invoke('projects:save', project),
    rename: (id, name) => ipcRenderer.invoke('projects:rename', id, name),
    remove: (id) => ipcRenderer.invoke('projects:remove', id),
  },
  cursors: {
    get: (kinds) => ipcRenderer.invoke('cursors:get', kinds),
  },
  onCommand: (cb) => listen<AppCommand>('app:command', cb),
}

contextBridge.exposeInMainWorld('recorder', api)
