import { RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import { Slider } from '@/components/inputs/Slider'
import { t } from '@/i18n'
import { cn } from '@/lib/cn'
import { CURSOR_COLORS, DEFAULT_CURSOR, type CursorStyle } from './cursor'
import type { ToolContext } from './tools'

/** How the recorded pointer and clicks are drawn (the whole project; recordings keep their own path). */
export function CursorPanel({ ctx }: { ctx: ToolContext }) {
  const { project, wide } = ctx
  const c = project.cursor
  const set = (patch: Partial<CursorStyle>, tag?: string) => ctx.set((p) => ({ ...p, cursor: { ...p.cursor, ...patch } }), tag)
  return (
    <div className={cn('flex flex-col gap-4', wide ? 'pt-2' : 'px-4')}>
      <Toggle label={t('cursor.show')} hint={t('cursor.showHint')} checked={c.show} onChange={(show) => set({ show })} />
      <Toggle label={t('cursor.clicks')} hint={t('cursor.clicksHint')} checked={c.clicks} onChange={(clicks) => set({ clicks })} />
      <Row label={t('cursor.size')}>
        <div onPointerUp={ctx.seal}>
          <Slider tone="overlay" label={t('cursor.sizeLabel')} value={c.size} min={0.75} max={3} step={0.05} onChange={(size) => set({ size }, 'cursor:size')} valueText={(v) => `${v.toFixed(2)}×`} bubble />
        </div>
      </Row>
      <Row label={t('cursor.smoothing')}>
        <div onPointerUp={ctx.seal}>
          <Slider
            tone="overlay"
            label={t('cursor.smoothing')}
            value={c.smoothing}
            min={0}
            max={1}
            step={0.05}
            onChange={(smoothing) => set({ smoothing }, 'cursor:smoothing')}
            valueText={(v) => (v < 0.01 ? t('cursor.off') : `${Math.round(v * 100)}%`)}
            bubble
          />
        </div>
      </Row>
      <Row label={t('cursor.color')}>
        <div className="flex gap-2">
          {CURSOR_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={t('cursor.colorN', { color })}
              aria-pressed={c.color === color}
              onClick={() => set({ color })}
              className={cn('size-7 rounded-full ring-offset-2 ring-offset-black transition', c.color === color ? 'ring-2 ring-white' : 'hover:scale-110')}
              style={{ background: color }}
            />
          ))}
        </div>
      </Row>
      <button type="button" onClick={() => set(DEFAULT_CURSOR)} className="flex items-center gap-2 self-start rounded-lg px-2 py-1.5 text-xs text-white/60 hover:bg-white/10 hover:text-white">
        <RotateCcw className="size-3.5" />
        {t('cursor.reset')}
      </button>
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-white/50">{label}</p>
      {children}
    </div>
  )
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span>
        <span className="block text-sm">{label}</span>
        <span className="block text-xs text-white/50">{hint}</span>
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 shrink-0 accent-[var(--sg-accent)]" />
    </label>
  )
}
