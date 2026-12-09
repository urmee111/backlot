import { useState } from 'react'
import { Lock, HardDriveDownload, ShieldAlert, Unplug, ArrowUpCircle, RefreshCw, FolderOpen } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import type { LibraryErrorKind } from '@shared/library'
import { useUi } from '@/lib/store'

/**
 * What the user sees when the library will not open.
 *
 * Each failure gets its own explanation and its own first action, because the
 * right move genuinely differs: a locked library needs the other window
 * closed, a missing one needs a drive plugged in, and a damaged one needs a
 * restore. A single "something went wrong" screen would strand people.
 */

const COPY: Record<
  LibraryErrorKind,
  { icon: React.ComponentType<{ size?: number; className?: string }>; title: string; hint: string }
> = {
  locked: {
    icon: Lock,
    title: 'This library is already open',
    hint: 'Another Backlot window has it. Close that window, then try again.'
  },
  'too-new': {
    icon: ArrowUpCircle,
    title: 'This library needs a newer Backlot',
    hint: 'It was created by a later version. Update Backlot and it will open normally. Opening it with this version could damage it, so Backlot has not tried.'
  },
  damaged: {
    icon: ShieldAlert,
    title: 'This library is damaged',
    hint: 'The database failed its integrity check. Backlot keeps seven rolling backups inside the library folder — the most recent one can be restored.'
  },
  missing: {
    icon: Unplug,
    title: 'Backlot cannot find this library',
    hint: 'The folder is not there any more. If it lives on an external drive, reconnect it. Otherwise pick a different folder.'
  },
  denied: {
    icon: ShieldAlert,
    title: 'Backlot cannot write to this folder',
    hint: 'Windows is refusing access. Check the folder permissions, or choose somewhere else such as a folder in your user directory.'
  },
  unknown: {
    icon: HardDriveDownload,
    title: 'This library would not open',
    hint: 'Something unexpected stopped Backlot from opening it.'
  }
}

export function LibraryError({
  kind,
  root,
  message
}: {
  kind: LibraryErrorKind
  root: string
  message: string
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const setLibraryStatus = useUi((s) => s.setLibraryStatus)
  const patchSettings = useUi((s) => s.patchSettings)

  const copy = COPY[kind]
  const Icon = copy.icon

  const retry = async (): Promise<void> => {
    setBusy(true)
    try {
      setLibraryStatus(await window.api.invoke('library:open', { path: root }))
    } finally {
      setBusy(false)
    }
  }

  const chooseAnother = async (): Promise<void> => {
    const picked = await window.api.invoke('library:pick-folder')
    if (!picked) return
    setBusy(true)
    try {
      setLibraryStatus(await window.api.invoke('library:open', { path: picked }))
    } finally {
      setBusy(false)
    }
  }

  /** Back to the wizard: clears the remembered root so startup stops retrying. */
  const startOver = async (): Promise<void> => {
    await patchSettings({ libraryRoot: null, wizardCompleted: false })
    setLibraryStatus({ state: 'none' })
  }

  return (
    <div className="flex h-full items-center justify-center bg-app px-8">
      <div className="w-full max-w-lg">
        <div className="flex size-10 items-center justify-center rounded-md border border-line bg-surface">
          <Icon size={18} className="text-warning" />
        </div>

        <h1 className="mt-5 text-[1.25rem] font-semibold tracking-tight text-ink">{copy.title}</h1>
        <p className="mt-2 text-[0.875rem] leading-relaxed text-ink-2">{copy.hint}</p>

        <p className="mt-4 break-all rounded-md border border-line bg-inset px-3 py-2 font-mono text-[0.75rem] text-ink-3">
          {root}
        </p>

        {/* The underlying message, kept visible but secondary — useful in a
            support conversation, not the headline. */}
        {message && message !== copy.hint ? (
          <p className="mt-3 text-[0.75rem] leading-relaxed text-ink-3">{message}</p>
        ) : null}

        <div className="mt-7 flex flex-wrap gap-2">
          {kind !== 'too-new' ? (
            <Button
              variant="primary"
              disabled={busy}
              icon={<RefreshCw size={14} />}
              onClick={() => void retry()}
            >
              Try again
            </Button>
          ) : null}
          <Button disabled={busy} icon={<FolderOpen size={14} />} onClick={() => void chooseAnother()}>
            Choose another folder
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => void startOver()}>
            Start over
          </Button>
        </div>
      </div>
    </div>
  )
}
