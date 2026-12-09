import { useEffect } from 'react'
import { useUi } from './store'

/**
 * Keeps `libraryStatus` in step with main.
 *
 * Main pushes status changes because it can open or lose a library without the
 * renderer asking: it reopens the last library at startup, and a later phase
 * will notice an unplugged drive. Polling would miss both.
 */
export function useLibrarySync(): void {
  const setLibraryStatus = useUi((s) => s.setLibraryStatus)
  const refresh = useUi((s) => s.refreshLibraryStatus)

  useEffect(() => {
    const off = window.api.on('library:status-changed', setLibraryStatus)
    void refresh()
    return off
  }, [setLibraryStatus, refresh])
}
