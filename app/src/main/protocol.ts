import { protocol, net } from 'electron'
import { pathToFileURL } from 'node:url'
import { getRoot } from './library/open'
import { resolveInRoot } from './library/paths'

/**
 * The `backlot://` protocol.
 *
 * Why not just load files from disk with file://? Because file:// in a renderer
 * is either blocked or has to be opened up so widely that any XSS becomes a
 * local file read. A custom scheme lets every request be checked against the
 * library root before anything is served.
 *
 * URL shape:  backlot://file/<relative path inside the library>
 *
 * Range requests matter: without them, seeking in a two-hour video forces the
 * whole file through memory. `net.fetch` against a file:// URL handles Range
 * headers natively, which is why this delegates rather than streaming by hand.
 */

export const BACKLOT_SCHEME = 'backlot'

/**
 * Must be called BEFORE app.whenReady(), at module load. `stream: true` is what
 * allows <video> to issue range requests; `standard: true` makes URL parsing
 * behave like http so pathname/host work as expected.
 */
export function registerBacklotScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: BACKLOT_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: false
      }
    }
  ])
}

/** Build a URL the renderer can put in a src attribute. */
export function backlotUrl(relPath: string): string {
  const encoded = relPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `${BACKLOT_SCHEME}://file/${encoded}`
}

export function registerBacklotProtocol(): void {
  protocol.handle(BACKLOT_SCHEME, async (request) => {
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return new Response('Bad request', { status: 400 })
    }

    if (url.host !== 'file') return new Response('Not found', { status: 404 })

    const root = getRoot()
    if (!root) return new Response('No library is open', { status: 503 })

    let relPath: string
    try {
      relPath = decodeURIComponent(url.pathname).replace(/^\/+/, '')
    } catch {
      // A malformed percent-escape would otherwise throw out of the handler.
      return new Response('Bad request', { status: 400 })
    }

    // The single most important line in this file. Without it, a crafted row in
    // the database or an imported board file could read any file the user can.
    const absolute = resolveInRoot(root, relPath)
    if (!absolute) return new Response('Forbidden', { status: 403 })

    try {
      return await net.fetch(pathToFileURL(absolute).toString(), {
        bypassCustomProtocolHandlers: true,
        headers: request.headers,
        method: request.method
      })
    } catch {
      // A missing file is normal: the user may have deleted media in Explorer.
      return new Response('Not found', { status: 404 })
    }
  })
}
