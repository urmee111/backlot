import { Button } from '@/components/ui/Button'
import { EmptyState, FloatingCard } from '@/components/ui/Feedback'

/**
 * Nine empty states are specified; these are the four that exist before their
 * phases land. Each follows the same shape — visual, display headline, one line
 * of body, one primary action. Never a shrug.
 */

export function Frames(): React.JSX.Element {
  return (
    <EmptyState
      visual={<FloatingCard tone="blush" />}
      headline="No frames yet"
      body="Open a video and grab a frame, or drop images in. Frames land here with their colour palette extracted."
      action={<Button disabled>Open a video</Button>}
    />
  )
}

export function Favorites(): React.JSX.Element {
  return (
    <EmptyState
      visual={<FloatingCard tone="terra" />}
      headline="Nothing starred"
      body="Press F on any item to star it. Starred items collect here across every source and collection."
    />
  )
}

export function Collections(): React.JSX.Element {
  return (
    <EmptyState
      visual={<FloatingCard tone="mauve" />}
      headline="No collections"
      body="Collections nest like folders and hold anything — videos, frames, whole boards. A saved filter becomes a smart collection."
      action={
        <>
          <Button variant="primary" disabled>
            New collection
          </Button>
          <Button disabled>Save a filter</Button>
        </>
      }
    />
  )
}

export function Boards(): React.JSX.Element {
  return (
    <EmptyState
      visual={<FloatingCard tone="blush" />}
      headline="No boards"
      body="A board is a table you lay references out on — columns, notes, music, nested boards. Export one straight to a deck."
      action={
        <>
          <Button variant="primary" disabled>
            New board
          </Button>
          <Button disabled>Start from a template</Button>
        </>
      }
    />
  )
}
