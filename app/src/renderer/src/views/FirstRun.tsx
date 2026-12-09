import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import {
  FolderOpen,
  HardDrive,
  CloudAlert,
  TriangleAlert,
  Check,
  Cpu,
  ArrowRight,
  Loader2
} from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { FloatingCard } from '@/components/ui/Feedback'
import { ComponentList, InstallAllButton, useComponents } from '@/components/ComponentList'
import { formatBytes, type HardwareProfile, type RootValidation, type Tier, type TierSummary } from '@shared/library'
import { useUi } from '@/lib/store'
import { useMotionAllowed } from '@/lib/appearance'
import { cn } from '@/lib/cn'

/**
 * First run.
 *
 * Three steps, and the middle one carries most of the product value: it is the
 * only place the app can stop someone putting a 500 GB video library inside
 * OneDrive. The warning is deliberately loud and the "use it anyway" path is
 * deliberately a secondary button.
 */

type Step = 'welcome' | 'folder' | 'hardware' | 'components'

export function FirstRun(): React.JSX.Element {
  const [step, setStep] = useState<Step>('welcome')
  const animate = useMotionAllowed()

  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden bg-app px-8">
      {/* The one place a decorative 3D element earns its keep: nothing else is
          on screen, and it sets the tone before any work exists. */}
      <div className="pointer-events-none absolute -right-24 top-16 opacity-60">
        <FloatingCard tone="blush" />
      </div>
      <div className="pointer-events-none absolute -left-20 bottom-20 opacity-40">
        <FloatingCard tone="terra" />
      </div>

      <div className="relative w-full max-w-xl">
        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={animate ? { opacity: 0, y: 12 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={animate ? { opacity: 0, y: -12 } : undefined}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            {step === 'welcome' ? <Welcome onNext={() => setStep('folder')} /> : null}
            {step === 'folder' ? <ChooseFolder onNext={() => setStep('hardware')} /> : null}
            {step === 'hardware' ? <ChooseTier onNext={() => setStep('components')} /> : null}
            {step === 'components' ? <SetupComponents /> : null}
          </motion.div>
        </AnimatePresence>

        <Dots step={step} />
      </div>
    </div>
  )
}

function Dots({ step }: { step: Step }): React.JSX.Element {
  const steps: Step[] = ['welcome', 'folder', 'hardware', 'components']
  return (
    <div className="mt-10 flex justify-center gap-1.5">
      {steps.map((s) => (
        <span
          key={s}
          className={cn(
            'h-1.5 rounded-full transition-all duration-300',
            s === step ? 'w-6 bg-accent' : 'w-1.5 bg-line-strong'
          )}
        />
      ))}
    </div>
  )
}

function Welcome({ onNext }: { onNext: () => void }): React.JSX.Element {
  return (
    <div className="text-center">
      <h1 className="text-[2rem] font-semibold tracking-tight text-ink">Backlot</h1>
      <p className="mx-auto mt-3 max-w-md text-[0.9375rem] leading-relaxed text-ink-2">
        Your reference library, kept on your own machine. Save what you find,
        and Backlot transcribes and tags it so you can find it again by what is
        actually in it.
      </p>
      <p className="mx-auto mt-5 max-w-md text-[0.8125rem] leading-relaxed text-ink-3">
        Nothing is uploaded. Everything runs locally, including the
        transcription and tagging.
      </p>
      <Button variant="primary" size="lg" className="mt-8" onClick={onNext} trailing={<ArrowRight size={15} />}>
        Set up your library
      </Button>
    </div>
  )
}

function ChooseFolder({ onNext }: { onNext: () => void }): React.JSX.Element {
  const [path, setPath] = useState<string>('')
  const [validation, setValidation] = useState<RootValidation | null>(null)
  const [checking, setChecking] = useState(false)
  const [opening, setOpening] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [acknowledgedCloud, setAcknowledgedCloud] = useState(false)
  const setLibraryStatus = useUi((s) => s.setLibraryStatus)

  useEffect(() => {
    void (async () => {
      const suggested = await window.api.invoke('library:suggest-path')
      setPath(suggested)
    })()
  }, [])

  useEffect(() => {
    if (!path) return
    let cancelled = false
    setChecking(true)
    setAcknowledgedCloud(false)
    void (async () => {
      try {
        const result = await window.api.invoke('library:validate', { path })
        if (!cancelled) setValidation(result)
      } catch (err) {
        if (!cancelled) setFailure(err instanceof Error ? err.message : 'Could not check that folder.')
      } finally {
        if (!cancelled) setChecking(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [path])

  const browse = async (): Promise<void> => {
    const picked = await window.api.invoke('library:pick-folder')
    if (picked) setPath(picked)
  }

  const confirm = async (): Promise<void> => {
    setOpening(true)
    setFailure(null)
    try {
      const status = await window.api.invoke('library:open', { path })
      setLibraryStatus(status)
      if (status.state === 'open') onNext()
      else if (status.state === 'error') setFailure(status.message)
    } catch (err) {
      setFailure(err instanceof Error ? err.message : 'Could not create the library.')
    } finally {
      setOpening(false)
    }
  }

  const cloud = validation?.cloudProvider ?? null
  const blocked = validation ? !validation.ok : false
  const needsAck = cloud !== null && !acknowledgedCloud
  const canContinue = !!path && !checking && !blocked && !needsAck && !opening

  return (
    <div>
      <h2 className="text-[1.375rem] font-semibold tracking-tight text-ink">
        Where should your library live?
      </h2>
      <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-2">
        Backlot keeps your media in ordinary folders you can open yourself.
        Pick a drive with room to grow — video adds up quickly.
      </p>

      <div className="mt-6 flex items-center gap-2 rounded-md border border-line bg-surface p-2.5">
        <HardDrive size={16} className="shrink-0 text-ink-3" />
        <span className="min-w-0 flex-1 truncate font-mono text-[0.8125rem] text-ink" title={path}>
          {path || 'Choosing a sensible default…'}
        </span>
        <Button size="sm" icon={<FolderOpen size={14} />} onClick={() => void browse()}>
          Browse
        </Button>
      </div>

      {validation?.freeBytes !== null && validation?.freeBytes !== undefined ? (
        <p className="mt-2 text-[0.75rem] text-ink-3">
          {formatBytes(validation.freeBytes)} free on this drive
        </p>
      ) : null}

      {/* Cloud sync is the single highest-value warning in the app. */}
      {cloud ? (
        <div className="mt-5 rounded-md border border-warning bg-warning-soft p-4">
          <div className="flex gap-3">
            <CloudAlert size={18} className="mt-0.5 shrink-0 text-warning" />
            <div className="min-w-0">
              <div className="text-[0.8125rem] font-semibold text-ink">
                This folder is inside {cloud}
              </div>
              <ul className="mt-2 space-y-1 text-[0.78125rem] leading-relaxed text-ink-2">
                <li>
                  {cloud} can replace your videos with placeholder files that
                  Backlot cannot read or analyse.
                </li>
                <li>Your whole library will count against your {cloud} storage quota.</li>
                <li>Downloads will fail at random when {cloud} locks a file mid-write.</li>
              </ul>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary" onClick={() => void browse()}>
                  Choose a different folder
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAcknowledgedCloud(true)}>
                  {acknowledgedCloud ? 'Using it anyway' : 'Use it anyway'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {validation?.errors.length ? (
        <div className="mt-4 flex gap-2.5 rounded-md border border-danger bg-danger-soft p-3">
          <TriangleAlert size={16} className="mt-0.5 shrink-0 text-danger" />
          <div className="space-y-1 text-[0.8125rem] leading-relaxed text-ink">
            {validation.errors.map((e) => (
              <p key={e}>{e}</p>
            ))}
          </div>
        </div>
      ) : null}

      {validation?.warnings.filter((w) => !cloud || !w.includes(cloud)).map((w) => (
        <p key={w} className="mt-3 text-[0.78125rem] leading-relaxed text-ink-3">
          {w}
        </p>
      ))}

      {failure ? (
        <p className="mt-4 text-[0.8125rem] text-danger">{failure}</p>
      ) : null}

      <div className="mt-8 flex items-center gap-3">
        <Button
          variant="primary"
          size="lg"
          disabled={!canContinue}
          onClick={() => void confirm()}
          icon={opening ? <Loader2 size={15} className="animate-spin" /> : undefined}
          trailing={!opening ? <ArrowRight size={15} /> : undefined}
        >
          {opening ? 'Creating your library…' : 'Create library here'}
        </Button>
        {checking ? <span className="text-[0.78125rem] text-ink-3">Checking folder…</span> : null}
      </div>
    </div>
  )
}

function ChooseTier({ onNext }: { onNext: () => void }): React.JSX.Element {
  const [profile, setProfile] = useState<HardwareProfile | null>(null)
  const [tiers, setTiers] = useState<TierSummary[]>([])
  const [selected, setSelected] = useState<Tier | null>(null)
  const [saving, setSaving] = useState(false)
  const patchSettings = useUi((s) => s.patchSettings)

  useEffect(() => {
    void (async () => {
      const [hw, list] = await Promise.all([
        window.api.invoke('hardware:detect'),
        window.api.invoke('hardware:tiers')
      ])
      setProfile(hw)
      setTiers(list)
      setSelected(hw.tier)
    })()
  }, [])

  const next = async (): Promise<void> => {
    if (!selected) return
    setSaving(true)
    try {
      // Save the tier now but leave the wizard open: the last step needs it to
      // say what will be downloaded.
      await patchSettings({ tier: selected })
      onNext()
    } finally {
      setSaving(false)
    }
  }

  if (!profile) {
    return (
      <div className="flex items-center gap-2.5 text-[0.875rem] text-ink-2">
        <Loader2 size={16} className="animate-spin" />
        Looking at your hardware…
      </div>
    )
  }

  return (
    <div>
      <h2 className="text-[1.375rem] font-semibold tracking-tight text-ink">
        How hard should Backlot work?
      </h2>
      <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-2">
        This sets how accurate the transcription and tagging are, and how long
        they take. You can change it later in Settings.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-line bg-inset px-3 py-2.5 text-[0.78125rem] text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <Cpu size={13} />
          {profile.cpuCores} cores
        </span>
        <span>{formatBytes(profile.totalRamBytes)} memory</span>
        <span>
          {profile.gpu.vendor === 'nvidia' && profile.gpu.name
            ? `${profile.gpu.name} (${formatBytes(profile.gpu.vramBytes)})`
            : 'No NVIDIA GPU detected — Backlot will use your processor'}
        </span>
      </div>

      <div className="mt-5 space-y-2">
        {tiers.map((t) => {
          const isSelected = selected === t.tier
          const recommended = profile.tier === t.tier
          return (
            <button
              key={t.tier}
              type="button"
              disabled={!t.available}
              onClick={() => setSelected(t.tier)}
              className={cn(
                'w-full rounded-md border p-3 text-left transition-colors',
                isSelected
                  ? 'border-accent bg-accent-soft'
                  : 'border-line bg-surface hover:border-line-strong hover:bg-surface-2',
                !t.available && 'cursor-not-allowed opacity-45 hover:border-line hover:bg-surface'
              )}
            >
              <div className="flex items-center gap-2">
                <span className="text-[0.875rem] font-medium text-ink">{t.label}</span>
                {recommended ? (
                  <span className="rounded-full bg-accent px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-on-accent">
                    Recommended
                  </span>
                ) : null}
                {!t.available ? (
                  <span className="text-[0.6875rem] text-ink-3">needs a stronger machine</span>
                ) : null}
                {isSelected ? <Check size={15} className="ml-auto text-accent" /> : null}
              </div>
              <p className="mt-1 text-[0.78125rem] leading-snug text-ink-2">{t.summary}</p>
            </button>
          )
        })}
      </div>

      <Button
        variant="primary"
        size="lg"
        className="mt-7"
        disabled={!selected || saving}
        onClick={() => void next()}
        trailing={<ArrowRight size={15} />}
      >
        Continue
      </Button>
    </div>
  )
}

/**
 * The last step: fetch FFmpeg, yt-dlp and friends.
 *
 * Deliberately skippable. The downloads are large, the user may be on a phone
 * tether, and Backlot is still useful without them — the library, boards and
 * everything already on disk work fine. Settings has the same list, so nothing
 * is lost by saying "not now".
 */
function SetupComponents(): React.JSX.Element {
  const { snapshot, refresh } = useComponents()
  const setSettings = useUi((s) => s.setSettings)
  const [finishing, setFinishing] = useState(false)

  const finish = async (): Promise<void> => {
    setFinishing(true)
    try {
      const tier = useUi.getState().settings.tier ?? 'standard'
      setSettings(await window.api.invoke('wizard:complete', { tier }))
    } finally {
      setFinishing(false)
    }
  }

  if (!snapshot) {
    return (
      <div className="flex items-center gap-2.5 text-[0.875rem] text-ink-2">
        <Loader2 size={16} className="animate-spin" />
        Checking what is already installed…
      </div>
    )
  }

  const blocked = snapshot.components.filter((c) => c.state.status === 'blocked')
  const everythingReady = snapshot.components.every(
    (c) => c.state.status === 'ready' || c.state.status === 'blocked'
  )

  return (
    <div>
      <h2 className="text-[1.375rem] font-semibold tracking-tight text-ink">
        A few tools to fetch
      </h2>
      <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-2">
        Backlot uses these to download and read video. They are downloaded once
        and kept on your machine. You can do this later if now is a bad time.
      </p>

      <div className="mt-5">
        <ComponentList components={snapshot.components} onChanged={() => void refresh()} />
      </div>

      {blocked.length > 0 ? (
        <p className="mt-4 text-[0.75rem] leading-relaxed text-ink-3">
          Items marked above are unavailable in this build because their
          downloads were not checksum-pinned. Backlot will not fetch an
          executable it cannot verify.
        </p>
      ) : null}

      <div className="mt-7 flex flex-wrap items-center gap-2">
        <InstallAllButton snapshot={snapshot} onDone={() => void refresh()} />
        <Button
          variant={everythingReady ? 'primary' : 'ghost'}
          size={everythingReady ? 'lg' : 'md'}
          disabled={finishing}
          onClick={() => void finish()}
        >
          {everythingReady ? 'Open Backlot' : 'Skip for now'}
        </Button>
      </div>
    </div>
  )
}
