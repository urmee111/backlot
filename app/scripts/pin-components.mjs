#!/usr/bin/env node
/**
 * Record the exact sha256 of every external component Backlot downloads.
 *
 * Run this when bumping a component version, then REVIEW THE DIFF before
 * committing. This file is the integrity boundary for every executable the app
 * fetches and runs on a user's machine: if a pin is wrong, verification is
 * meaningless, and the failure mode is a trojaned ffmpeg.exe in a studio.
 *
 *   npm run pin:components              # pin everything
 *   npm run pin:components -- ytdlp     # pin one component
 *
 * It downloads each file in full, because a digest can only come from the
 * actual bytes. Expect it to move ~130 MB.
 */

import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const COMPONENTS_DIR = join(here, '..', 'src', 'main', 'components')
const PINS_PATH = join(COMPONENTS_DIR, 'pins.json')
const SPECS_PATH = join(COMPONENTS_DIR, 'components.json')

/**
 * Timeouts.
 *
 * CONNECT_TIMEOUT_MS bounds getting the response headers. STALL_TIMEOUT_MS
 * bounds the gap BETWEEN chunks, not the whole transfer — a 92 MB archive on a
 * slow line is healthy and must not be killed just for taking a while, which
 * is what a single whole-request timeout did. Only an actually stalled
 * connection should fail.
 */
const CONNECT_TIMEOUT_MS = 60_000
const STALL_TIMEOUT_MS = 90_000

/**
 * Read the specs from the same JSON the app reads, so the two cannot disagree.
 *
 * This used to scrape manifest.ts with a regex. Don't go back to that: the
 * pattern strings came through with their escaping doubled, so `^yt-dlp\.exe$`
 * became a pattern matching a literal backslash and quietly failed to match an
 * asset list that plainly contained yt-dlp.exe.
 */
async function readSpecs() {
  const parsed = JSON.parse(await readFile(SPECS_PATH, 'utf8'))
  if (!Array.isArray(parsed.components)) {
    throw new Error(`${SPECS_PATH} has no "components" array`)
  }
  return parsed.components
}

/**
 * Resolve a concrete release tag AND the real asset URL.
 *
 * The asset URL comes from the release's own asset list rather than from a
 * filename guess. Publishers rename assets between releases — guessing is how
 * the first version of this script produced a 404 for gallery-dl while
 * resolving its tag perfectly well.
 */
async function resolveGithubAsset(repo, tagPattern, assetPattern) {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=30`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Backlot-pin-script' },
    signal: AbortSignal.timeout(CONNECT_TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for ${repo}`)

  const releases = await response.json()
  if (!Array.isArray(releases) || releases.length === 0) {
    throw new Error(`${repo} has no releases`)
  }

  const tagRe = tagPattern ? new RegExp(tagPattern) : null
  const assetRe = assetPattern ? new RegExp(assetPattern) : null

  const candidates = releases.filter(
    (r) => !r.draft && !r.prerelease && (!tagRe || tagRe.test(r.tag_name))
  )
  if (candidates.length === 0) {
    throw new Error(
      `no release in the latest 30 of ${repo} matched /${tagPattern}/ ` +
        `(saw: ${releases.slice(0, 5).map((r) => r.tag_name).join(', ')})`
    )
  }

  for (const release of candidates) {
    const assets = release.assets ?? []
    const match = assetRe ? assets.find((a) => assetRe.test(a.name)) : assets[0]
    if (match) {
      return { version: release.tag_name, url: match.browser_download_url, bytes: match.size }
    }
  }

  const sample = (candidates[0].assets ?? []).slice(0, 8).map((a) => a.name)
  throw new Error(
    `no asset in ${repo}@${candidates[0].tag_name} matched /${assetPattern}/ ` +
      `(saw: ${sample.join(', ') || 'none'})`
  )
}

