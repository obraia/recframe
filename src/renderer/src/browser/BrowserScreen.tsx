import { ArrowLeft, ArrowRight, Bug, Circle, Loader2, RotateCw, Smartphone, Square, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import type { BrowserState, Preset, ViewLayout } from '@shared/types'
import { cn } from '@/lib/cn'
import { useRecording } from '@/stores/recording'
import { useSettings } from '@/stores/settings'
import { useView } from '@/stores/view'
import { t } from '@/i18n'
import { aspectLabel, outputSize, PRESET_GROUPS, presetLabel } from './presets'

const api = () => window.recorder
/** Room around the page inside the stage. */
const STAGE_PAD = 28

interface Props {
  /** The page view shows (no other screen or dialog covers the window). */
  active: boolean
}

/** The browser: address bar, the page laid out at the chosen viewport, and the recording panel. */
export function BrowserScreen({ active }: Props) {
  const settings = useSettings()
  const status = useRecording((s) => s.status)
  const [state, setState] = useState<BrowserState>({ url: '', title: '', canGoBack: false, canGoForward: false, loading: false })
  const [address, setAddress] = useState(settings.lastUrl)
  const [editingAddress, setEditingAddress] = useState(false)
  const layout = useView((v) => v.layout)
  const setLayout = (l: ViewLayout) => useView.setState({ layout: l })
  const stageRef = useRef<HTMLDivElement>(null)
  const urlRef = useRef<HTMLInputElement>(null)
  const [stageBox, setStageBox] = useState({ x: 0, y: 0, width: 0, height: 0 })

  useEffect(
    () =>
      api().browser.onState((s) => {
        setState(s)
        if (s.url && !s.url.startsWith('about:')) useSettings.getState().set({ lastUrl: s.url })
      }),
    [],
  )
  useEffect(() => {
    if (!editingAddress) setAddress(state.url.startsWith('about:') ? '' : state.url)
  }, [state.url, editingAddress])

  // Opening on the last page visited.
  useEffect(() => {
    const last = useSettings.getState().lastUrl
    if (last) void api().browser.navigate(last)
    else urlRef.current?.focus()
  }, [])

  useEffect(
    () =>
      api().onCommand((c) => {
        if (c === 'focus-url') {
          urlRef.current?.focus()
          urlRef.current?.select()
        }
      }),
    [],
  )

  useEffect(() => {
    api().browser.setVisible(active)
  }, [active])

  const touchInput = useSettings((s) => s.touchInput)
  useEffect(() => api().browser.setTouchInput(touchInput), [touchInput])

  // The page follows the stage's size and the preset.
  const preset = settings.preset
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        setStageBox({ x: r.x, y: r.y, width: r.width, height: r.height })
        const area = { x: r.x + STAGE_PAD, y: r.y + STAGE_PAD, width: Math.max(1, r.width - STAGE_PAD * 2), height: Math.max(1, r.height - STAGE_PAD * 2 - 22) }
        void api()
          .browser.layout(area, preset)
          .then((l) => l && setLayout(l))
      })
    }
    const ro = new ResizeObserver(update)
    ro.observe(el)
    window.addEventListener('resize', update)
    update()
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
      cancelAnimationFrame(frame)
    }
  }, [preset])

  const go = (e: FormEvent) => {
    e.preventDefault()
    setEditingAddress(false)
    urlRef.current?.blur()
    void api().browser.navigate(address)
    api().browser.focus()
  }

  const out = outputSize(preset, layout?.scale)
  const recording = status === 'recording' || status === 'countdown'
  const frame = layout && {
    left: layout.bounds.x - stageBox.x,
    top: layout.bounds.y - stageBox.y,
    width: layout.bounds.width,
    height: layout.bounds.height,
  }

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <form onSubmit={go} className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-surface px-2">
          <ToolButton label={t('browser.back')} icon={ArrowLeft} disabled={!state.canGoBack} onClick={() => api().browser.back()} />
          <ToolButton label={t('browser.forward')} icon={ArrowRight} disabled={!state.canGoForward} onClick={() => api().browser.forward()} />
          {state.loading ? (
            <ToolButton label={t('browser.stop')} icon={X} onClick={() => api().browser.stop()} />
          ) : (
            <ToolButton label={t('browser.reload')} icon={RotateCw} onClick={() => api().browser.reload()} />
          )}
          <div className="relative mx-1 flex min-w-0 flex-1 items-center">
            {state.loading && <Loader2 className="pointer-events-none absolute left-3 size-4 animate-spin text-muted" />}
            <input
              ref={urlRef}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              onFocus={(e) => {
                setEditingAddress(true)
                e.currentTarget.select()
              }}
              onBlur={() => setEditingAddress(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setEditingAddress(false)
                  setAddress(state.url)
                  e.currentTarget.blur()
                }
              }}
              placeholder={t('browser.addressPlaceholder')}
              spellCheck={false}
              aria-label={t('browser.address')}
              className="h-8 w-full rounded-full border border-line bg-bg px-4 pl-9 text-sm outline-none focus:border-accent"
            />
          </div>
          <ToolButton label={t('browser.devtools')} icon={Bug} onClick={() => api().browser.devtools()} />
        </form>

        <div ref={stageRef} className="relative min-h-0 flex-1 overflow-hidden bg-[#08080a] bg-[radial-gradient(#ffffff0d_1px,transparent_1px)] [background-size:16px_16px]">
          {frame && (
            <>
              <div
                className={cn('pointer-events-none absolute rounded-[3px] shadow-[0_20px_60px_rgba(0,0,0,0.6)] ring-1', recording ? 'ring-2 ring-red-500' : 'ring-white/15')}
                style={{ left: frame.left - 1, top: frame.top - 1, width: frame.width + 2, height: frame.height + 2 }}
              />
              <div className="pointer-events-none absolute flex items-center gap-2 text-[11px] text-white/50" style={{ left: frame.left, top: frame.top + frame.height + 8, width: frame.width }}>
                {preset.mobile && <Smartphone className="size-3" />}
                <span className="truncate">
                  {t('browser.frameInfo', { preset: presetLabel(preset), width: preset.width, height: preset.height, dpr: preset.dpr, outWidth: out.width, outHeight: out.height })}
                </span>
                <span className="ml-auto shrink-0">{Math.round((layout?.scale ?? 1) * 100)}%</span>
              </div>
            </>
          )}
          {!active && <div className="absolute inset-0 grid place-items-center text-sm text-white/40">{t('browser.pageHidden')}</div>}
        </div>
      </div>
      <RecordPanel />
    </div>
  )
}

