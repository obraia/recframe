import { ipcRenderer } from 'electron'
import type { CursorAsset } from '../shared/types'

/** Live pointer window: the picture of the page's pointer, where the main process says it is. */

let asset: CursorAsset | null = null
let at: { x: number; y: number } | null = null

function place() {
  const el = document.getElementById('p')
  if (!el) return
  if (!asset || !at) {
    el.style.display = 'none'
    return
  }
  el.style.display = 'block'
  el.style.translate = `${at.x - asset.hotX}px ${at.y - asset.hotY}px`
}

ipcRenderer.on('overlay:pointer', (_e, x: number, y: number) => {
  at = x < 0 ? null : { x, y }
  place()
})

ipcRenderer.on('overlay:kind', (_e, next: CursorAsset | null) => {
  asset = next
  const el = document.getElementById('p')
  if (el && next) {
    const s = el.style
    s.width = `${next.width}px`
    s.height = `${next.height}px`
    s.backgroundImage = `url("${next.url}")`
    s.backgroundSize = `${next.width}px ${next.height * next.frames}px`
    s.backgroundPositionY = '0px'
    if (next.frames > 1) {
      s.setProperty('--end', `${-next.height * next.frames}px`)
      s.animation = `strip ${Math.max(0.1, next.delay * next.frames)}s steps(${next.frames}) infinite`
    } else s.animation = ''
  }
  place()
})

ipcRenderer.on('overlay:pressed', (_e, down: boolean) => document.body?.classList.toggle('down', down))
