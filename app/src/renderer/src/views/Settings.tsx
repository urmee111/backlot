import { useEffect, useState } from 'react'
import { Sun, Moon, MonitorCog } from 'lucide-react'
import { Segmented, SettingRow } from '@/components/ui/Controls'
import { useUi } from '@/lib/store'
import type { Density, MotionPreference, ThemePreference } from '@shared/ipc'

export function Settings(): React.JSX.Element {
  const settings = useUi((s) => s.settings)
  const resolved = useUi((s) => s.resolvedTheme)
  const patch = useUi((s) => s.patchSettings)
  const [info, setInfo] = useState<{ version: string; electron: string; chrome: string } | null>(
    null
  )

  useEffect(() => {
    void window.api.invoke('app:info').then(setInfo)
  }, [])

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-8 py-8">
        <h1 className="font-display text-[1.625rem] tracking-[-0.015em] text-ink">Settings</h1>
        <p className="mt-1 text-[0.8125rem] text-ink-3">
          Phase 0 ships Appearance. Library, Downloads, Analysis, AI helper, Extension, Storage and
          Privacy arrive with their phases.
        </p>

        <section className="mt-8">
          <h2 className="mb-1 text-[0.6875rem] font-medium tracking-wide text-ink-3 uppercase">
            Appearance
          </h2>

          <SettingRow
            title="Theme"
            description={
              settings.theme === 'system'
                ? `Following your system — currently ${resolved}`
                : 'Overrides your system setting'
            }
          >
            <Segmented<ThemePreference>
              label="Theme"
              value={settings.theme}
              onChange={(theme) => void patch({ theme })}
              options={[
                { value: 'light', label: 'Light', icon: <Sun size={13} /> },
                { value: 'dark', label: 'Dark', icon: <Moon size={13} /> },
                { value: 'system', label: 'System', icon: <MonitorCog size={13} /> }
              ]}
            />
          </SettingRow>

          <SettingRow
            title="Animations"
            description="Reduced halves durations and disables 3D. Off removes all motion."
          >
            <Segmented<MotionPreference>
              label="Animations"
              value={settings.motion}
              onChange={(motion) => void patch({ motion })}
              options={[
                { value: 'full', label: 'Full' },
                { value: 'reduced', label: 'Reduced' },
                { value: 'off', label: 'Off' }
              ]}
            />
          </SettingRow>

          <SettingRow title="Grid density" description="Applies to the Library and Frames grids.">
            <Segmented<Density>
              label="Grid density"
              value={settings.density}
              onChange={(density) => void patch({ density })}
              options={[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'default', label: 'Default' },
                { value: 'compact', label: 'Compact' }
              ]}
            />
          </SettingRow>
        </section>

        <section className="mt-10">
          <h2 className="mb-1 text-[0.6875rem] font-medium tracking-wide text-ink-3 uppercase">
            About
          </h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 py-3 text-[0.8125rem]">
            <dt className="text-ink-3">Version</dt>
            <dd className="font-mono text-ink-2">{info?.version ?? '—'}</dd>
            <dt className="text-ink-3">Electron</dt>
            <dd className="font-mono text-ink-2">{info?.electron ?? '—'}</dd>
            <dt className="text-ink-3">Chromium</dt>
            <dd className="font-mono text-ink-2">{info?.chrome ?? '—'}</dd>
          </dl>
        </section>
      </div>
    </div>
  )
}