function ToolButton({ label, icon: Icon, onClick, disabled }: { label: string; icon: typeof ArrowLeft; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="grid size-8 shrink-0 place-items-center rounded-full text-fg/80 transition hover:bg-white/10 disabled:opacity-30"
    >
      <Icon className="size-4" />
    </button>
  )
}

/** Viewport presets and the record button. */
function RecordPanel() {
  const settings = useSettings()
  const { status, count } = useRecording()
  const busy = status !== 'idle'

  return (
    <aside className="flex w-72 shrink-0 flex-col border-l border-line bg-surface">
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <Section title={t('record.device')}>
          {PRESET_GROUPS.map((g) => (
            <div key={g.label} className="mb-2">
              <p className="px-1 pb-1 text-[11px] font-medium uppercase tracking-wide text-muted">{t(g.label)}</p>
              <div className="flex flex-col gap-0.5">
                {g.presets.map((p) => (
                  <PresetButton key={p.id} preset={p} active={settings.preset.id === p.id} disabled={busy} onClick={() => settings.set({ preset: p })} />
                ))}
              </div>
            </div>
          ))}
          <CustomPreset disabled={busy} />
        </Section>

        <Section title={t('record.section')}>
          <Field label={t('record.fps')}>
            <Segmented value={settings.fps} options={[30, 60] as const} format={(v) => `${v} fps`} disabled={busy} onChange={(fps) => settings.set({ fps })} />
          </Field>
          <Field label={t('record.countdown')}>
            <Segmented value={settings.countdown} options={[0, 3, 5] as const} format={(v) => (v ? t('videoEditor.seconds', { value: v }) : t('record.countdownOff'))} disabled={busy} onChange={(countdown) => settings.set({ countdown })} />
          </Field>
          {settings.preset.mobile && (
            <label className="flex items-start justify-between gap-2 px-1 py-1.5 text-sm">
              <span>
                {t('record.touchInput')}
                <span className="block text-[11px] leading-snug text-muted">{t('record.touchInputHint')}</span>
              </span>
              <input type="checkbox" checked={settings.touchInput} disabled={busy} onChange={(e) => settings.set({ touchInput: e.target.checked })} className="mt-1 size-4 shrink-0 accent-[var(--sg-accent)]" />
            </label>
          )}
          <label className="flex items-center justify-between gap-2 px-1 py-1.5 text-sm">
            {t('record.audio')}
            <input type="checkbox" checked={settings.audio} disabled={busy} onChange={(e) => settings.set({ audio: e.target.checked })} className="size-4 accent-[var(--sg-accent)]" />
          </label>
        </Section>
      </div>
      <div className="border-t border-line p-3">
        <OutputInfo />
        <RecordButton status={status} count={count} />
        <p className="mt-2 text-center text-[11px] text-muted">{t('record.shortcutHint', { shortcut: window.recorder.platform === 'darwin' ? '⌘⇧R' : 'Ctrl+Shift+R' })}</p>
      </div>
    </aside>
  )
}

