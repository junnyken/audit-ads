import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { DesktopReleaseCard } from '../components/DesktopReleaseCard'
import { desktopDownloadEn } from '../i18n/desktopDownload'
import * as apiModule from '../lib/api'
import { downloadExperimentalZip, validateDesktopTicket } from '../lib/desktopExperimentalDownload'
import { ApiError, api } from '../lib/api'

vi.mock('../lib/api', async importOriginal => {
  const original = await importOriginal<typeof import('../lib/api')>()
  return { ...original, api: { get: vi.fn(), post: vi.fn() } }
})
vi.mock('../i18n', () => ({ useI18n: () => ({ t: (key: keyof typeof desktopDownloadEn, vars?: Record<string, string>) => {
  let value: string = desktopDownloadEn[key]
  for (const [name, replacement] of Object.entries(vars ?? {})) value = value.replace(`{${name}}`, replacement)
  return value
} }) }))
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
function mount() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}><DesktopReleaseCard /></QueryClientProvider>)
}
it('shows loading with no automatic ticket request', () => {
  vi.mocked(api.get).mockReturnValue(new Promise(() => {}))
  mount()
  expect(screen.getByText(desktopDownloadEn['desktopDownload.loading'])).toBeInTheDocument()
  expect(api.post).not.toHaveBeenCalled()
})
it.each(['missing', 'unverified', 'checksum_unknown', 'checksum_mismatch'] as const)('blocks %s despite manifest signing and untrusted URL claims', async status => {
  vi.mocked(api.get).mockResolvedValue({ version: '5.1.0', status, available: false, trust_state: 'unverified', authenticode_signed: true, download_url: 'https://evil.invalid/?ticket=secret', sha256: 'a'.repeat(64) })
  mount()
  expect(await screen.findByText(desktopDownloadEn[`desktopDownload.${status}`])).toBeInTheDocument()
  expect(screen.getByText('Manifest version (unverified): 5.1.0')).toBeInTheDocument()
  const button = screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.experimental'] })
  expect(button).toBeDisabled()
  fireEvent.click(button)
  expect(api.post).not.toHaveBeenCalled()
  expect(api.get).toHaveBeenCalledWith('/api/v1/extension/desktop-release-status')
  expect(document.querySelector('a')).toBeNull()
  expect(document.body.textContent).not.toContain('secret')
})
it('cannot activate a pretend eligible path without a verified policy', async () => {
  vi.mocked(api.get).mockResolvedValue({ available: true, trust_state: 'verified', status: 'ready', download_url: '/api/v1/extension/desktop-release?ticket=secret' })
  mount()
  await screen.findByText(desktopDownloadEn['desktopDownload.unverified'])
  expect(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.experimental'] })).toBeDisabled()
  expect(api.post).not.toHaveBeenCalled()
})
it.each([new Error('secret failure'), new ApiError('secret unauthorized', 401, 'x', null, {}), new ApiError('secret forbidden', 403, 'x', null, {})])('fails closed without leaking error details', async error => {
  vi.mocked(api.get).mockRejectedValue(error)
  mount()
  expect(await screen.findByRole('alert')).toHaveTextContent(error instanceof ApiError ? desktopDownloadEn['desktopDownload.unauthorized'] : desktopDownloadEn['desktopDownload.error'])
  expect(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.experimental'] })).toBeDisabled()
  expect(screen.queryByText(/Manifest version/)).toBeNull()
  expect(document.body.textContent).not.toContain('secret')
  expect(api.post).not.toHaveBeenCalled()
})

const eligible = { version: '5.1.0', sha256: 'a'.repeat(64), available: false, trust_state: 'unverified', status: 'unverified', checksum_status: 'matched', experimental_download_available: true }
const ticket = { download_path: '/api/v1/extension/desktop-release?ticket=abc.' + 'a'.repeat(64), expires_in_seconds: 120, canary_id: 'fixture', version: '5.1.0', filename: 'AdsOps-Desktop-Pro-latest.zip' }
it.each(['unknown', 'mismatch'])('blocks experimental checksum %s even when eligibility is forged', async checksum_status => {
  vi.mocked(api.get).mockResolvedValue({ ...eligible, checksum_status, available: true })
  mount()
  expect(await screen.findByRole('button', { name: desktopDownloadEn['desktopDownload.experimental'] })).toBeDisabled()
  expect(api.post).not.toHaveBeenCalled()
})
it('requires explicit consent, cancel issues no ticket, confirm starts only a download', async () => {
  vi.mocked(api.get).mockResolvedValue(eligible)
  vi.mocked(api.post).mockResolvedValue(ticket)
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3]))))
  URL.createObjectURL = vi.fn(() => 'blob:fixture')
  URL.revokeObjectURL = vi.fn()
  mount()
  const launch = await screen.findByRole('button', { name: desktopDownloadEn['desktopDownload.experimental'] })
  await waitFor(() => expect(launch).toBeEnabled())
  fireEvent.click(launch)
  expect(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.confirm'] })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(api.post).not.toHaveBeenCalled()
  fireEvent.click(launch)
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.confirm'] }))
  expect(await screen.findByText(desktopDownloadEn['desktopDownload.started'])).toBeInTheDocument()
  expect(api.post).toHaveBeenCalledTimes(1)
  expect(api.post).toHaveBeenCalledWith('/api/v1/extension/desktop-download-ticket', {})
  expect(fetch).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ credentials: 'omit', redirect: 'error' }))
  expect(click).toHaveBeenCalledTimes(1)
  click.mockRestore()
  vi.unstubAllGlobals()
})
it.each([401, 403, 409])('ticket failure %s never claims success and retries only on another click', async status => {
  vi.mocked(api.get).mockResolvedValue(eligible)
  vi.mocked(api.post).mockRejectedValue(new ApiError('secret', status, 'x', null, {}))
  mount()
  await waitFor(() => expect(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.experimental'] })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.experimental'] }))
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.confirm'] }))
  expect(await screen.findByRole('alert')).toHaveTextContent(desktopDownloadEn['desktopDownload.ticketError'])
  expect(api.post).toHaveBeenCalledTimes(1)
  expect(screen.queryByText(desktopDownloadEn['desktopDownload.started'])).toBeNull()
  expect(document.body.textContent).not.toContain('secret')
  expect(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.confirm'] })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.click(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.experimental'] }))
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: desktopDownloadEn['desktopDownload.confirm'] }))
  await waitFor(() => expect(api.post).toHaveBeenCalledTimes(2))
})
it.each([
  'https://evil.invalid/api/v1/extension/desktop-release?ticket=abc',
  '//evil.invalid/api/v1/extension/desktop-release?ticket=abc',
  'javascript:alert(1)', 'https://user:pass@localhost:8000/api/v1/extension/desktop-release?ticket=abc',
  ticket.download_path + '&ticket=abc', ticket.download_path + '#fragment', ticket.download_path + '&token=bearer',
  '/api/v1/extension/desktop-release?ticket=' + 'a'.repeat(3000),
  ticket.download_path.replace('desktop-release?', 'other?'),
])('rejects hostile ticket path %s', download_path => {
  expect(() => validateDesktopTicket({ ...ticket, download_path })).toThrow()
})
it('accepts the actual backend ticket contract using configured API origin', () => {
  expect(validateDesktopTicket(ticket).pathname).toBe('/api/v1/extension/desktop-release')
  expect(() => validateDesktopTicket({ download_url: ticket.download_path })).toThrow()
})

it.each(['', 'https://api.example.test', 'http://localhost:8000'])('resolves ticket only against configured API base %s', base => {
  vi.spyOn(apiModule, 'resolveApiUrl').mockImplementation(path => base + path)
  expect(validateDesktopTicket(ticket).origin).toBe(base || window.location.origin)
})
it.each(['javascript:evil', 'https://user:pass@api.example.test', 'https://api.example.test/prefix', '//user:pass@api.example.test'])('blocks invalid API configuration %s', base => {
  vi.spyOn(apiModule, 'resolveApiUrl').mockImplementation(path => base + path)
  expect(() => validateDesktopTicket(ticket)).toThrow()
})
it.each([401, 403])('failed ZIP fetch %s cannot start browser download', async status => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status })))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await expect(downloadExperimentalZip(ticket)).rejects.toThrow()
  expect(click).not.toHaveBeenCalled()
})
