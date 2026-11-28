import { useState, type ReactNode } from 'react'
import { Dialog } from '@/components/Dialog'
import { Button, Chip } from '@/components/ui'
import { t, type MessageKey } from '@/i18n'
import { startExport } from './exports'
import { formatTime, outputFrame, totalDuration, type Project, type Sources } from './model'
import { exportSize, type ExportSettings } from './render'

const KEY = 'recframe:export'
const DEFAULTS: ExportSettings = { format: 'mp4', shortSide: null, fps: 60, quality: 'high' }

function loadSettings(): ExportSettings {
  try {
    return { ...DEFAULTS, ...(JSON.parse((localStorage.getItem(KEY) ?? localStorage.getItem('web-recorder:export')) ?? 'null') as Partial<ExportSettings> | null) }
  } catch {
    return DEFAULTS
  }
}

const SIZES: { label: string; value: number | null }[] = [
  { label: 'original', value: null },
  { label: '2160p', value: 2160 },
  { label: '1440p', value: 1440 },
  { label: '1080p', value: 1080 },
  { label: '720p', value: 720 },
]

const QUALITY_LABELS: Record<ExportSettings['quality'], MessageKey> = { max: 'export.quality.max', high: 'export.quality.high', medium: 'export.quality.medium', small: 'export.quality.small' }

/** Format, size, frame rate and quality of the export; then where to save it. */
export function ExportDialog({ open, onClose, project, sources, name }: { open: boolean; onClose: () => void; project: Project; sources: Sources; name: string }) {
  const [s, setS] = useState(loadSettings)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<ExportSettings>) => {
    const next = { ...s, ...patch }
    setS(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // Settings just don't persist.
    }
  }
  const full = outputFrame(project, sources)
  const size = exportSize(project, sources, s)
  const short = Math.min(full.w, full.h)
  const sizes = SIZES.filter((x) => x.value === null || x.value < short)

  const go = async () => {
    setBusy(true)
    try {
      if (await startExport(project, sources, s, name)) onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('export.title')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void go()}>
            {t('export.saveAs')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 py-2">
        <Row label={t('export.format')}>
          <Chip active={s.format === 'mp4'} onClick={() => set({ format: 'mp4' })}>
            MP4 (H.264)
          </Chip>
          <Chip active={s.format === 'webm'} onClick={() => set({ format: 'webm' })}>
            WebM (VP9)
          </Chip>
        </Row>
        <Row label={t('export.resolution')}>
          {sizes.map((x) => (
            <Chip key={x.label} active={s.shortSide === x.value} onClick={() => set({ shortSide: x.value })}>
              {x.value === null ? t('export.originalSize', { width: full.w, height: full.h }) : x.label}
            </Chip>
          ))}
        </Row>
        <Row label={t('export.fps')}>
          {([24, 30, 60] as const).map((fps) => (
            <Chip key={fps} active={s.fps === fps} onClick={() => set({ fps })}>
              {fps} fps
            </Chip>
          ))}
        </Row>
        <Row label={t('export.quality')}>
          {(['max', 'high', 'medium', 'small'] as const).map((q) => (
            <Chip key={q} active={s.quality === q} onClick={() => set({ quality: q })}>
              {t(QUALITY_LABELS[q])}
            </Chip>
          ))}
        </Row>
        <p className="text-sm text-muted">
          {t('export.summary', { size: `${size.w}×${size.h}`, duration: formatTime(totalDuration(project), 1) })}
        </p>
      </div>
    </Dialog>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}
