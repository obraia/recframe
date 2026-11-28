import { ipcRenderer } from 'electron'
import type { InputEvent } from '../shared/types'

/**
 * Runs in the recorded page (isolated from its scripts): reports where the pointer is and what the
 * user clicks, scrolls and types, so the editor can draw a cursor and click effects over the video.
 * Coordinates are fractions of the layout viewport; times are the wall clock in ms.
 */

const now = () => performance.timeOrigin + performance.now()
const send = (e: InputEvent) => ipcRenderer.send('page:input', e)
const nx = (x: number) => x / Math.max(1, window.innerWidth)
const ny = (y: number) => y / Math.max(1, window.innerHeight)

// --- The pointer the page asks for ----------------------------------------------------------------
// While recording, the main process hides the system pointer with a user stylesheet that skips
// `html[data-wr-peek]`: setting that attribute for an instant reveals the page's own `cursor`, read
// and put back within the same task (nothing is painted in between).

const PEEK = 'data-wr-peek'
let recording = false
let lastKind = ''
let lastTarget: Element | null = null
let lastSample = 0
/** Pointers come back to the page's own choice this often even on the same element (ms). */
const RESAMPLE_MS = 100

ipcRenderer.on('page:recording', (_e, on: boolean) => {
  recording = on
  lastKind = ''
  lastTarget = null
})

const EDITABLE_INPUTS = /^(text|search|email|url|tel|password|number|)$/

function isEditable(el: Element): boolean {
  if (el instanceof HTMLTextAreaElement) return !el.disabled
  if (el instanceof HTMLInputElement) return EDITABLE_INPUTS.test(el.type) && !el.disabled
  return el instanceof HTMLElement && el.isContentEditable
}

/** `auto` is an I-beam over editable fields and selectable text, an arrow elsewhere. */
function autoKind(el: Element, x: number, y: number): string {
  if (isEditable(el)) return 'text'
  if (el.closest('a[href], button, select, label')) return 'default'
  const range = document.caretRangeFromPoint?.(x, y)
  const node = range?.startContainer
  if (!range || !node || node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) return 'default'
  const parent = node.parentElement
  if (!parent || getComputedStyle(parent).userSelect === 'none') return 'default'
  // On the glyphs, not just the nearest text.
  const r = document.createRange()
  const at = Math.min(range.startOffset, Math.max(0, (node.textContent?.length ?? 1) - 1))
  r.setStart(node, at)
  r.setEnd(node, Math.min(node.textContent?.length ?? 0, at + 1))
  for (const b of r.getClientRects()) if (x >= b.left - 2 && x <= b.right + 2 && y >= b.top && y <= b.bottom) return 'text'
  return 'default'
}

function pointerKind(el: Element, x: number, y: number): string {
  const html = document.documentElement
  html.setAttribute(PEEK, '')
  let css: string
  try {
    css = getComputedStyle(el).cursor
  } finally {
    html.removeAttribute(PEEK)
  }
  // `url(...) 4 4, pointer` → the keyword it falls back to.
  const kind = css.split(',').pop()?.trim().split(/\s+/)[0] ?? 'auto'
  return kind === 'auto' || kind.startsWith('url(') ? autoKind(el, x, y) : kind
}

function sampleKind(e: PointerEvent, force: boolean) {
  if (!recording) return
  const el = e.target instanceof Element ? e.target : null
  if (!el) return
  const t = now()
  if (!force && el === lastTarget && t - lastSample < RESAMPLE_MS) return
  lastTarget = el
  lastSample = t
  const kind = pointerKind(el, e.clientX, e.clientY)
  if (kind === lastKind) return
  lastKind = kind
  send({ t, type: 'cursor', kind })
}

let pending: PointerEvent | null = null
let lastMove = 0
// Moves are sent at most once per animation frame (the latest position wins).
function flushMove() {
  const e = pending
  pending = null
  if (!e) return
  lastMove = now()
  send({ t: lastMove, type: 'move', x: nx(e.clientX), y: ny(e.clientY) })
  sampleKind(e, false)
}

const opts = { capture: true, passive: true } as const

window.addEventListener(
  'pointermove',
  (e) => {
    if (!e.isPrimary) return
    const first = !pending
    pending = e
    if (first) requestAnimationFrame(flushMove)
  },
  opts,
)

for (const type of ['pointerdown', 'pointerup'] as const) {
  window.addEventListener(
    type,
    (e) => {
      if (!e.isPrimary) return
      flushMove()
      send({ t: now(), type: type === 'pointerdown' ? 'down' : 'up', x: nx(e.clientX), y: ny(e.clientY), button: e.button, touch: e.pointerType === 'touch' })
      // Pages often switch the pointer on press (grab → grabbing): look again once they reacted.
      setTimeout(() => sampleKind(e, true), 0)
    },
    opts,
  )
}

let wheel: { dx: number; dy: number; x: number; y: number } | null = null
window.addEventListener(
  'wheel',
  (e) => {
    const first = !wheel
    wheel = { dx: (wheel?.dx ?? 0) + e.deltaX, dy: (wheel?.dy ?? 0) + e.deltaY, x: nx(e.clientX), y: ny(e.clientY) }
    if (first)
      requestAnimationFrame(() => {
        if (wheel) send({ t: now(), type: 'wheel', ...wheel })
        wheel = null
      })
  },
  opts,
)

/** Fields whose keys must never be stored. */
function isSecret(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLInputElement)) return false
  return el.type === 'password' || /cc-|card|cvc|cvv|pin|otp|one-time/i.test(`${el.autocomplete} ${el.name} ${el.id}`)
}

window.addEventListener(
  'keydown',
  (e) => {
    if (e.repeat) return
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta'].filter((m): m is string => !!m)
    const masked = isSecret(e.target)
    send({ t: now(), type: 'key', key: masked ? '•' : e.key, code: masked ? '' : e.code, mods, masked })
  },
  opts,
)