/** Starts the recording with the current settings (also used by the menu shortcut). */
export function startRecording() {
  const s = useSettings.getState()
  const page = lastState
  const viewScale = useView.getState().layout?.scale ?? 1
  void useRecording.getState().start({ preset: s.preset, viewScale, fps: s.fps, audio: s.audio, url: page.url, title: page.title }, s.countdown)
}

/** The page's latest state, for naming takes. */
let lastState: BrowserState = { url: '', title: '', canGoBack: false, canGoForward: false, loading: false }
window.recorder?.browser.onState((s) => (lastState = s))

/** The video size the current window allows, and why it is smaller when it is. */
function OutputInfo() {
  const preset = useSettings((s) => s.preset)
  const scale = useView((v) => v.layout?.scale ?? 1)
  const out = outputSize(preset, scale)
  return (
    <div className="mb-3 rounded-lg bg-bg px-3 py-2 text-xs">
      <p className="flex justify-between">
        <span className="text-muted">{t('record.video')}</span>
        <span className="font-medium tabular-nums">
          {out.width}×{out.height}
        </span>
      </p>
      {out.limited && (
        <p className="mt-1 text-warning">
          {t('record.limited', { percent: Math.round(scale * 100), width: out.full.width, height: out.full.height })}
        </p>
      )}
      {out.capped && <p className="mt-1 text-muted">{t('record.capped', { dpr: preset.dpr })}</p>}
    </div>
  )
}

function RecordButton({ status, count }: { status: string; count: number }) {
  const since = useRecording((s) => s.since)
  const [, tick] = useState(0)
  useEffect(() => {
    if (status !== 'recording') return
    const id = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [status])
  const elapsed = status === 'recording' ? (performance.now() - since) / 1000 : 0
  const mm = Math.floor(elapsed / 60)
  const ss = Math.floor(elapsed % 60)

  if (status === 'saving')
    return (
      <button type="button" disabled className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-surface-2 text-sm font-semibold">
        <Loader2 className="size-4 animate-spin" /> {t('record.saving')}
      </button>
    )
  if (status === 'recording' || status === 'countdown')
    return (
      <button
        type="button"
        onClick={() => void useRecording.getState().stop()}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-600 text-sm font-semibold text-white transition hover:bg-red-500"
      >
        <Square className="size-4 fill-current" />
        {status === 'countdown' ? t('record.startsIn', { count }) : t('record.stop', { time: `${mm}:${String(ss).padStart(2, '0')}` })}
      </button>
    )
  return (
    <button
      type="button"
      onClick={startRecording}
      className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-white text-sm font-semibold text-black transition hover:bg-white/90"
    >
      <Circle className="size-4 fill-red-600 text-red-600" />
      {t('record.start')}
    </button>
  )
}

function PresetButton({ preset, active, disabled, onClick }: { preset: Preset; active: boolean; disabled: boolean; onClick: () => void }) {
  const out = outputSize(preset)
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled && !active}
      aria-pressed={active}
      className={cn(
        'flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition disabled:opacity-40',
        active ? 'bg-accent/15 text-fg ring-1 ring-accent/60' : 'hover:bg-white/5',
      )}
    >
      <span className="min-w-0 truncate">{presetLabel(preset)}</span>
      <span className="shrink-0 text-[11px] tabular-nums text-muted">
        {out.width}×{out.height} · {aspectLabel(preset.width, preset.height)}
      </span>
    </button>
  )
}

