import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { DesktopReleaseCard } from '../components/DesktopReleaseCard'
import { desktopDownloadEn } from '../i18n/desktopDownload'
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
afterEach(() => { cleanup(); vi.clearAllMocks() })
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
  const button = screen.getByRole('button')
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
  expect(screen.getByRole('button')).toBeDisabled()
  expect(api.post).not.toHaveBeenCalled()
})
it.each([new Error('secret failure'), new ApiError('secret unauthorized', 401, 'x', null, {}), new ApiError('secret forbidden', 403, 'x', null, {})])('fails closed without leaking error details', async error => {
  vi.mocked(api.get).mockRejectedValue(error)
  mount()
  expect(await screen.findByRole('alert')).toHaveTextContent(error instanceof ApiError ? desktopDownloadEn['desktopDownload.unauthorized'] : desktopDownloadEn['desktopDownload.error'])
  expect(screen.getByRole('button')).toBeDisabled()
  expect(screen.queryByText(/Manifest version/)).toBeNull()
  expect(document.body.textContent).not.toContain('secret')
  expect(api.post).not.toHaveBeenCalled()
})
