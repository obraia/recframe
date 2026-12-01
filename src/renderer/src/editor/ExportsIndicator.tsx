import { CheckCircle2, ChevronDown, FolderOpen, Loader2, X, XCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { revealLabel, t, tn } from '@/i18n'
import { cn } from '@/lib/cn'
import { useExports, type ExportJob } from './exports'

function StatusIcon({ status }: { status: ExportJob['status'] }) {
  if (status === 'running') return <Loader2 className="size-3.5 shrink-0 animate-spin" />
  if (status === 'done') return <CheckCircle2 className="size-3.5 shrink-0 text-success" />
  return <XCircle className="size-3.5 shrink-0 text-danger" />
}

/** One export: name, progress or result, show in Finder, cancel / dismiss. */
function JobRow({ job: j, className }: { job: ExportJob; className?: string }) {
  const { cancel, dismiss } = useExports()
  return (
    <div className={cn('flex h-8 items-center gap-2 pl-3 pr-1 text-xs text-white', className)}>
      <StatusIcon status={j.status} />
      <span className="min-w-0 max-w-48 flex-1 truncate" title={j.error ?? j.name}>
        {j.name}
      </span>
      {j.status === 'running' && (
        <span className="shrink-0 tabular-nums text-white/60">{j.stage === 'audio' ? t('export.stageAudio') : j.stage === 'finishing' ? t('export.stageFinishing') : `${Math.round(j.progress * 100)}%`}</span>
      )}
      {j.status === 'canceled' && <span className="shrink-0 text-white/60">{t('export.canceled')}</span>}
      {j.status === 'done' && (
        <button type="button" title={revealLabel()} onClick={() => window.recorder.file.reveal(j.path)} className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-white/15">
          <FolderOpen className="size-3.5" />
        </button>
      )}
      <button
        type="button"
        title={j.status === 'running' ? t('common.cancel') : t('export.dismiss')}
        onClick={() => (j.status === 'running' ? cancel(j.id) : dismiss(j.id))}
        className="grid size-6 shrink-0 place-items-center rounded-full hover:bg-white/15"
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}

/**
 * Exports in progress (and just finished), with cancel / show in Finder. It sits in the 48px
 * header, so it is always one pill tall: one export shows inline, several collapse into a summary
 * that opens a list.
 */
export function ExportsIndicator({ className }: { className?: string }) {
  const jobs = useExports((s) => s.jobs)
  const clearFinished = useExports((s) => s.clearFinished)
  const [open, setOpen] = useState(false)
  const many = jobs.length > 1

  useEffect(() => {
    if (!many) setOpen(false)
  }, [many])

  useEffect(() => {
    if (!open) return
    const onBlur = () => setOpen(false)
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [open])

  if (!jobs.length) return null
  if (!many) return <JobRow job={jobs[0]!} className={cn('rounded-full bg-white/10', className)} />

  const running = jobs.filter((j) => j.status === 'running')
  const summaryStatus: ExportJob['status'] = running.length ? 'running' : jobs.some((j) => j.status === 'failed') ? 'failed' : 'done'
  const progress = running.length ? Math.round((running.reduce((sum, j) => sum + j.progress, 0) / running.length) * 100) : null

  return (
    <div className={cn('relative', className)}>
      <button
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation()
            setOpen(false)
          }
        }}
        className={cn('flex h-8 items-center gap-2 rounded-full bg-white/10 pl-3 pr-2 text-xs text-white hover:bg-white/15', open && 'bg-white/15')}
      >
        <StatusIcon status={summaryStatus} />
        <span className="whitespace-nowrap">{running.length ? tn('export.jobsRunning', running.length) : tn('export.jobs', jobs.length)}</span>
        {progress !== null && <span className="tabular-nums text-white/60">{progress}%</span>}
        <ChevronDown className={cn('size-3 opacity-70 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        // The header is a window-drag area, whose clicks never reach the page: this layer catches
        // clicks anywhere outside the list and closes it (as in Select).
        <div className="app-no-drag fixed inset-0 z-40" onPointerDown={() => setOpen(false)} />
      )}
      {open && (
        <div className="app-no-drag absolute right-0 top-full z-50 mt-1.5 w-72 origin-top-right rounded-lg border border-line bg-elevated p-1 shadow-[0_12px_32px_rgba(0,0,0,0.45)] [animation:sg-pop-in_120ms_ease-out]">
          <div className="max-h-72 overflow-y-auto">
            {jobs.map((j) => (
              <JobRow key={j.id} job={j} className="rounded-md hover:bg-white/[0.05]" />
            ))}
          </div>
          {running.length < jobs.length && (
            <button type="button" onClick={clearFinished} className="mt-1 h-7 w-full rounded-md border-t border-white/10 text-xs text-white/60 hover:bg-white/[0.05] hover:text-white">
              {t('export.clearFinished')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
