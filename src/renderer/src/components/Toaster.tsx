import { CheckCircle2, Info, XCircle } from 'lucide-react'
import { cn } from '@/lib/cn'
import { useToasts } from '@/stores/toast'

export function Toaster() {
  const toasts = useToasts((s) => s.toasts)
  const dismiss = useToasts((s) => s.dismiss)
  return (
    <div
      aria-live="polite"
      // Over the side panel: the recorded page is a native view that would cover anything above it.
      className="pointer-events-none fixed bottom-24 right-3 z-[90] flex w-[264px] flex-col items-stretch gap-2"
    >
      {toasts.map((x) => {
        const Icon = x.kind === 'error' ? XCircle : x.kind === 'success' ? CheckCircle2 : Info
        return (
          <div
            key={x.id}
            role={x.kind === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl border border-line bg-elevated px-4 py-3 text-sm shadow-xl"
            onClick={() => dismiss(x.id)}
          >
            <Icon className={cn('size-5 shrink-0', x.kind === 'error' ? 'text-danger' : x.kind === 'success' ? 'text-success' : 'text-accent')} />
            <span className="flex-1">{x.message}</span>
            {x.action && (
              <button className="font-semibold text-accent" onClick={x.action.run}>
                {x.action.label}
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}
