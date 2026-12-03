import { useEffect, useRef, useState } from 'react'
import type { Group, Revision, Check } from '../../../../frontend/src/lib/groups'
import type { AppShellWebStateDto } from '../types'
import { authPresentation } from '../lib/authState'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'

export type GroupsRequest =
  | { operation: 'list'; page: number }
  | { operation: 'detail' | 'rules'; groupId: string }
  | { operation: 'check'; groupId: string; text: string }
  | { operation: 'web' }
export type GroupsResponses = { list: { items: Group[]; total: number }; detail: Group; rules: Revision[]; check: Check; web: null }

// Dedicated transient channel: never use sendDesktopCommand's preview logging for draft text.
export function requestGroups<T extends GroupsRequest>(request: T, signal: AbortSignal): Promise<GroupsResponses[T['operation']]> {
  return new Promise((resolve, reject) => {
    const host = window.chrome?.webview
    if (!host || signal.aborted) { reject(new Error('Cần mở ứng dụng Desktop và xác minh phiên Cloud.')); return }
    const requestId = crypto.randomUUID()
    const cleanup = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      host.removeEventListener('message', receive)
    }
    const abort = () => { cleanup(); reject(new Error('Đã hủy yêu cầu.')) }
    const receive = (event: { data: unknown }) => {
      let reply: { type?: string; requestId?: string; data?: GroupsResponses[T['operation']]; error?: string }
      try { reply = typeof event.data === 'string' ? JSON.parse(event.data) : event.data } catch { return }
      if (!reply || reply.type !== 'groups_reply' || reply.requestId !== requestId) return
      cleanup()
      if (reply.error || !('data' in reply)) reject(new Error('Không thể đọc Groups Cloud. Vui lòng xác minh phiên và tải lại.'))
      else resolve(reply.data as GroupsResponses[T['operation']])
    }
    const timer = setTimeout(() => { cleanup(); reject(new Error('Groups Cloud chưa phản hồi. Vui lòng tải lại.')) }, 60000)
    signal.addEventListener('abort', abort, { once: true })
    host.addEventListener('message', receive)
    try { host.postMessage({ action: 'groups_request', requestId, ...request }) }
    catch { cleanup(); reject(new Error('Không thể gửi yêu cầu Groups Cloud.')) }
  })
}

export function groupsAllowed(state: AppShellWebStateDto) {
  return authPresentation(state).verified && (state.userRole === 'owner' || state.userRole === 'admin')
}
export function checkIsCurrent(group: Group, check: Check) {
  if (group.version !== check.group_version) return false
  if (check.status === 'not_checked') return check.reason === 'archived' ? !!group.archived_at
    : check.reason === 'no_approved_rules' && !group.active_rules_id && !group.archived_at
  return group.active_rules_id === check.revision_id && !group.archived_at
}

