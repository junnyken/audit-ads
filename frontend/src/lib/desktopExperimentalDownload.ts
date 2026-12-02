import { resolveApiUrl } from './api'

const releasePath = '/api/v1/extension/desktop-release'
// Matches issue_desktop_download_ticket: base64url JSON + SHA-256 HMAC hex.
export function validateDesktopTicket(value: unknown): URL {
  if (!value || typeof value !== 'object') throw new Error('Invalid ticket response')
  const ticket = value as Record<string, unknown>
  if (typeof ticket.download_path !== 'string' || ticket.expires_in_seconds !== 120 ||
      typeof ticket.version !== 'string' || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(ticket.version) ||
      typeof ticket.canary_id !== 'string' || !ticket.canary_id || ticket.canary_id.length > 256 ||
      ticket.filename !== 'AdsOps-Desktop-Pro-latest.zip') throw new Error('Invalid ticket response')
  const base = new URL(resolveApiUrl(releasePath), window.location.origin)
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password ||
      base.pathname !== releasePath || base.search || base.hash) throw new Error('Invalid API configuration')
  // Require the exact relative path emitted by the backend, with one bounded ticket.
  if (!/^\/api\/v1\/extension\/desktop-release\?ticket=[A-Za-z0-9_-]{1,2048}\.[a-f0-9]{64}$/.test(ticket.download_path)) throw new Error('Invalid download path')
  const url = new URL(ticket.download_path, base.origin)
  if (url.origin !== base.origin || url.pathname !== releasePath || url.hash || url.username || url.password) throw new Error('Invalid download URL')
  return url
}

export async function downloadExperimentalZip(ticket: unknown): Promise<void> {
  const url = validateDesktopTicket(ticket)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 120_000)
  let objectUrl: string | undefined
  try {
    // Ticket only: never forward the login bearer, cookies, or follow redirects.
    const response = await fetch(url, { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: controller.signal })
    if (!response.ok || !response.body) throw new Error('Download failed')
    const limit = 256 * 1024 * 1024
    if (Number(response.headers.get('Content-Length')) > limit) throw new Error('Download too large')
    const reader = response.body.getReader()
    const chunks: Uint8Array<ArrayBuffer>[] = []
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) { await reader.cancel(); throw new Error('Download too large') }
      chunks.push(new Uint8Array(value))
    }
    if (!size) throw new Error('Empty download')
    objectUrl = URL.createObjectURL(new Blob(chunks, { type: 'application/zip' }))
    const anchor = document.createElement('a')
    anchor.href = objectUrl
    anchor.download = 'AdsOps-Desktop-Pro-latest.zip'
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    clearTimeout(timer)
    controller.abort()
    if (objectUrl) { const released = objectUrl; setTimeout(() => URL.revokeObjectURL(released), 1000) }
  }
}
