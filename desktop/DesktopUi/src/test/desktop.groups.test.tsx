import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, cleanup } from '@testing-library/react'
import { GroupsTab, requestGroups, groupsAllowed, checkIsCurrent, type GroupsRequest, type GroupsResponses } from '../views/GroupsTab'
import { PREVIEW_FALLBACK_STATE } from '../lib/bridge'
import type { Group, Check } from '../../../../frontend/src/lib/groups'

const listeners = new Set<(event: { data: unknown }) => void>()
let pending: { action: string; requestId: string } & GroupsRequest
const postMessage = vi.fn((value: unknown) => { pending = value as typeof pending })
function reply(data: unknown, requestId = pending.requestId) {
  act(() => { listeners.forEach(listener => listener({ data: { type: 'groups_reply', requestId, data } })) })
}
const group = { id: '12345678-1234-1234-1234-123456789012', display_name: 'Cloud Group', version: 4, active_rules_id: 'rev', archived_at: null } as Group
const state = { ...PREVIEW_FALLBACK_STATE, authStatus: 'verified' as const, isAuthExpired: false, isOfflineSnapshot: false, userRole: 'owner' }
afterEach(() => { cleanup(); listeners.clear(); delete window.chrome; vi.restoreAllMocks() })
function host() {
  window.chrome = { webview: { postMessage, addEventListener: (_, listener) => { listeners.add(listener) }, removeEventListener: (_, listener) => { listeners.delete(listener) } } }
}
describe('desktop Groups dedicated channel', () => {
  it('requires verified owner/admin evidence and refuses token-only preview', () => {
    expect(groupsAllowed(PREVIEW_FALLBACK_STATE)).toBe(false)
    for (const userRole of ['viewer', 'buyer', 'operator', 'unknown']) expect(groupsAllowed({ ...state, userRole })).toBe(false)
    expect(groupsAllowed({ ...state, userRole: 'admin' })).toBe(true)
    render(<GroupsTab state={PREVIEW_FALLBACK_STATE} />)
    expect(screen.queryByRole('button', { name: 'Tải Groups Cloud' })).toBeNull()
  })
  it('correlates the real typed host channel and removes listener on abort', async () => {
    host(); const controller = new AbortController()
    const request = { operation: 'list', page: 2 } satisfies GroupsRequest
    const promise = requestGroups(request, controller.signal)
    const data = { items: [group], total: 1 } satisfies GroupsResponses['list']
    expect(pending.action).toBe('groups_request')
    reply(data, 'wrong-id'); expect(listeners.size).toBe(1)
    reply(data); expect(await promise).toEqual(data); expect(listeners.size).toBe(0)
    const canceled = requestGroups({ operation: 'check', groupId: group.id, text: 'transient' }, controller.signal)
    const rejected = expect(canceled).rejects.toThrow('Đã hủy')
    controller.abort(); await rejected; expect(listeners.size).toBe(0)
  })
  it('renders cloud list/detail/check and clears result immediately on input', async () => {
    host(); render(<GroupsTab state={state} />)
    fireEvent.click(screen.getByText('Tải Groups Cloud')); reply({ items: [group], total: 1 })
    fireEvent.click(await screen.findByText(/Cloud Group ·/)); reply(group)
    await vi.waitFor(() => expect(pending.operation).toBe('rules')); reply([])
    const input = await screen.findByLabelText(/Nội dung nháp/)
    fireEvent.change(input, { target: { value: 'draft' } })
    fireEvent.click(screen.getByText('Kiểm tra bản nháp trên Cloud'))
    expect(pending).toMatchObject({ operation: 'check', groupId: group.id, text: 'draft' })
    reply({ status: 'no_matches', group_version: 4, revision_id: 'rev', revision: 2, matcher_version: 'v1', matches: [] })
    await vi.waitFor(() => expect(pending.operation).toBe('detail')); reply(group)
    expect(await screen.findByText(/Không tìm thấy khớp/)).toBeTruthy()
    fireEvent.change(input, { target: { value: 'new draft' } })
    expect(screen.queryByText(/Không tìm thấy khớp/)).toBeNull()
  })
  it('clears cloud data on an error and aborts replies when the view unmounts', async () => {
    host(); const view = render(<GroupsTab state={state} />)
    fireEvent.click(screen.getByText('Tải Groups Cloud'))
    act(() => listeners.forEach(listener => listener({ data: { type: 'groups_reply', requestId: pending.requestId, error: 'untrusted draft echo' } })))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByText('untrusted draft echo')).toBeNull()
    fireEvent.click(screen.getByText('Tải Groups Cloud'))
    expect(listeners.size).toBe(1)
    view.unmount(); expect(listeners.size).toBe(0)
  })
  it('rejects stale group/revision metadata, including archived groups', () => {
    const check = { group_version: 4, revision_id: 'rev' } as Check
    expect(checkIsCurrent(group, check)).toBe(true)
    expect(checkIsCurrent({ ...group, version: 5 }, check)).toBe(false)
    expect(checkIsCurrent({ ...group, active_rules_id: 'new' }, check)).toBe(false)
    expect(checkIsCurrent({ ...group, archived_at: 'now' }, check)).toBe(false)
  })
})