export function GroupsTab({ state }: { state: AppShellWebStateDto }) {
  const [page, setPage] = useState(1)
  const [listing, setListing] = useState<GroupsResponses['list'] | null>(null)
  const [detail, setDetail] = useState<Group | null>(null)
  const [rules, setRules] = useState<Revision[]>([])
  const [text, setText] = useState('')
  const [check, setCheck] = useState<Check | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  const allowed = groupsAllowed(state)
  useEffect(() => () => active.current?.abort(), [])
  function invalidate() { active.current?.abort(); setCheck(null); setBusy(false) }
  async function run(task: (signal: AbortSignal) => Promise<void>) {
    invalidate()
    const controller = new AbortController()
    active.current = controller
    setBusy(true); setError('')
    try { await task(controller.signal) }
    catch (e) {
      if (!controller.signal.aborted) {
        setListing(null); setDetail(null); setRules([])
        setError(e instanceof Error ? e.message : 'Không thể đọc Groups Cloud.')
      }
    } finally { if (!controller.signal.aborted) setBusy(false) }
  }
  async function load(next: number) {
    setDetail(null); setRules([]); setText(''); setListing(null)
    await run(async signal => {
      const value = await requestGroups({ operation: 'list', page: next }, signal)
      if (!signal.aborted) { setListing(value); setPage(next) }
    })
  }
  async function select(id: string) {
    setDetail(null); setRules([]); setText('')
    await run(async signal => {
      const group = await requestGroups({ operation: 'detail', groupId: id }, signal)
      const revisions = await requestGroups({ operation: 'rules', groupId: id }, signal)
      if (!signal.aborted) { setDetail(group); setRules(revisions) }
    })
  }
  async function evaluate() {
    if (!detail) return
    await run(async signal => {
      const result = await requestGroups({ operation: 'check', groupId: detail.id, text }, signal)
      const fresh = await requestGroups({ operation: 'detail', groupId: detail.id }, signal)
      if (signal.aborted) return
      setDetail(fresh)
      if (!checkIsCurrent(fresh, result)) {
        setRules([]); throw new Error('Nội quy đã thay đổi. Hãy tải lại chi tiết và kiểm tra lại.')
      }
      setCheck(result)
    })
  }
  if (!allowed) return <div className="p-6 text-muted-foreground">Groups cần phiên Cloud đã xác minh và quyền owner/admin. Hãy kiểm tra tại Cài đặt.</div>
  const labels: Record<string, string> = { not_checked: 'Chưa kiểm tra', violations: 'Có nội dung bị chặn', warnings: 'Có cảnh báo', no_matches: 'Không tìm thấy khớp theo nội quy đã duyệt' }
  return <section className="space-y-4 p-6" aria-label="Groups Cloud">
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy} onClick={() => void load(1)}>Tải Groups Cloud</Button>
      <Button variant="outline" disabled={busy} onClick={() => void run(async signal => { await requestGroups({ operation: 'web' }, signal) })}>Tạo / sửa / duyệt trên web</Button>
    </div>
    <p className="text-sm text-muted-foreground">Dữ liệu từ Cloud. Kiểm tra nội dung theo nội quy khai báo; không bảo đảm bài được duyệt.</p>
    {busy && <p role="status">Đang đọc Groups Cloud…</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {listing && <div className="space-y-2 rounded-lg border p-4">
      {listing.items.length === 0 && <p>Chưa có Group đang hoạt động.</p>}
      {listing.items.map(group => <Button key={group.id} variant="outline" disabled={busy} onClick={() => void select(group.id)}>{group.display_name} · {group.external_group_id}</Button>)}
      <div className="flex items-center gap-3">
        <Button variant="outline" disabled={busy || page <= 1} onClick={() => void load(page - 1)}>Trước</Button>
        <span>Trang {page} · {listing.total} Group</span>
        <Button variant="outline" disabled={busy || page * 25 >= listing.total} onClick={() => void load(page + 1)}>Sau</Button>
      </div>
    </div>}
    {detail && <div className="space-y-3 rounded-lg border p-4">
      <h2 className="font-semibold">{detail.display_name}</h2>
      <p className="text-sm break-all">{detail.canonical_url}</p>
      <p className="text-sm">Phiên bản Group {detail.version} · {detail.ownership_type} · {detail.membership} · {detail.declared_role}</p>
      <p className="text-sm text-muted-foreground">Nguồn: {detail.source} · Ghi nhận: {detail.observed_at ?? 'chưa rõ'} · Phụ trách: {detail.responsible_member_id ?? 'chưa rõ'}</p>
      <Button variant="outline" disabled={busy} onClick={() => void select(detail.id)}>Tải lại chi tiết / nội quy</Button>
      <h3 className="font-medium">Nội quy Cloud</h3>
      {rules.length === 0 && <p>Chưa có phiên bản nội quy.</p>}
      {rules.map(revision => <details key={revision.id} className="rounded border p-2"><summary>Revision {revision.revision} · {revision.state} · {revision.rules_json.length} quy tắc</summary>
        {revision.rules_json.map(rule => <p key={rule.rule_id} className="text-sm break-words">{rule.rule_id} · {rule.severity} · {rule.mode}: {rule.terms.join(', ')} · Ngoại lệ: {rule.exceptions.join(', ') || '—'}</p>)}
      </details>)}
      <label htmlFor="groups-draft" className="block text-sm">Nội dung nháp (tối đa 20.000 ký tự)</label>
      <Textarea id="groups-draft" value={text} maxLength={20000} onChange={event => { invalidate(); setText(event.target.value) }} />
      <Button disabled={busy || !text.trim() || !!detail.archived_at} onClick={() => void evaluate()}>Kiểm tra bản nháp trên Cloud</Button>
      <div role="status" className="text-sm text-muted-foreground">
        {check ? <><p>{labels[check.status] ?? 'Kết quả chưa rõ'} · Group v{check.group_version} · Revision {check.revision ?? '—'} · Matcher {check.matcher_version}</p>
          {check.reason && <p>{check.reason === 'archived' ? 'Group đã lưu trữ.' : check.reason === 'no_approved_rules' ? 'Chưa có nội quy được duyệt.' : 'Chưa xác định lý do.'}</p>}
          {check.matches.map(match => <p key={match.rule_id}>{match.rule_id}: {match.severity} · {match.count} lần</p>)}</> : 'Chưa có kết quả kiểm tra cho nội dung hiện tại.'}
      </div>
    </div>}
  </section>
}
