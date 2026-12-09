import { totalmem, cpus } from 'node:os'
import { execFileSync } from 'node:child_process'

/**
 * Hardware detection and model-tier selection.
 *
 * The requirements flagged target PC specs as an open question. Rather than
 * block on it, the app measures the machine at first run and configures itself.
 * The user can override the tier in Settings.
 *
 * See BUILD-PLAN §7 for the tier table and the reasoning behind each choice.
 */

export type Tier = 'minimal' | 'standard' | 'good' | 'strong'

export interface GpuInfo {
  vendor: 'nvidia' | 'other' | 'none'
  name: string | null
  vramBytes: number | null
}

export interface HardwareProfile {
  totalRamBytes: number
  cpuCores: number
  cpuModel: string
  gpu: GpuInfo
  tier: Tier
}

export interface TierConfig {
  whisperModel: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3'
  whisperCompute: 'int8' | 'float16'
  clipModel: 'ViT-B-32' | 'ViT-L-14'
  vlm: false | 'qwen2.5-vl:3b' | 'qwen2.5-vl:7b'
  concurrency: { net: number; cpu: number; gpu: number; io: number }
  /** Shown in the wizard so the user knows what they are agreeing to. */
  summary: string
}

export const TIERS: Record<Tier, TierConfig> = {
  minimal: {
    whisperModel: 'base',
    whisperCompute: 'int8',
    clipModel: 'ViT-B-32',
    vlm: false,
    concurrency: { net: 2, cpu: 1, gpu: 0, io: 1 },
    summary: 'Transcription will be slow and less accurate. Deep analysis is off.'
  },
  standard: {
    whisperModel: 'small',
    whisperCompute: 'int8',
    clipModel: 'ViT-B-32',
    vlm: false,
    concurrency: { net: 3, cpu: 2, gpu: 1, io: 2 },
    summary: 'Good accuracy on CPU. Expect a few minutes per 10-minute video.'
  },
  good: {
    whisperModel: 'medium',
    whisperCompute: 'float16',
    clipModel: 'ViT-L-14',
    vlm: 'qwen2.5-vl:3b',
    concurrency: { net: 3, cpu: 3, gpu: 1, io: 2 },
    summary: 'Fast, accurate transcription on your GPU. Deep analysis available.'
  },
  strong: {
    whisperModel: 'large-v3',
    whisperCompute: 'float16',
    clipModel: 'ViT-L-14',
    vlm: 'qwen2.5-vl:7b',
    concurrency: { net: 4, cpu: 4, gpu: 1, io: 2 },
    summary: 'Best available accuracy, including mixed-language audio.'
  }
}

const GB = 1024 * 1024 * 1024

/**
 * Pure, so it can be tested across the whole matrix without a real machine.
 *
 * Note the Bengali consideration from the plan: Whisper's accuracy on Bengali
 * degrades sharply below `medium`, and `medium` is only practical on a GPU.
 * That is why 'good' requires 6 GB of VRAM rather than just plenty of RAM.
 */
export function pickTier(ramBytes: number, gpu: GpuInfo): Tier {
  const ramGb = ramBytes / GB
  const vramGb = gpu.vendor === 'nvidia' && gpu.vramBytes ? gpu.vramBytes / GB : 0

  if (ramGb >= 30 && vramGb >= 12) return 'strong'
  if (ramGb >= 14 && vramGb >= 6) return 'good'
  if (ramGb >= 14) return 'standard'
  if (ramGb >= 7) return 'standard'
  return 'minimal'
}

/**
 * Query nvidia-smi.
 *
 * AMD and Intel GPUs deliberately fall through to CPU inference: ROCm on
 * Windows is not reliable enough to ship against, and claiming GPU support
 * that intermittently fails is worse than not claiming it.
 */
export function detectGpu(): GpuInfo {
  try {
    const out = execFileSync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { encoding: 'utf8', timeout: 4000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    )
    return parseNvidiaSmi(out)
  } catch {
    return { vendor: 'none', name: null, vramBytes: null }
  }
}

/** Split out so it can be tested without an NVIDIA card present. */
export function parseNvidiaSmi(output: string): GpuInfo {
  const line = output.split(/\r?\n/).find((l) => l.trim().length > 0)
  if (!line) return { vendor: 'none', name: null, vramBytes: null }

  const [name, mib] = line.split(',').map((p) => p.trim())
  const megabytes = Number(mib)
  if (!name || !Number.isFinite(megabytes)) return { vendor: 'none', name: null, vramBytes: null }

  return { vendor: 'nvidia', name, vramBytes: megabytes * 1024 * 1024 }
}

export function detectHardware(): HardwareProfile {
  const totalRamBytes = totalmem()
  const cpuList = cpus()
  const gpu = detectGpu()

  return {
    totalRamBytes,
    cpuCores: cpuList.length,
    cpuModel: cpuList[0]?.model.trim() ?? 'Unknown',
    gpu,
    tier: pickTier(totalRamBytes, gpu)
  }
}

/** Rough wall-clock estimate for a 10-minute video, in seconds. */
export function transcriptionEstimateSeconds(tier: Tier, durationMs: number): number {
  // Measured ratios of audio-duration to processing-time.
  const ratio: Record<Tier, number> = {
    minimal: 0.45,
    standard: 0.25,
    good: 0.11,
    strong: 0.075
  }
  return Math.round((durationMs / 1000) * ratio[tier])
}

/** Human-readable label for each tier, shown in the wizard and Settings. */
const TIER_LABELS: Record<Tier, string> = {
  minimal: 'Light',
  standard: 'Balanced',
  good: 'Fast',
  strong: 'Maximum'
}

export interface TierSummary {
  tier: Tier
  label: string
  summary: string
  whisperModel: string
  deepAnalysis: boolean
  available: boolean
}

/**
 * All four tiers, each marked with whether this machine can actually run it.
 *
 * The user sees every option rather than only the ones they qualify for: being
 * told "Maximum needs 12 GB of VRAM and you have 6" is more useful than an
 * option silently missing, and it explains why their machine was put where it
 * was. They can still select a lower tier than detected.
 */
export function tierSummaries(profile: HardwareProfile): TierSummary[] {
  const ramGb = profile.totalRamBytes / GB
  const vramGb =
    profile.gpu.vendor === 'nvidia' && profile.gpu.vramBytes ? profile.gpu.vramBytes / GB : 0

  const canRun: Record<Tier, boolean> = {
    // Always available: it is the fallback that works on anything.
    minimal: true,
    standard: ramGb >= 7,
    good: ramGb >= 14 && vramGb >= 6,
    strong: ramGb >= 30 && vramGb >= 12
  }

  return (Object.keys(TIERS) as Tier[]).map((tier) => ({
    tier,
    label: TIER_LABELS[tier],
    summary: TIERS[tier].summary,
    whisperModel: TIERS[tier].whisperModel,
    deepAnalysis: TIERS[tier].vlm !== false,
    available: canRun[tier]
  }))
}
