import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { EmailRegistryTab } from '../views/EmailRegistryTab'
import { PREVIEW_FALLBACK_STATE } from '../lib/bridge'
const listeners = new Set<(e: { data: unknown }) => void>()
const postMessage = vi.fn()
const state = { ...PREVIEW_FALLBACK_STATE, authStatus: 'verified' as const, isOfflineSnapshot: false, isAuthExpired: false, userRole: 'owner' }
function host() { window.chrome = { webview: { postMessage, addEventListener: (_, fn) => { listeners.add(fn) }, removeEventListener: (_, fn) => { listeners.delete(fn) } } } }
function reply(data: unknown, error?: string, requestId = postMessage.mock.calls.at(-1)![0].requestId) {
  act(() => listeners.forEach(fn => fn({ data: { type: 'email_registry_reply', requestId, data, error } })))
}
afterEach(() => { cleanup(); listeners.clear(); delete window.chrome; postMessage.mockClear() })
it('denies unsupported roles, offline and unverified without commands', () => {
  host(); const view = render(<EmailRegistryTab state={state} />)
  for (const userRole of ['buyer', 'viewer', 'dashboard']) {
    view.rerender(<EmailRegistryTab state={{ ...state, userRole }} />)
    expect(screen.queryByText('Tải Email Registry')).toBeNull()
  }
  view.rerender(<EmailRegistryTab state={{ ...state, isOfflineSnapshot: true }} />)
  view.rerender(<EmailRegistryTab state={{ ...state, authStatus: 'stored_unverified' }} />)
  expect(postMessage).not.toHaveBeenCalled()
})
it('loads masked pages, distinguishes empty from failure, correlates UUID and clears stale context', async () => {
  host(); const view = render(<EmailRegistryTab state={state} />)
  fireEvent.click(screen.getByText('Tải Email Registry'))
  expect(screen.getByText('Đang tải Email Registry…')).toBeTruthy()
  expect(postMessage.mock.calls[0][0]).toMatchObject({ action: 'email_registry_request', operation: 'list', page: 1 })
  reply(null, 'forbidden', crypto.randomUUID()); expect(screen.getByText('Đang tải Email Registry…')).toBeTruthy()
  const row = { id: 'one', address_hint: 'ab***@gmail.com', provider: 'gmail', account_kind: 'personal', state: 'unknown', review_due_at: null, overdue: false, updated_at: null }
  reply({ items: [row], page: 1, page_size: 25, total: 26, total_pages: 2 })
  expect(await screen.findByText('ab***@gmail.com')).toBeTruthy()
  fireEvent.click(screen.getByText('Trang sau')); expect(postMessage.mock.calls.at(-1)![0].page).toBe(2)
  reply({ items: [row], page: 2, page_size: 25, total: 26, total_pages: 2 })
  await screen.findByText('ab***@gmail.com'); fireEvent.click(screen.getByText('Trang trước'))
  expect(postMessage.mock.calls.at(-1)![0].page).toBe(1)
  reply({ items: [row], page: 1, page_size: 25, total: 26, total_pages: 2 })
  await screen.findByText('ab***@gmail.com'); fireEvent.click(screen.getByText('Trang sau'))
  reply(null, 'forbidden'); expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('403'))
  expect(screen.queryByText(/0 bản ghi/)).toBeNull()
  fireEvent.click(screen.getByText('Tải Email Registry')); reply({ items: [], page: 1, page_size: 25, total: 0, total_pages: 0 })
  expect(await screen.findByText('Không có bản ghi trên trang này.')).toBeTruthy()
  fireEvent.click(screen.getByText('Tải Email Registry')); reply({ items: [row], page: 1, page_size: 25, total: 26, total_pages: 2 })
  await screen.findByText('ab***@gmail.com'); fireEvent.click(screen.getByText('Trang sau'))
  view.rerender(<EmailRegistryTab state={{ ...state, workspaceDisplay: 'another workspace' }} />)
  reply({ items: [row], page: 2, page_size: 25, total: 26, total_pages: 2 })
  expect(screen.queryByText('ab***@gmail.com')).toBeNull(); expect(listeners.size).toBe(0)
  expect(postMessage.mock.calls.every(([r]) => r.operation === 'list' && Object.keys(r).sort().join() === 'action,operation,page,requestId')).toBe(true)
})
