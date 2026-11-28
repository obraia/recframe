import { CheckCircle2, FolderOpen, Loader2, X, XCircle } from 'lucide-react'
import { revealLabel, t } from '@/i18n'
import { cn } from '@/lib/cn'
import { useExports } from './exports'

/** Exports in progress (and just finished), with cancel / show in Finder. */
export function ExportsIndicator({ className }: { className?: string }) {
  const { jobs, cancel, dismiss } = useExports()
  if (!jobs.length) return null
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {jobs.map((j) => (
        <div key={j.id} className="flex h-8 items-center gap-2 rounded-full bg-white/10 pl-3 pr-1 text-xs text-white">
          {j.status === 'running' ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : j.status === 'done' ? (
            <CheckCircle2 className="size-3.5 text-success" />
          ) : (
            <XCircle className="size-3.5 text-danger" />
          )}
          <span className="max-w-48 truncate" title={j.error ?? j.name}>
            {j.name}
          </span>
          {j.status === 'running' && (
            <span className="tabular-nums text-white/60">{j.stage === 'audio' ? t('export.stageAudio') : j.stage === 'finishing' ? t('export.stageFinishing') : `${Math.round(j.progress * 100)}%`}</span>
          )}
          {j.status === 'canceled' && <span className="text-white/60">{t('export.canceled')}</span>}
          {j.status === 'done' && (
            <button type="button" title={revealLabel()} onClick={() => window.recorder.file.reveal(j.path)} className="grid size-6 place-items-center rounded-full hover:bg-white/15">
              <FolderOpen className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            title={j.status === 'running' ? t('common.cancel') : t('export.dismiss')}
            onClick={() => (j.status === 'running' ? cancel(j.id) : dismiss(j.id))}
            className="grid size-6 place-items-center rounded-full hover:bg-white/15"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  )
}
