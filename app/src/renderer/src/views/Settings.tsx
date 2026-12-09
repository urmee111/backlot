import { useCallback, useEffect, useState } from 'react'
import { Sun, Moon, MonitorCog, FolderOpen, DatabaseBackup, RefreshCw } from 'lucide-react'
import { Segmented, SettingRow } from '@/components/ui/Controls'
import { Button } from '@/components/ui/Button'
import { ComponentList, InstallAllButton, useComponents } from '@/components/ComponentList'
import { useUi } from '@/lib/store'
import type { Density, MotionPreference, ThemePreference } from '@shared/ipc'
import { formatBytes, type LibraryStats, type Tier, type TierSummary } from '@shared/library'

export function Settings(): React.JSX.Element {
  const settings = useUi((s) => s.settings)
  const resolved = useUi((s) => s.resolvedTheme)
  const status = useUi((s) => s.libraryStatus)
  const patch = useUi((s) => s.patchSettings)
  const setLibraryStatus = useUi((s) => s.setLibraryStatus)

  const [info, setInfo] = useState<{ version: string; electron: string; chrome: string } | null>(null)
  const [stats, setStats] = useState<LibraryStats | null>(null)
  const [tiers, setTiers] = useState<TierSummary[]>([])
  const [backupNote, setBackupNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const { snapshot: componentsSnapshot, refresh: refreshComponents } = useComponents()

  const loadStats = useCallback(async (): Promise<void> => {
    setStats(await window.api.invoke('library:stats'))
  }, [])

  useEffect(() => {
    void window.api.invoke('app:info').then(setInfo)
    void window.api.invoke('hardware:tiers').then(setTiers)
    void loadStats()
  }, [loadStats])

  const changeFolder = async (): Promise<void> => {
    const picked = await window.api.invoke('library:pick-folder')
    if (!picked) return
    setBusy(true)
    try {
      setLibraryStatus(await window.api.invoke('library:open', { path: picked }))
      await loadStats()
    } finally {
      setBusy(false)
    }
  }

  const backup = async (): Promise<void> => {
    setBusy(true)
    setBackupNote(null)
    try {
      const result = await window.api.invoke('library:backup-now')
      setBackupNote(`Backed up ${formatBytes(result.bytes)}`)
      await loadStats()
    } catch (err) {
      setBackupNote(err instanceof Error ? err.message : 'Backup failed.')
    } finally {
      setBusy(false)
    }
  }

  const root = status.state === 'open' ? status.root : null

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl px-8 py-8">
        <h1 className="font-display text-[1.625rem] tracking-[-0.015em] text-ink">Settings</h1>
        <p className="mt-1 text-[0.8125rem] text-ink-3">
          Downloads, AI helper, Extension and Privacy arrive with their phases.
        </p>

        {/* ---------------------------------------------------------------- */}
        <section className="mt-8">
          <h2 className="mb-1 text-[0.6875rem] font-medium tracking-wide text-ink-3 uppercase">
            Library
          </h2>

          <SettingRow
            title="Location"
            description={root ?? 'No library is open.'}
          >
            <div className="flex gap-2">
              <Button
                size="sm"
                icon={<FolderOpen size={14} />}
                disabled={!root}
                onClick={() => void window.api.invoke('library:reveal')}
              >
                Show
              </Button>
              <Button size="sm" disabled={busy} onClick={() => void changeFolder()}>
                Change
              </Button>
            </div>
          </SettingRow>

          <SettingRow
            title="Backups"
            description={
              stats
                ? `${stats.backupCount} kept in the library folder. Backlot also backs up automatically before any upgrade.`
                : 'Backlot backs up automatically before any upgrade.'
            }
          >
            <div className="flex items-center gap-2">
              {backupNote ? (
                <span className="text-[0.75rem] text-ink-3">{backupNote}</span>
              ) : null}
              <Button
                size="sm"
                icon={<DatabaseBackup size={14} />}
                disabled={!root || busy}
                onClick={() => void backup()}
              >
                Back up now
              </Button>
            </div>
          </SettingRow>

          {status.state === 'open' ? (
            <SettingRow
              title="Database"
              description={`Schema version ${status.schemaVersion} · ${String(status.journalMode).toUpperCase()} journal`}
            >
              <span className="font-mono text-[0.75rem] text-ink-3">
                {formatBytes(stats?.databaseBytes)}
              </span>
            </SettingRow>
          ) : null}
        </section>

        {/* ---------------------------------------------------------------- */}
        <section className="mt-10">
          <h2 className="mb-1 text-[0.6875rem] font-medium tracking-wide text-ink-3 uppercase">
            Analysis
          </h2>

          <SettingRow
            title="Effort"
            description={
              tiers.find((t) => t.tier === settings.tier)?.summary ??
              'How accurate transcription and tagging are, and how long they take.'
            }
          >
            <Segmented<Tier>
              label="Analysis effort"
              value={settings.tier ?? 'standard'}
              onChange={(tier) => void patch({ tier })}
              options={
                tiers.length > 0
                  ? tiers.map((t) => ({ value: t.tier, label: t.label }))
                  : [{ value: 'standard' as Tier, label: 'Balanced' }]
              }
            />
          </SettingRow>
        </section>

        {/* ---------------------------------------------------------------- */}
        <section className="mt-10">
          <h2 className="mb-1 flex items-center gap-2 text-[0.6875rem] font-medium tracking-wide text-ink-3 uppercase">
            Storage
            <button
              type="button"
              aria-label="Refresh storage figures"
              className="text-ink-3 transition-colors hover:text-ink"
              onClick={() => void loadStats()}
            >
              <RefreshCw size={12} />
            </button>
          </h2>

          {stats ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 py-3 text-[0.8125rem]">
              <dt className="text-ink-3">Items</dt>
              <dd className="text-ink-2">
                {stats.itemCount.toLocaleString()}
                {stats.deletedCount > 0 ? (
                  <span className="text-ink-3"> · {stats.deletedCount.toLocaleString()} in trash</span>
                ) : null}
              </dd>
              <dt className="text-ink-3">Media</dt>
              <dd className="font-mono text-ink-2">{formatBytes(stats.mediaBytes)}</dd>
              <dt className="text-ink-3">Thumbnails</dt>
              <dd className="font-mono text-ink-2">{formatBytes(stats.derivedBytes)}</dd>
              <dt className="text-ink-3">Tags</dt>
              <dd className="text-ink-2">{stats.tagCount.toLocaleString()}</dd>
              <dt className="text-ink-3">Collections</dt>
              <dd className="text-ink-2">{stats.collectionCount.toLocaleString()}</dd>
              <dt className="text-ink-3">Boards</dt>
              <dd className="text-ink-2">{stats.boardCount.toLocaleString()}</dd>
              <dt className="text-ink-3">Free on drive</dt>
              <dd className="font-mono text-ink-2">{formatBytes(stats.freeBytes)}</dd>
            </dl>
          ) : (
            <p className="py-3 text-[0.8125rem] text-ink-3">No library is open.</p>
          )}
        </section>

        {/* ---------------------------------------------------------------- */}
        <section className="mt-10">
          <h2 className="mb-1 text-[0.6875rem] font-medium tracking-wide text-ink-3 uppercase">
            Tools
          </h2>
          <p className="mb-3 text-[0.75rem] leading-relaxed text-ink-3">
            Downloaded once and kept on this machine. Each download is checked
            against a known checksum before it is installed.
          </p>
          {componentsSnapshot ? (
            <>
              <ComponentList
                components={componentsSnapshot.components}
                onChanged={() => void refreshComponents()}
              />
              <div className="mt-3">
                <InstallAllButton
                  snapshot={componentsSnapshot}
                  onDone={() => void refreshComponents()}
                  label="Download missing"
                />
              </div>
            </>
          ) : (
            <p className="py-3 text-[0.8125rem] text-ink-3">Checking…</p>
          )}
        </section>

        {/* ---------------------------------------------------------------- */}
        <section className="mt-10">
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

        {/* ---------------------------------------------------------------- */}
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
