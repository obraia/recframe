import { ALL_FORMATS, CanvasSink, Input, UrlSource } from 'mediabunny'
import { useEffect, useState } from 'react'

/** Height of each frame of a strip (pixels). */
const TILE_H = 72

const strips = new Map<string, Promise<string | null>>()

/**
 * `frames` evenly spaced frames of a video side by side in one JPEG (an object URL), decoded in the
 * app (the timeline's thumbnails). Cached per video.
 */
function makeStrip(url: string, duration: number, frames: number, picture: boolean): Promise<string | null> {
  const key = `${url}#${frames}`
  let p = strips.get(key)
  if (!p && picture) {
    // A picture: the same frame all along.
    p = (async () => {
      try {
        const bmp = await createImageBitmap(await (await fetch(url)).blob())
        const w = Math.max(1, Math.round((TILE_H * bmp.width) / Math.max(1, bmp.height)))
        const out = new OffscreenCanvas(w * frames, TILE_H)
        const ctx = out.getContext('2d')
        if (!ctx) return null
        for (let i = 0; i < frames; i++) ctx.drawImage(bmp, i * w, 0, w, TILE_H)
        return URL.createObjectURL(await out.convertToBlob({ type: 'image/jpeg', quality: 0.75 }))
      } catch {
        return null
      }
    })()
    strips.set(key, p)
  }
  if (!p) {
    p = (async () => {
      const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS })
      try {
        const track = await input.getPrimaryVideoTrack()
        if (!track) return null
        const w = Math.max(1, Math.round((TILE_H * track.displayWidth) / Math.max(1, track.displayHeight)))
        const out = new OffscreenCanvas(w * frames, TILE_H)
        const ctx = out.getContext('2d')
        if (!ctx) return null
        const sink = new CanvasSink(track, { width: w, height: TILE_H, fit: 'cover', poolSize: 2 })
        const times = Array.from({ length: frames }, (_, i) => ((i + 0.5) / frames) * duration)
        let i = 0
        for await (const frame of sink.canvasesAtTimestamps(times)) {
          if (frame) ctx.drawImage(frame.canvas, i * w, 0)
          i++
        }
        return URL.createObjectURL(await out.convertToBlob({ type: 'image/jpeg', quality: 0.75 }))
      } catch {
        return null
      } finally {
        input.dispose()
      }
    })()
    strips.set(key, p)
  }
  return p
}

export function useFilmstrip(url: string | null, duration: number, frames: number, picture = false): string | null {
  const [strip, setStrip] = useState<string | null>(null)
  useEffect(() => {
    if (!url || duration <= 0) return
    let alive = true
    void makeStrip(url, duration, frames, picture).then((s) => alive && setStrip(s))
    return () => {
      alive = false
    }
  }, [url, duration, frames, picture])
  return url ? strip : null
}
