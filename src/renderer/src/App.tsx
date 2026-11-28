import { Globe, Video } from 'lucide-react'
import logo from '@/assets/logo.svg'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { Take } from '@shared/types'
import { BrowserScreen, startRecording } from '@/browser/BrowserScreen'
import { Toaster } from '@/components/Toaster'
import { Spinner } from '@/components/ui'
import { cn } from '@/lib/cn'
import { LibraryScreen, useTakes } from '@/library/LibraryScreen'
import { useOverlays } from '@/stores/overlay'
import { useRecording } from '@/stores/recording'
import { useToasts } from '@/stores/toast'

const VideoEditor = lazy(() => import('@/editor/VideoEditor').then((m) => ({ default: m.VideoEditor })))

type Screen = 'browser' | 'library'

export function App() {
  const [screen, setScreen] = useState<Screen>('browser')
  const [editing, setEditing] = useState<Take[] | null>(null)
  const overlays = useOverlays((s) => s.count)
  const status = useRecording((s) => s.status)
  const { takes } = useTakes()

  // Menu shortcut: start/stop recording from anywhere (the page usually has the focus).
  useEffect(
    () =>
      window.recorder.onCommand((c) => {
        if (c !== 'toggle-recording') return
        const st = useRecording.getState().status
        if (st === 'idle') {
          setEditing(null)
          setScreen('browser')
          startRecording()
        } else void useRecording.getState().stop()
      }),
    [],
  )

  // A finished take: offer to edit it.
  const lastTake = useRecording((s) => s.lastTake)
  useEffect(() => {
    if (!lastTake) return
    useToasts.getState().show(`Gravação salva (${lastTake.width}×${lastTake.height}).`, {
      kind: 'success',
      durationMs: 8000,
      action: { label: 'Editar', run: () => setEditing([lastTake]) },
    })
  }, [lastTake])

  const recording = status !== 'idle'
  const pageVisible = screen === 'browser' && !editing && overlays === 0

  return (
    <div className="flex h-dvh flex-col">
      <header className={cn('app-drag flex h-11 shrink-0 items-center gap-1 border-b border-line bg-bg pr-3', window.recorder.platform === 'darwin' ? 'pl-[84px]' : 'pl-3')}>
        <span className="mr-3 flex items-center gap-1.5 text-[13px] font-semibold">
          <img src={logo} alt="" className="size-[18px]" draggable={false} />
          RecFrame
        </span>
        <Tab active={screen === 'browser' && !editing} icon={Globe} onClick={() => (setEditing(null), setScreen('browser'))}>
          Navegador
        </Tab>
        <Tab active={screen === 'library' && !editing} icon={Video} onClick={() => !recording && (setEditing(null), setScreen('library'))} disabled={recording}>
          Gravações{takes?.length ? ` (${takes.length})` : ''}
        </Tab>
        <span className="flex-1" />
        {recording && (
          <span className="flex items-center gap-1.5 text-xs font-medium text-red-400">
            <span className="size-2 rounded-full bg-red-500 [animation:rec-blink_1s_steps(2)_infinite]" />
            {status === 'countdown' ? 'Preparando' : status === 'saving' ? 'Salvando' : 'Gravando'}
          </span>
        )}
      </header>

      <main className="relative flex min-h-0 flex-1">
        {/* Always mounted: it owns the page view's layout. */}
        <div className={cn('flex min-h-0 flex-1', screen !== 'browser' && 'hidden')}>
          <BrowserScreen active={pageVisible} />
        </div>
        {screen === 'library' && <LibraryScreen onEdit={setEditing} onRecord={() => setScreen('browser')} />}
      </main>

      {editing && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-[70] grid place-items-center bg-black">
              <Spinner />
            </div>
          }
        >
          <VideoEditor takes={editing} onClose={() => setEditing(null)} />
        </Suspense>
      )}
      <Toaster />
    </div>
  )
}

function Tab({ active, icon: Icon, children, onClick, disabled }: { active: boolean; icon: typeof Globe; children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'app-no-drag flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[13px] transition disabled:opacity-40',
        active ? 'bg-white/10 text-fg' : 'text-muted hover:bg-white/5 hover:text-fg',
      )}
    >
      <Icon className="size-3.5" />
      {children}
    </button>
  )
}
