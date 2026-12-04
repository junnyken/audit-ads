import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, cleanup } from '@testing-library/react'
import { GroupsTab, requestGroups, groupsAllowed, checkIsCurrent, type GroupsRequest, type GroupsResponses } from '../views/GroupsTab'
import { PREVIEW_FALLBACK_STATE } from '../lib/bridge'
import type { Group, Check, Revision } from '../../../../frontend/src/lib/groups'

const listeners = new Set<(event: { data: unknown }) => void>()
let pending: { action: string; requestId: string } & GroupsRequest
const postMessage = vi.fn((value: unknown) => { pending = value as typeof pending })
function reply(data: unknown, requestId = pending.requestId) {
  act(() => { listeners.forEach(listener => listener({ data: { type: 'groups_reply', requestId, data } })) })
}
const group = { id: '12345678-1234-1234-1234-123456789012', display_name: 'Cloud Group', external_group_id: '12345', canonical_url: 'https://www.facebook.com/groups/12345/', ownership_type: 'unknown', responsible_member_id: null, declared_role: 'unknown', membership: 'unknown', source: 'unknown', observed_at: null, version: 4, active_rules_id: 'rev', archived_at: null } as Group
const state = { ...PREVIEW_FALLBACK_STATE, authStatus: 'verified' as const, isAuthExpired: false, isOfflineSnapshot: false, userRole: 'owner' }
afterEach(() => { cleanup(); listeners.clear(); delete window.chrome; vi.restoreAllMocks() })
function host() {
  postMessage.mockClear()
  window.chrome = { webview: { postMessage, addEventListener: (_, listener) => { listeners.add(listener) }, removeEventListener: (_, listener) => { listeners.delete(listener) } } }
}
async function openGroup(rules: Revision[]) {
  fireEvent.click(screen.getByText('Tải Groups Cloud')); reply({ items: [group], total: 1 })
  fireEvent.click(await screen.findByText(/Cloud Group ·/)); reply(group)
  await vi.waitFor(() => expect(pending.operation).toBe('rules')); reply(rules)
  await screen.findByRole('heading', { name: 'Cloud Group' })
}
async function finishWrite(fresh: Group, revisions: Revision[]) {
  reply({ ...fresh, group_version: fresh.version })
  await vi.waitFor(() => expect(pending.operation).toBe('detail')); reply(fresh)
  await vi.waitFor(() => expect(pending.operation).toBe('rules')); reply(revisions)
  await vi.waitFor(() => expect(pending.operation).toBe('list')); reply({ items: fresh.archived_at ? [] : [fresh], total: fresh.archived_at ? 0 : 1 })
  await vi.waitFor(() => expect(screen.queryByText('Đang xử lý Groups Cloud…')).toBeNull())
}
describe('desktop Groups dedicated channel', () => {
  it('denies readonly/cached roles without issuing a host request', () => {
    host()
    const view = render(<GroupsTab state={{ ...state, userRole: 'viewer' }} />)
    expect(screen.queryByText('Tạo Group')).toBeNull()
    view.rerender(<GroupsTab state={{ ...state, isOfflineSnapshot: true }} />)
    expect(screen.queryByText('Tạo Group')).toBeNull()
    expect(postMessage).not.toHaveBeenCalled()
  })
  it('creates directly from zero Cloud records and reads back the selected first record', async () => {
    host(); render(<GroupsTab state={state} />)
    fireEvent.click(screen.getByText('Tải Groups Cloud')); reply({ items: [], total: 0 })
    expect(await screen.findByText(/đây không phải số nhóm Facebook/)).toBeTruthy()
    fireEvent.click(screen.getByText('Tạo Group'))
    fireEvent.change(screen.getByLabelText(/ID Group Facebook/), { target: { value: '12345' } })
    fireEvent.change(screen.getByLabelText('Tên Group'), { target: { value: 'Cloud Group' } })
    fireEvent.click(screen.getByText('Lưu Group'))
    expect(pending).toMatchObject({ operation: 'create', payload: { display_name: 'Cloud Group', external_group_id: '12345', canonical_url: group.canonical_url, source: 'unknown' } })
    await finishWrite(group, [])
    expect(await screen.findByRole('heading', { name: 'Cloud Group' })).toBeTruthy()
    expect(screen.queryByRole('form', { name: 'Tạo Group' })).toBeNull()
    expect(postMessage.mock.calls.filter(([request]) => (request as GroupsRequest).operation === 'create')).toHaveLength(1)
  })
  it('retains failed create input, never claims success and locks writes until reload', async () => {
    host(); render(<GroupsTab state={state} />)
    fireEvent.click(screen.getByText('Tạo Group'))
    fireEvent.change(screen.getByLabelText(/ID Group Facebook/), { target: { value: '12345' } })
    fireEvent.change(screen.getByLabelText('Tên Group'), { target: { value: 'My input' } })
    fireEvent.click(screen.getByText('Lưu Group'))
    act(() => listeners.forEach(listener => listener({ data: { type: 'groups_reply', requestId: pending.requestId, error: 'conflict' } })))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('409'))
    expect((screen.getByLabelText('Tên Group') as HTMLInputElement).value).toBe('My input')
    expect((screen.getByText('Lưu Group') as HTMLButtonElement).closest('fieldset')?.disabled).toBe(true)
    expect(screen.queryByRole('heading', { name: 'My input' })).toBeNull()
    expect(postMessage.mock.calls.filter(([request]) => (request as GroupsRequest).operation === 'create')).toHaveLength(1)
  })
  it('edits metadata and saves/edits/approves rules using each refreshed GROUP version', async () => {
    host(); vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<GroupsTab state={state} />)
    await openGroup([])
    fireEvent.click(screen.getByText('Sửa Group'))
    fireEvent.change(screen.getByLabelText('Tên Group'), { target: { value: 'Edited' } })
    fireEvent.change(screen.getByLabelText('Loại sở hữu'), { target: { value: 'other_joined' } })
    fireEvent.click(screen.getByText('Lưu Group'))
    expect(pending).toMatchObject({ operation: 'edit', version: 4, payload: { display_name: 'Edited', ownership_type: 'other_joined' } })
    const edited = { ...group, display_name: 'Edited', version: 5 }
    await finishWrite(edited, [])
    fireEvent.click(await screen.findByText('Tạo bản nháp nội quy'))
    fireEvent.change(screen.getByLabelText('Mã quy tắc 1'), { target: { value: 'rule-1' } })
    fireEvent.change(screen.getByLabelText('Cụm từ'), { target: { value: 'test term' } })
    fireEvent.change(screen.getByLabelText('Ngoại lệ'), { target: { value: 'allowed term' } })
    fireEvent.click(screen.getByText('Lưu bản nháp nội quy'))
    expect(pending).toMatchObject({ operation: 'saveRules', version: 5, payload: { source: 'manual', rules: [{ rule_id: 'rule-1', terms: ['test term'], exceptions: ['allowed term'], mode: 'whole_word', severity: 'warn' }] } })
    const draft: Revision = { id: '22345678-1234-1234-1234-123456789012', revision: 1, version: 99, state: 'draft', rules_json: [{ rule_id: 'rule-1', terms: ['test term'], exceptions: ['allowed term'], severity: 'warn', mode: 'whole_word' }], content_hash: 'hash', source: 'manual', source_url: group.canonical_url, approved_by: null, approved_at: null }
    await finishWrite({ ...edited, version: 6 }, [draft])
    fireEvent.click(await screen.findByText('Sửa bản nháp 1'))
    fireEvent.change(screen.getByLabelText('Mức độ'), { target: { value: 'block' } })
    fireEvent.click(screen.getByText('Lưu bản nháp nội quy'))
    expect(pending).toMatchObject({ operation: 'saveRules', version: 6, revisionId: draft.id })
    await finishWrite({ ...edited, version: 7 }, [{ ...draft, version: 100 }])
    fireEvent.click(await screen.findByText('Duyệt nội quy 1'))
    expect(pending).toMatchObject({ operation: 'approve', version: 7, revisionId: draft.id, payload: {} })
    await finishWrite({ ...edited, version: 8, active_rules_id: draft.id }, [{ ...draft, state: 'approved' }])
    expect(await screen.findByText(/Phiên bản Group 8/)).toBeTruthy()
    expect(screen.queryByText('Duyệt nội quy 1')).toBeNull()
  })
  it('keeps rule input on failure and does not retry or approve stale data', async () => {
    host(); render(<GroupsTab state={state} />); await openGroup([])
    fireEvent.click(screen.getByText('Tạo bản nháp nội quy'))
    fireEvent.change(screen.getByLabelText('Mã quy tắc 1'), { target: { value: 'r1' } })
    fireEvent.change(screen.getByLabelText('Cụm từ'), { target: { value: 'keep me' } })
    fireEvent.click(screen.getByText('Lưu bản nháp nội quy'))
    act(() => listeners.forEach(listener => listener({ data: { type: 'groups_reply', requestId: pending.requestId, error: 'request_failed' } })))
    await screen.findByRole('alert')
    expect((screen.getByLabelText('Cụm từ') as HTMLTextAreaElement).value).toBe('keep me')
    expect(screen.getByText('Lưu bản nháp nội quy').closest('fieldset')?.disabled).toBe(true)
    expect(postMessage.mock.calls.filter(([request]) => (request as GroupsRequest).operation === 'saveRules')).toHaveLength(1)
  })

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