async function hashUrl(url, expectedBytes) {
  // One controller for the whole request, armed by a timer that is reset on
  // every chunk. Progress keeps it alive; silence kills it.
  const controller = new AbortController()
  let stallTimer
  const arm = () => {
    clearTimeout(stallTimer)
    stallTimer = setTimeout(
      () => controller.abort(new Error(`no data for ${STALL_TIMEOUT_MS / 1000}s`)),
      STALL_TIMEOUT_MS
    )
  }

  arm()
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'Backlot-pin-script', Accept: '*/*' },
      redirect: 'follow',
      signal: controller.signal
    })
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
    if (!response.body) throw new Error('empty response body')

    const total = Number(response.headers.get('content-length')) || expectedBytes || 0
    const hash = createHash('sha256')
    let bytes = 0
    let lastLog = 0
    const startedAt = Date.now()

    for await (const chunk of response.body) {
      arm()
      hash.update(chunk)
      bytes += chunk.length
      if (bytes - lastLog > 5 * 1024 * 1024) {
        lastLog = bytes
        const mb = (bytes / 1024 / 1024).toFixed(0)
        const pct = total ? ` (${Math.round((bytes / total) * 100)}%)` : ''
        const kbs = Math.round(bytes / 1024 / Math.max(1, (Date.now() - startedAt) / 1000))
        process.stdout.write(`    ${mb} MB${pct} at ${kbs} KB/s\n`)
      }
    }

    if (bytes === 0) throw new Error('downloaded zero bytes')
    return { sha256: hash.digest('hex'), bytes, finalUrl: url }
  } finally {
    clearTimeout(stallTimer)
  }
}

async function main() {
  const only = process.argv.slice(2).filter((a) => !a.startsWith('-'))
  const specs = await readSpecs()
  const targets = only.length > 0 ? specs.filter((s) => only.includes(s.id)) : specs

  if (targets.length === 0) {
    console.error(`Nothing to pin. Known components: ${specs.map((s) => s.id).join(', ')}`)
    process.exit(1)
  }

  let existing = {}
  try {
    existing = JSON.parse(await readFile(PINS_PATH, 'utf8'))
  } catch {
    // First run.
  }

  const pins = { ...existing }
  const failures = []

  for (const spec of targets) {
    console.log(`\n${spec.name} (${spec.id})`)
    try {
      let version = spec.version
      let url
      // The release feed reports the asset size, which gives the progress line
      // a percentage before any bytes arrive.
      let expectedBytes

      if (spec.githubRepo) {
        const resolved = await resolveGithubAsset(
          spec.githubRepo,
          spec.tagPattern,
          spec.assetPattern
        )
        version = resolved.version
        url = resolved.url
        expectedBytes = resolved.bytes
      } else {
        url = spec.urlTemplate.replaceAll('{version}', version)
      }

      console.log(`  version ${version}`)
      console.log(`  ${url}`)

      const { sha256, bytes } = await hashUrl(url, expectedBytes)

      pins[spec.id] = {
        version,
        sha256,
        bytes,
        url,
        pinnedAt: new Date().toISOString()
      }

      const changed = existing[spec.id]?.sha256 !== sha256
      console.log(`  sha256 ${sha256}`)
      console.log(`  ${(bytes / 1024 / 1024).toFixed(1)} MB  ${changed ? '** CHANGED **' : '(unchanged)'}`)
    } catch (err) {
      console.error(`  FAILED: ${err.message}`)
      failures.push({ id: spec.id, message: err.message })
    }
  }

  // Keep the explanatory comment at the top of the file.
  pins._comment =
    existing._comment ??
    'Generated by `npm run pin:components`. Do not edit by hand. Each entry pins a download to an exact sha256; components without a valid pin here are refused at install time by design.'

  await writeFile(PINS_PATH, `${JSON.stringify(pins, null, 2)}\n`, 'utf8')
  console.log(`\nWrote ${PINS_PATH}`)

  if (failures.length > 0) {
    console.error(`\n${failures.length} component(s) could not be pinned:`)
    for (const f of failures) console.error(`  - ${f.id}: ${f.message}`)
    console.error(
      '\nThose components stay unpinned, and the app will refuse to download them.\n' +
        'That is the intended behaviour: better a blocked feature than an unverified executable.'
    )
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
