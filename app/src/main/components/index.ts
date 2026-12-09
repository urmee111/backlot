import { app } from 'electron'
import { join } from 'node:path'
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import type { ComponentId, ComponentInfo, ComponentState, ComponentsSnapshot } from '@shared/components'
import { COMPONENTS, specFor, parsePins, type PinFile } from './manifest'
import { downloadVerified, ChecksumMismatchError, DownloadCancelledError } from './download'
import { installComponent, exists } from './install'
import rawPins from './pins.json'

/**
 * Component installation, orchestrated.
 *
 * Components live in userData, not in the library folder. They are
 * machine-and-architecture specific, while a library folder is meant to be
 * portable — copying a library to a Mac should not carry Windows executables
 * with it, and two libraries on one machine should share one ffmpeg.
 */

const PINS: PinFile = parsePins(rawPins)

let componentsRoot: string | null = null
let registry: Partial<Record<ComponentId, InstalledRecord>> = {}
let states = new Map<ComponentId, ComponentState>()
const controllers = new Map<ComponentId, AbortController>()

type Listener = (id: ComponentId, state: ComponentState) => void
const listeners = new Set<Listener>()

interface InstalledRecord {
  version: string
  sha256: string
  installedAt: string
  executable: string
  reportedVersion: string
}

export function onComponentChange(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function setState(id: ComponentId, state: ComponentState): void {
  states.set(id, state)
  for (const listener of listeners) listener(id, state)
}

function root(): string {
  componentsRoot ??= join(app.getPath('userData'), 'components')
  return componentsRoot
}

function registryPath(): string {
  return join(root(), 'installed.json')
}

function cachePath(id: ComponentId): string {
  return join(root(), '.cache', `${id}.download`)
}

/** Call once at startup, before any snapshot is served. */
export async function initComponents(): Promise<void> {
  await mkdir(root(), { recursive: true })
  registry = await loadRegistry()
  states = new Map()

  for (const spec of COMPONENTS) {
    const record = registry[spec.id]
    const pin = PINS[spec.id]

    if (record) {
      // Verify the executable is still on disk. Antivirus quarantine and
      // "free up space" tools both delete things out from under us, and a
      // registry entry pointing at a missing file is worse than no entry.
      if (await exists(record.executable)) {
        // A pin bump means the installed copy is outdated, not broken.
        if (pin && pin.version !== record.version) {
          setState(spec.id, { status: 'missing' })
        } else {
          setState(spec.id, {
            status: 'ready',
            version: record.reportedVersion || record.version,
            installedAt: record.installedAt
          })
        }
        continue
      }
      delete registry[spec.id]
      await saveRegistry()
    }

    setState(spec.id, pin ? { status: 'missing' } : { status: 'blocked', reason: blockedReason(spec.id) })
  }
}

function blockedReason(id: ComponentId): string {
  const spec = specFor(id)
  return (
    `${spec.name} has no pinned checksum in this build, so Backlot will not download it. ` +
    `This is a packaging problem, not something you can fix here — run ` +
    `"npm run pin:components" and rebuild.`
  )
}

async function loadRegistry(): Promise<Partial<Record<ComponentId, InstalledRecord>>> {
  try {
    const raw = JSON.parse(await readFile(registryPath(), 'utf8')) as unknown
    if (typeof raw !== 'object' || raw === null) return {}
    const out: Partial<Record<ComponentId, InstalledRecord>> = {}
    for (const spec of COMPONENTS) {
      const r = (raw as Record<string, unknown>)[spec.id]
      if (
        typeof r === 'object' &&
        r !== null &&
        typeof (r as InstalledRecord).executable === 'string' &&
        typeof (r as InstalledRecord).version === 'string'
      ) {
        out[spec.id] = r as InstalledRecord
      }
    }
    return out
  } catch {
    return {}
  }
}

async function saveRegistry(): Promise<void> {
  const tmp = `${registryPath()}.tmp`
  await writeFile(tmp, JSON.stringify(registry, null, 2), 'utf8')
  const { rename } = await import('node:fs/promises')
  await rename(tmp, registryPath())
}

export function snapshot(): ComponentsSnapshot {
  const components: ComponentInfo[] = COMPONENTS.map((spec) => {
    const pin = PINS[spec.id]
    const state = states.get(spec.id) ?? { status: 'missing' as const }
    return {
      id: spec.id,
      name: spec.name,
      purpose: spec.purpose,
      version: pin?.version ?? spec.version,
      approxBytes: pin?.bytes ?? spec.approxBytes,
      required: spec.required,
      state
    }
  })

  const readyToWork = components
    .filter((c) => c.required)
    .every((c) => c.state.status === 'ready')

  const totalRemainingBytes = components
    .filter((c) => c.state.status !== 'ready' && c.state.status !== 'blocked')
    .reduce((sum, c) => sum + c.approxBytes, 0)

  return { components, readyToWork, totalRemainingBytes }
}

export function cancel(id: ComponentId): void {
  controllers.get(id)?.abort()
}

export function cancelAll(): void {
  for (const controller of controllers.values()) controller.abort()
}

/**
 * Download, verify and install one component.
 *
 * Never throws for an expected failure — the outcome is reported through state
 * so the UI can offer a retry. A thrown error here would surface as a raw IPC
 * rejection in the middle of the wizard.
 */
export async function install(id: ComponentId): Promise<ComponentState> {
  const spec = specFor(id)
  const pin = PINS[id]

  if (!pin) {
    const state: ComponentState = { status: 'blocked', reason: blockedReason(id) }
    setState(id, state)
    return state
  }

  if (controllers.has(id)) return states.get(id) ?? { status: 'queued' }

  const controller = new AbortController()
  controllers.set(id, controller)
  setState(id, { status: 'queued' })

  const downloadPath = cachePath(id)

  try {
    // Fetch exactly the URL the digest was taken from, rather than rebuilding
    // it from the template and hoping the two agree. Publishers rename release
    // assets, so a reconstructed URL can point at a different file than the one
    // that was reviewed and pinned. pins.json is committed and reviewed; the
    // template is documentation.
    const url = pin.url

    await downloadVerified({
      url,
      dest: downloadPath,
      sha256: pin.sha256,
      expectedBytes: pin.bytes,
      signal: controller.signal,
      onProgress: ({ receivedBytes, totalBytes, bytesPerSecond }) => {
        setState(id, { status: 'downloading', receivedBytes, totalBytes, bytesPerSecond })
      }
    })

    setState(id, { status: 'installing' })
    const result = await installComponent(spec, downloadPath, root())

    registry[id] = {
      version: pin.version,
      sha256: pin.sha256,
      installedAt: new Date().toISOString(),
      executable: result.executablePath,
      reportedVersion: result.reportedVersion
    }
    await saveRegistry()

    // The cached archive is large and useless once installed.
    await rm(downloadPath, { force: true })

    const state: ComponentState = {
      status: 'ready',
      version: result.reportedVersion || pin.version,
      installedAt: registry[id]!.installedAt
    }
    setState(id, state)
    return state
  } catch (err) {
    const state = failureState(err)
    setState(id, state)
    return state
  } finally {
    controllers.delete(id)
  }
}

function failureState(err: unknown): ComponentState {
  if (err instanceof DownloadCancelledError) {
    // Cancelling leaves the .part file, so resuming is cheap.
    return { status: 'missing' }
  }
  if (err instanceof ChecksumMismatchError) {
    return { status: 'failed', reason: err.message, resumable: false }
  }
  const message = err instanceof Error ? err.message : 'The download failed.'
  // Network-shaped failures are worth retrying; a bad archive layout is not.
  const resumable = /network|fetch|socket|ENOTFOUND|ECONN|ETIMEDOUT|timed out|502|503|504/i.test(
    message
  )
  return { status: 'failed', reason: message, resumable }
}

/**
 * Install everything that is missing, one at a time.
 *
 * Sequential on purpose: these are large downloads and the user is watching a
 * progress bar. Three parallel downloads on a domestic connection finish no
 * sooner and make every individual bar crawl.
 */
export async function installAll(): Promise<ComponentsSnapshot> {
  for (const spec of COMPONENTS) {
    const state = states.get(spec.id)
    if (state?.status === 'ready' || state?.status === 'blocked') continue
    await install(spec.id)
  }
  return snapshot()
}

/** Absolute path to a ready component's executable, or null. */
export function executablePath(id: ComponentId): string | null {
  const record = registry[id]
  if (!record) return null
  return states.get(id)?.status === 'ready' ? record.executable : null
}
