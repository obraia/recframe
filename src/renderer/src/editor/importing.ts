import { ALL_FORMATS, Input, UrlSource } from 'mediabunny'
import type { ImportedMedia, MediaMeta } from '@shared/types'
import { t } from '@/i18n'
import { sourceOf, type Source } from './model'
import { mediaOfImport } from './types'

/**
 * Imported files: what they hold (duration, size, picture and/or sound) is probed once with
 * Mediabunny (pictures by decoding them) and kept with the import. A file whose codec the app can't
 * decode is refused here, with a clear reason, instead of failing in the preview or the export.
 */

export class ImportError extends Error {}

async function probe(m: ImportedMedia): Promise<MediaMeta> {
  if (m.kind === 'image') {
    const bmp = await createImageBitmap(await (await fetch(m.url)).blob()).catch(() => {
      throw new ImportError(t('media.badImage', { name: m.name }))
    })
    const meta = { duration: 0, width: bmp.width, height: bmp.height, hasVideo: true, hasAudio: false }
    bmp.close()
    return meta
  }
  const input = new Input({ source: new UrlSource(m.url), formats: ALL_FORMATS })
  try {
    const [video, audio] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()])
    const canVideo = video ? await video.canDecode() : false
    const canAudio = audio ? await audio.canDecode() : false
    if (m.kind === 'video' && !canVideo) {
      throw new ImportError(video ? t('media.badVideoCodec', { name: m.name, codec: video.codec ?? t('media.unknownCodec') }) : t('media.noVideoTrack', { name: m.name }))
    }
    if (m.kind === 'audio' && !canAudio) {
      throw new ImportError(audio ? t('media.badAudioCodec', { name: m.name, codec: audio.codec ?? t('media.unknownCodec') }) : t('media.noAudioTrack', { name: m.name }))
    }
    return {
      duration: await input.computeDuration(),
      width: canVideo && video ? video.displayWidth : 0,
      height: canVideo && video ? video.displayHeight : 0,
      hasVideo: canVideo,
      hasAudio: canAudio,
    }
  } catch (e) {
    if (e instanceof ImportError) throw e
    throw new ImportError(t('media.unreadable', { name: m.name, error: e instanceof Error ? e.message : String(e) }))
  } finally {
    input.dispose()
  }
}

/** An imported file, ready for the timeline (probed once, then from the stored description). */
export async function sourceOfImport(m: ImportedMedia): Promise<Source> {
  if (m.missing) throw new ImportError(t('media.missing', { name: m.name, path: m.path }))
  let meta = m.meta
  if (!meta) {
    meta = await probe(m)
    await window.recorder.imports.setMeta(m.id, meta)
  }
  if (meta.duration <= 0 && m.kind !== 'image') throw new ImportError(t('media.noDuration', { name: m.name }))
  return sourceOf(mediaOfImport(m, meta))
}
