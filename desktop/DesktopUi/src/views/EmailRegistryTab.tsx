import { useEffect, useRef, useState } from 'react'
import type { AppShellWebStateDto } from '../types'
import { authPresentation } from '../lib/authState'
import { Button } from '../components/ui/button'

type Row = { id: string; address_hint: string | null; provider: string; account_kind: string; state: string; review_due_at: string | null; overdue: boolean; updated_at: string | null }
type Page = { items: Row[]; page: number; page_size: number; total: number; total_pages: number }
export const emailRegistryAllowed = (s: AppShellWebStateDto) => authPresentation(s).verified && ['owner', 'admin'].includes(s.userRole)
function requestPage(page: number, signal: AbortSignal): Promise<Page> {
  return new Promise((resolve, reject) => {
    const host = window.chrome?.webview
    if (!host || signal.aborted) { reject(new Error('Cần mở Desktop và xác minh phiên Cloud.')); return }
    const requestId = crypto.randomUUID()
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); host.removeEventListener('message', receive) }
    const abort = () => { cleanup(); reject(new Error('Đã hủy yêu cầu.')) }
    const receive = (event: { data: unknown }) => {
      let r: { type?: string; requestId?: string; data?: Page; error?: string }
      try { r = typeof event.data === 'string' ? JSON.parse(event.data) : event.data } catch { return }
      if (!r || r.type !== 'email_registry_reply' || r.requestId !== requestId) return
      cleanup()
      if (r.error || !r.data) reject(new Error(r.error === 'forbidden' ? 'Không có quyền xem (403) hoặc phiên đã thay đổi.' : 'Không tải được danh sách. Vui lòng thử lại.'))
      else resolve(r.data)
    }
    const timer = setTimeout(() => { cleanup(); reject(new Error('Hết thời gian chờ. Vui lòng thử lại.')) }, 60000)
    signal.addEventListener('abort', abort, { once: true }); host.addEventListener('message', receive)
    try { host.postMessage({ action: 'email_registry_request', requestId, operation: 'list', page }) }
    catch { cleanup(); reject(new Error('Không gửi được yêu cầu.')) }
  })
}
export function EmailRegistryTab({ state }: { state: AppShellWebStateDto }) {
  const context = [state.authStatus, state.isAuthExpired, state.isOfflineSnapshot, state.userEmail, state.userRole, state.workspaceDisplay, state.settings.backendBaseUrl, state.lastVerifiedAt].join('|')
  return <EmailRegistryList key={context} allowed={emailRegistryAllowed(state)} />
}
function EmailRegistryList({ allowed }: { allowed: boolean }) {
  const [data, setData] = useState<Page | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadedAt, setLoadedAt] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  async function load(page: number) {
    if (!allowed || busy) return
    const controller = new AbortController(); active.current = controller
    setBusy(true); setError(''); setData(null); setLoadedAt('')
    try { const result = await requestPage(page, controller.signal); if (!controller.signal.aborted) { setData(result); setLoadedAt(new Date().toLocaleString('vi-VN')) } }
    catch (e) { if (!controller.signal.aborted) setError((e as Error).message) }
    finally { if (!controller.signal.aborted) setBusy(false) }
  }
  const shown = (s: string | null) => s || 'Chưa rõ'
  return <section className="studio-panel space-y-4 p-4" aria-label="Email Registry">
    <h2 className="text-sm font-semibold">Email Registry — chỉ đọc</h2>
    <p className="text-xs">Nguồn: Cloud /api/v1/email-registry · Chỉ địa chỉ đã che · Không gồm bản ghi lưu trữ.</p>
    <p className="text-xs">Thời điểm tải: {shown(loadedAt)}. Không mở địa chỉ thật, PIN hoặc chỉnh sửa trong phiên bản này.</p>
    {!allowed ? <p role="alert">Desktop hiện chỉ hỗ trợ owner/admin có phiên đã xác minh. Buyer và các vai khác chưa được hỗ trợ.</p> : <>
      <Button disabled={busy} onClick={() => load(1)}>Tải Email Registry</Button>
      {busy && <p role="status">Đang tải Email Registry…</p>}
      {error && <p role="alert">{error}</p>}
      {data && <><p role="status">{data.total} bản ghi Cloud · Trang {data.page}/{Math.max(1, data.total_pages)}</p>
        {data.items.length === 0 ? <p>Không có bản ghi trên trang này.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-xs">
          <caption>Danh sách địa chỉ đã che</caption><thead><tr>{['Địa chỉ đã che', 'Nhà cung cấp', 'Loại', 'Trạng thái', 'Hạn rà soát', 'Cập nhật'].map(h => <th className="p-2" key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{data.items.map(r => <tr key={r.id}><td className="p-2">{shown(r.address_hint)}</td><td>{shown(r.provider)}</td><td>{shown(r.account_kind)}</td><td>{shown(r.state)}</td><td>{shown(r.review_due_at)}{r.overdue ? ' · Quá hạn' : ''}</td><td>{shown(r.updated_at)}</td></tr>)}</tbody>
        </table></div>}
        <div className="flex gap-2"><Button disabled={busy || data.page <= 1} onClick={() => load(data.page - 1)}>Trang trước</Button>
          <Button disabled={busy || data.page >= data.total_pages || data.page >= 1000} onClick={() => load(data.page + 1)}>Trang sau</Button></div>
        {data.total_pages > 1000 && <p>Desktop giới hạn 1.000 trang, mỗi trang 25 bản ghi.</p>}
      </>}
    </>}
  </section>
}
