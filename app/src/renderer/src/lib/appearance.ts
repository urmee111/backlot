import { useEffect } from 'react'
import { useUi } from './store'

/**
 * Applies the resolved theme and motion preference to <html>, and keeps them in
 * step with the main process.
 *
 * The transition rule matters: the swap animates colour only, for 220ms, and
 * the class is removed when it finishes. Leave transforms in and every card on
 * screen slides during a theme change.
 */

const TRANSITION_MS = 240

let transitionTimer: ReturnType<typeof setTimeout> | undefined

function applyTheme(theme: 'light' | 'dark', animate: boolean): void {
  const el = document.documentElement
  if (el.dataset.theme === theme) return

  if (animate) {
    el.dataset.themeTransition = '1'
    clearTimeout(transitionTimer)
    transitionTimer = setTimeout(() => {
      delete el.dataset.themeTransition
    }, TRANSITION_MS)
  }

  el.dataset.theme = theme
  el.style.colorScheme = theme
}

export function useAppearanceSync(): void {
  const setSettings = useUi((s) => s.setSettings)
  const setResolvedTheme = useUi((s) => s.setResolvedTheme)
  const setWindowState = useUi((s) => s.setWindowState)
  const motion = useUi((s) => s.settings.motion)

  // Initial pull. The preload already painted the correct theme; this syncs
  // React's copy of the state so the Settings UI shows the right selection.
  useEffect(() => {
    let cancelled = false

    void (async () => {
      const [settings, theme, win] = await Promise.all([
        window.api.invoke('settings:get'),
        window.api.invoke('theme:get'),
        window.api.invoke('window:state')
      ])
      if (cancelled) return
      setSettings(settings)
      setResolvedTheme(theme.resolved)
      setWindowState(win)
      applyTheme(theme.resolved, false)
    })()

    return () => {
      cancelled = true
    }
  }, [setSettings, setResolvedTheme, setWindowState])

  // Main process is the source of truth for the resolved theme, including OS
  // changes while the preference is 'system'.
  useEffect(() => {
    const offTheme = window.api.on('theme:changed', (resolved) => {
      setResolvedTheme(resolved)
      applyTheme(resolved, true)
    })
    const offSettings = window.api.on('settings:changed', setSettings)
    const offWindow = window.api.on('window:state-changed', setWindowState)
    return () => {
      offTheme()
      offSettings()
      offWindow()
    }
  }, [setResolvedTheme, setSettings, setWindowState])

  useEffect(() => {
    document.documentElement.dataset.motion = motion
  }, [motion])
}

/**
 * Whether rich motion (3D scenes, springs, stagger) may run.
 *
 * Read this before mounting anything expensive. Under 'off' or an OS reduced-
 * motion setting, a 3D scene must not be created at all — not merely animated
 * more slowly. A parked WebGL context still holds VRAM.
 */
export function useMotionAllowed(): boolean {
  const motion = useUi((s) => s.settings.motion)
  if (motion === 'off') return false
  if (motion === 'reduced') return false
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
