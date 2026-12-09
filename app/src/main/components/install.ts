import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, rm, rename, readdir, copyFile, access } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { ComponentSpec } from './manifest'

const run = promisify(execFile)

/**
 * Turning a downloaded file into an installed component.
 *
 * The interesting part is archive safety. A zip entry named `..\..\Windows\
 * System32\foo.dll` extracted naively writes outside the target directory —
 * "zip slip". Entries are therefore validated BEFORE extraction, not after,
 * because after is too late.
 *
 * Extraction uses `tar.exe`, which ships with Windows 10 1803 and later and
 * handles zip. That avoids adding a native zip dependency, and avoids
 * PowerShell's Expand-Archive, which is slow and awkward to make atomic.
 */

export class UnsafeArchiveError extends Error {
  constructor(readonly entry: string) {
    super(`This archive contains an unsafe path and was rejected: ${entry}`)
    this.name = 'UnsafeArchiveError'
  }
}

/**
 * Is this archive entry safe to extract?
 *
 * Pure, and exported so every nasty case can be tested without building
 * malicious zip files.
 */
export function isSafeArchivePath(entry: string): boolean {
  if (entry.length === 0) return false
  // Absolute, either POSIX or Windows.
  if (entry.startsWith('/') || entry.startsWith('\\')) return false
  if (/^[a-zA-Z]:/.test(entry)) return false
  // UNC.
  if (entry.startsWith('\\\\') || entry.startsWith('//')) return false
  // A NUL truncates the path inside Windows APIs.
  if (entry.includes('\u0000')) return false

  // Any traversal segment, under either separator.
  const segments = entry.split(/[\\/]+/)
  if (segments.some((s) => s === '..')) return false

  // Windows drops trailing dots and spaces, so "evil. " can resolve to "evil".
  if (segments.some((s) => /[. ]$/.test(s) && s !== '.' && s !== '..')) return false

  return true
}

/** Confirm a resolved destination really is inside the target directory. */
export function isInsideDir(dir: string, candidate: string): boolean {
  const root = resolve(dir)
  const target = resolve(candidate)
  if (target === root) return true
  const withSep = root.endsWith(sep) ? root : root + sep
  return target.toLowerCase().startsWith(withSep.toLowerCase())
}

/** List an archive's entries without extracting anything. */
export async function listArchive(archivePath: string): Promise<string[]> {
  const { stdout } = await run('tar', ['-tf', archivePath], {
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024
  })
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

/**
 * Extract, having first checked every entry.
 *
 * `targetDir` must not already exist: callers extract to a staging directory so
 * a failure never leaves a half-replaced install.
 */
export async function extractArchive(archivePath: string, targetDir: string): Promise<string[]> {
  const entries = await listArchive(archivePath)

  for (const entry of entries) {
    if (!isSafeArchivePath(entry)) throw new UnsafeArchiveError(entry)
    if (!isInsideDir(targetDir, join(targetDir, entry))) throw new UnsafeArchiveError(entry)
  }

  await mkdir(targetDir, { recursive: true })
  await run('tar', ['-xf', archivePath, '-C', targetDir], {
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024
  })

  return entries
}

/**
 * Some publishers wrap a zip in a single top-level folder whose name carries
 * the version (ffmpeg-7.1-essentials_build/). Strip it so callers can rely on
 * a stable layout like `bin/ffmpeg.exe` regardless of version.
 *
 * Returns the directory to treat as the component root.
 */
export async function stripSingleRoot(dir: string): Promise<string> {
  const entries = await readdir(dir, { withFileTypes: true })
  const visible = entries.filter((e) => !e.name.startsWith('.'))
  if (visible.length === 1 && visible[0]!.isDirectory()) {
    return join(dir, visible[0]!.name)
  }
  return dir
}

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK)
    return true
  } catch {
    return false
  }
}

export interface InstallResult {
  installDir: string
  executablePath: string
  /** Whatever the tool printed for its version flag, trimmed. */
  reportedVersion: string
}

/**
 * Place a downloaded payload into its final home.
 *
 * Staged then swapped: the live directory is only replaced once the new one is
 * complete, so an interrupted install leaves the previous version working
 * rather than a broken half-install.
 */
export async function installComponent(
  spec: ComponentSpec,
  downloadedPath: string,
  componentsRoot: string
): Promise<InstallResult> {
  const installDir = join(componentsRoot, spec.id)
  const staging = `${installDir}.incoming`
  const previous = `${installDir}.old`

  await rm(staging, { recursive: true, force: true })
  await rm(previous, { recursive: true, force: true })

  if (spec.archive === 'zip') {
    await extractArchive(downloadedPath, staging)

    if (spec.stripRoot) {
      const root = await stripSingleRoot(staging)
      if (root !== staging) {
        // Lift the inner folder out, then swap it in as the staging directory.
        // Done via a sibling path because a directory cannot be renamed into
        // its own parent while that parent still exists.
        const lifted = `${installDir}.lifted`
        await rm(lifted, { recursive: true, force: true })
        await rename(root, lifted)
        await rm(staging, { recursive: true, force: true })
        await rename(lifted, staging)
      }
    }
  } else {
    await mkdir(staging, { recursive: true })
    await copyFile(downloadedPath, join(staging, spec.executable))
  }

  const stagedExecutable = join(staging, spec.executable)
  if (!(await exists(stagedExecutable))) {
    await rm(staging, { recursive: true, force: true })
    throw new Error(
      `${spec.name} downloaded correctly but ${spec.executable} was not where it was expected. ` +
        `The publisher may have changed the archive layout.`
    )
  }

  // Swap.
  if (await exists(installDir)) await rename(installDir, previous)
  await rename(staging, installDir)
  await rm(previous, { recursive: true, force: true })

  const executablePath = join(installDir, spec.executable)
  const reportedVersion = await probeVersion(executablePath, spec.versionArg)

  return { installDir, executablePath, reportedVersion }
}

/**
 * Run the tool once to confirm it actually executes.
 *
 * Worth doing: a correct checksum proves the bytes are right, not that the
 * binary runs on this machine. A missing VC++ runtime or a blocking antivirus
 * shows up here rather than during the user's first download.
 */
export async function probeVersion(executablePath: string, versionArg: string): Promise<string> {
  try {
    const { stdout, stderr } = await run(executablePath, [versionArg], {
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 1024 * 1024
    })
    const text = (stdout || stderr).split(/\r?\n/)[0] ?? ''
    return text.trim()
  } catch (err) {
    throw new Error(
      `The download completed but the program would not run. ` +
        `Antivirus software sometimes blocks newly downloaded executables. ` +
        `(${err instanceof Error ? err.message : 'unknown error'})`
    )
  }
}
