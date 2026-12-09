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
const PINS_PATH = join(here, '..', 'src', 'main', 'components', 'pins.json')
const MANIFEST_PATH = join(here, '..', 'src', 'main', 'components', 'manifest.ts')

// Generous: this downloads ~130 MB in full, sometimes over a slow link, and a
// spurious timeout here leaves a component unpinned and therefore disabled.
const TIMEOUT_MS = 20 * 60 * 1000

/**
 * The script reads the specs out of manifest.ts rather than duplicating them,
 * so the two can never disagree. A tiny parse is enough and avoids compiling
 * TypeScript just to run a build script.
 */
async function readSpecs() {
  const source = await readFile(MANIFEST_PATH, 'utf8')
  const body = source.slice(
    source.indexOf('export const COMPONENTS'),
    source.indexOf('export function specFor')
  )

  const specs = []
  for (const block of body.split(/\n  \{\n/).slice(1)) {
    const pick = (key) => {
      const match = block.match(new RegExp(`${key}:\\s*'([^']*)'`))
      return match ? match[1] : undefined
    }
    const id = pick('id')
    if (!id) continue
    specs.push({
      id,
      name: pick('name'),
      version: pick('version'),
      urlTemplate: pick('urlTemplate'),
      githubRepo: pick('githubRepo'),
      tagPattern: pick('tagPattern'),
      assetPattern: pick('assetPattern')
    })
  }
  return specs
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
    signal: AbortSignal.timeout(TIMEOUT_MS)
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

async function hashUrl(url) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'Backlot-pin-script', Accept: '*/*' },
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
  if (!response.body) throw new Error('empty response body')

  const hash = createHash('sha256')
  let bytes = 0
  let lastLog = 0

  for await (const chunk of response.body) {
    hash.update(chunk)
    bytes += chunk.length
    if (bytes - lastLog > 10 * 1024 * 1024) {
      lastLog = bytes
      process.stdout.write(`    ${(bytes / 1024 / 1024).toFixed(0)} MB…\n`)
    }
  }

  if (bytes === 0) throw new Error('downloaded zero bytes')
  return { sha256: hash.digest('hex'), bytes, finalUrl: url }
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

      if (spec.githubRepo) {
        const resolved = await resolveGithubAsset(
          spec.githubRepo,
          spec.tagPattern,
          spec.assetPattern
        )
        version = resolved.version
        url = resolved.url
      } else {
        url = spec.urlTemplate.replaceAll('{version}', version)
      }

      console.log(`  version ${version}`)
      console.log(`  ${url}`)

      const { sha256, bytes } = await hashUrl(url)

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