function CustomPreset({ disabled }: { disabled: boolean }) {
  const settings = useSettings()
  const custom = settings.preset.id === 'custom'
  const [open, setOpen] = useState(custom)
  const [draft, setDraft] = useState(() => ({ width: settings.preset.width, height: settings.preset.height, dpr: settings.preset.dpr, mobile: settings.preset.mobile }))
  const apply = () => {
    const width = Math.round(Math.min(4096, Math.max(240, draft.width)))
    const height = Math.round(Math.min(4096, Math.max(240, draft.height)))
    const dpr = Math.min(4, Math.max(0.5, draft.dpr))
    settings.set({ preset: { id: 'custom', label: t('preset.custom'), width, height, dpr, mobile: draft.mobile } })
  }
  const out = outputSize({ id: 'x', label: '', ...draft })
  return (
    <div className="mt-1 rounded-lg border border-line">
      <button type="button" onClick={() => setOpen(!open)} className={cn('flex w-full items-center justify-between px-2 py-1.5 text-sm', custom && 'text-accent')}>
        {t('record.custom')}
        <span className="text-[11px] text-muted">{open ? t('record.customHide') : t('record.customShow')}</span>
      </button>
      {open && (
        <div className="grid grid-cols-3 gap-2 border-t border-line p-2">
          <NumberField label={t('record.width')} value={draft.width} onChange={(width) => setDraft({ ...draft, width })} />
          <NumberField label={t('record.height')} value={draft.height} onChange={(height) => setDraft({ ...draft, height })} />
          <NumberField label={t('record.density')} value={draft.dpr} step={0.25} onChange={(dpr) => setDraft({ ...draft, dpr })} />
          <label className="col-span-3 flex items-center gap-2 text-xs">
            <input type="checkbox" checked={draft.mobile} onChange={(e) => setDraft({ ...draft, mobile: e.target.checked })} className="accent-[var(--sg-accent)]" />
            {t('record.mobileMode')}
          </label>
          <p className="col-span-3 text-[11px] text-muted">
            {t('record.customVideo', { width: out.width, height: out.height })}
            {out.capped && ` ${t('record.customCapped')}`}
          </p>
          <button type="button" disabled={disabled} onClick={apply} className="col-span-3 h-8 rounded-lg bg-surface-2 text-sm hover:bg-elevated disabled:opacity-40">
            {t('record.apply')}
          </button>
        </div>
      )}
    </div>
  )
}

function NumberField({ label, value, step = 1, onChange }: { label: string; value: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className="flex flex-col gap-0.5 text-[11px] text-muted">
      {label}
      <input
        type="number"
        value={value}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-8 w-full rounded-md border border-line bg-bg px-2 text-sm text-fg outline-none focus:border-accent"
      />
    </label>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-4">
      <h3 className="mb-2 px-1 text-xs font-semibold text-fg/90">{title}</h3>
      {children}
    </section>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-2 px-1">
      <p className="mb-1 text-[11px] text-muted">{label}</p>
      {children}
    </div>
  )
}

function Segmented<T extends number>({ value, options, format, onChange, disabled }: { value: T; options: readonly T[]; format: (v: T) => string; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="flex rounded-lg bg-bg p-0.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o)}
          className={cn('h-7 flex-1 rounded-md text-xs transition disabled:opacity-40', o === value ? 'bg-surface-2 font-medium text-fg' : 'text-muted hover:text-fg')}
        >
          {format(o)}
        </button>
      ))}
    </div>
  )
}
