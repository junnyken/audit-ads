import { useEffect, useRef, useState } from 'react'
import type { Group, Revision, Check } from '../../../../frontend/src/lib/groups'
import type { AppShellWebStateDto } from '../types'
import { authPresentation } from '../lib/authState'
import { Button } from '../components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../components/ui/dialog'
import { Textarea } from '../components/ui/textarea'
import { GroupMetadataForm, GroupRulesForm, type GroupWrite } from './GroupsEditor'

export type GroupsRequest = GroupWrite
  | { operation: 'list'; page: number }
  | { operation: 'detail' | 'rules'; groupId: string }
  | { operation: 'check'; groupId: string; text: string }
  | { operation: 'web' }
export type GroupsResponses = { list: { items: Group[]; total: number }; detail: Group; rules: Revision[]; check: Check; web: null; create: Group; edit: Group; archive: Group; saveRules: { group_version: number; revision: Revision }; approve: { group_version: number; revision: Revision } }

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
      if (reply.error || !('data' in reply)) reject(new Error(reply.error === 'conflict' ? 'Dữ liệu đã thay đổi (409). Hãy tải lại trước khi sửa tiếp.' : 'Không thể thực hiện yêu cầu Groups Cloud. Kiểm tra thông tin và tải lại; không tự gửi lại thao tác ghi.'))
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
  const [editor, setEditor] = useState<'create' | 'edit' | 'rules' | null>(null)
  const [revision, setRevision] = useState<Revision | undefined>()
  const [confirmation, setConfirmation] = useState<{ write: GroupWrite; title: string; description: string } | null>(null)
  const confirmTrigger = useRef<HTMLButtonElement | null>(null)
  const cancelConfirmation = useRef<HTMLButtonElement | null>(null)
  const writeLock = useRef(false)
  const restoreFocus = useRef(false)
  const reloadButton = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (!busy && restoreFocus.current) {
      restoreFocus.current = false
      const trigger = confirmTrigger.current
      if (trigger?.isConnected && !trigger.disabled) trigger.focus()
      else reloadButton.current?.focus()
    }
  }, [busy])
  const [stale, setStale] = useState(false)
  const active = useRef<AbortController | null>(null)
  const allowed = groupsAllowed(state)
  useEffect(() => () => active.current?.abort(), [])
  useEffect(() => { active.current?.abort(); setConfirmation(null); setEditor(null); setDetail(null); setRules([]); setText(''); setListing(null); setCheck(null); setBusy(false) }, [allowed, state.userEmail, state.workspaceDisplay])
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
    setEditor(null); setDetail(null); setRules([]); setText(''); setListing(null)
    await run(async signal => {
      const value = await requestGroups({ operation: 'list', page: next }, signal)
      if (!signal.aborted) { setListing(value); setPage(next); setStale(false) }
    })
  }
  async function select(id: string) {
    setEditor(null); setDetail(null); setRules([]); setText('')
    await run(async signal => {
      const group = await requestGroups({ operation: 'detail', groupId: id }, signal)
      const revisions = await requestGroups({ operation: 'rules', groupId: id }, signal)
      if (!signal.aborted) { setDetail(group); setRules(revisions); setStale(false) }
    })
  }
  async function save(write: GroupWrite): Promise<boolean> {
    if (!allowed || busy || stale || writeLock.current) return false
    writeLock.current = true
    invalidate()
    const controller = new AbortController(); active.current = controller
    setBusy(true); setError('')
    try {
      const result = await requestGroups(write, controller.signal)
      if (controller.signal.aborted) return false
      // A successful write followed by a failed read must never be submitted twice.
      setStale(true)
      const id = write.operation === 'create' ? (result as Group).id : write.groupId
      const fresh = await requestGroups({ operation: 'detail', groupId: id }, controller.signal)
      const revisions = await requestGroups({ operation: 'rules', groupId: id }, controller.signal)
      const list = await requestGroups({ operation: 'list', page }, controller.signal)
      if (controller.signal.aborted) return false
      setDetail(fresh); setRules(revisions); setListing(list); setStale(false); setCheck(null)
      return true
    } catch (e) {
      if (!controller.signal.aborted) {
        setStale(true)
        setError(e instanceof Error ? e.message : 'Không thể ghi Groups Cloud. Hãy tải lại.')
      }
      return false
    } finally { writeLock.current = false; if (!controller.signal.aborted) setBusy(false) }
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
  return <section className="group-backup-contrast space-y-4 p-6" aria-label="Groups Cloud">
    <div className="flex flex-wrap gap-2">
      <Button ref={reloadButton} disabled={busy} onClick={() => void load(1)}>Tải Groups Cloud</Button>
      <Button disabled={busy || stale} onClick={() => { setEditor('create') }}>Tạo Group</Button>
    </div>
    <p className="text-sm text-muted-foreground">Dữ liệu từ Cloud. Kiểm tra nội dung theo nội quy khai báo; không bảo đảm bài được duyệt.</p>
    {busy && <p role="status">Đang xử lý Groups Cloud…</p>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {stale && <p role="status">Cần tải lại dữ liệu trước khi ghi tiếp. Biểu mẫu vẫn giữ nội dung để đối chiếu.</p>}
    {editor === 'create' && <GroupMetadataForm key="create" group={null} disabled={busy || stale} save={save} cancel={() => setEditor(null)} />}
    {listing && <div className="space-y-2 rounded-lg border p-4">
      {listing.items.length === 0 && <p>Sổ Cloud có 0 Group đang hoạt động ở trang này; đây không phải số nhóm Facebook của bạn. Chọn Tạo Group để khai báo.</p>}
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
      <Button variant="outline" disabled={busy || stale || !!detail.archived_at} onClick={() => setEditor('edit')}>Sửa Group</Button>{' '}
      <Button variant="outline" disabled={busy || stale || !!detail.archived_at} onClick={() => { setRevision(undefined); setEditor('rules') }}>Tạo bản nháp nội quy</Button>{' '}
      <Button variant="outline" disabled={busy || stale || !!detail.archived_at} onClick={event => { confirmTrigger.current = event.currentTarget; setConfirmation({ title: 'Lưu trữ Group?', description: `Lưu trữ “${detail.display_name}”. Lịch sử vẫn được giữ.`, write: { operation: 'archive', groupId: detail.id, version: detail.version, payload: {} } }) }}>Lưu trữ Group</Button>
      {editor === 'edit' && <GroupMetadataForm key={detail.id + ':edit'} group={detail} disabled={busy || stale} save={save} cancel={() => setEditor(null)} />}
      {editor === 'rules' && <GroupRulesForm key={detail.id + (revision?.id ?? ':new')} group={detail} revision={revision} disabled={busy || stale} save={save} cancel={() => setEditor(null)} />}
      <h3 className="font-medium">Nội quy Cloud</h3>
      {rules.length === 0 && <p>Chưa có phiên bản nội quy.</p>}
      {rules.map(revision => <details key={revision.id} className="rounded border p-2"><summary>Revision {revision.revision} · {revision.state} · {revision.rules_json.length} quy tắc</summary>
        {revision.state === 'draft' && <div className="flex gap-2">
          <Button disabled={busy || stale || !!detail.archived_at} onClick={() => { setRevision(revision); setEditor('rules') }}>Sửa bản nháp {revision.revision}</Button>
          <Button disabled={busy || stale || !!detail.archived_at} onClick={event => { confirmTrigger.current = event.currentTarget; setConfirmation({ title: 'Duyệt nội quy?', description: `Dùng bản nháp ${revision.revision} khi kiểm tra nội dung trên Cloud.`, write: { operation: 'approve', groupId: detail.id, version: detail.version, revisionId: revision.id, payload: {} } }) }}>Duyệt nội quy {revision.revision}</Button>
        </div>}
        {revision.rules_json.map(rule => <p key={rule.rule_id} className="text-sm break-words">{rule.rule_id} · {rule.severity} · {rule.mode}: {rule.terms.join(', ')} · Ngoại lệ: {rule.exceptions.join(', ') || '—'}</p>)}
      </details>)}
      <label htmlFor="groups-draft" className="block text-sm">Nội dung nháp (tối đa 20.000 ký tự)</label>
      <Textarea disabled={busy} id="groups-draft" value={text} maxLength={20000} onChange={event => { invalidate(); setText(event.target.value) }} />
      <Button disabled={busy || !text.trim() || !!detail.archived_at} onClick={() => void evaluate()}>Kiểm tra bản nháp trên Cloud</Button>
      <div role="status" className="text-sm text-muted-foreground">
        {check ? <><p>{labels[check.status] ?? 'Kết quả chưa rõ'} · Group v{check.group_version} · Revision {check.revision ?? '—'} · Matcher {check.matcher_version}</p>
          {check.reason && <p>{check.reason === 'archived' ? 'Group đã lưu trữ.' : check.reason === 'no_approved_rules' ? 'Chưa có nội quy được duyệt.' : 'Chưa xác định lý do.'}</p>}
          {check.matches.map(match => <p key={match.rule_id}>{match.rule_id}: {match.severity} · {match.count} lần</p>)}</> : 'Chưa có kết quả kiểm tra cho nội dung hiện tại.'}
      </div>
    </div>}
    <Dialog open={!!confirmation} onOpenChange={open => { if (!open) setConfirmation(null) }}>
      <DialogContent className="group-backup-contrast" onOpenAutoFocus={event => { event.preventDefault(); cancelConfirmation.current?.focus() }}
        onCloseAutoFocus={event => { event.preventDefault(); if (busy) restoreFocus.current = true; else confirmTrigger.current?.focus() }}>
        <DialogTitle>{confirmation?.title}</DialogTitle>
        <DialogDescription>{confirmation?.description}</DialogDescription>
        <Button ref={cancelConfirmation} variant="outline" onClick={() => setConfirmation(null)}>Hủy</Button>
        <Button disabled={busy || stale} onClick={() => {
          if (!confirmation) return
          const { write } = confirmation
          setConfirmation(null)
          void save(write)
        }}>Xác nhận</Button>
      </DialogContent>
    </Dialog>
  </section>
}
