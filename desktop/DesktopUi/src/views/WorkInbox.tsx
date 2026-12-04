import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { AppShellWebStateDto } from '@/types'

type Source = 'health' | 'readiness' | 'alerts'
type Row = { key: string; name: string; identity: string; status: string; reason: string; detail: Record<string, unknown> }
const labels: Record<Source, string> = { health: 'Health', readiness: 'Readiness', alerts: 'Alerts (nhóm)' }
const shown = (value: string) => value || 'Chưa rõ'

// Separate source projections: these rows are observations, not unique tasks.
export function WorkInbox({ state }: { state: AppShellWebStateDto }) {
  const [source, setSource] = useState<Source>('health')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<string | null>(null)
  const [selected, setSelected] = useState<Row | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const sources: Record<Source, Row[]> = {
    health: state.accountHealthRows.map(r => ({ key: `health:${r.adAccountId}`, name: r.displayName,
      identity: r.adAccountId, status: r.healthStatus, reason: r.topReasonText, detail: { ...r } })),
    readiness: state.readinessRows.map(r => ({ key: `readiness:${r.adAccountId}`, name: r.displayName,
      identity: r.adAccountId, status: r.readinessStatus, reason: r.reasonText, detail: { ...r } })),
    alerts: state.groupedAlerts.map(r => ({ key: `alerts:${r.key}`, name: r.title,
      identity: r.key, status: r.severity, reason: r.summary, detail: { ...r } })),
  }
  const rows = sources[source]
  const q = query.trim().toLocaleLowerCase()
  const filtered = rows.filter(r => (status === null || r.status === status) &&
    (!q || JSON.stringify(r.detail).toLocaleLowerCase().includes(q)))
  return (
    <section className="studio-panel space-y-4 p-4" aria-labelledby="work-inbox-title">
      <h2 id="work-inbox-title" className="text-sm font-semibold">WorkInbox — rà soát cục bộ</h2>
      <p className="text-xs text-muted-foreground">Chỉ đọc. Các nguồn có thể trùng tài khoản; số dòng không phải số việc duy nhất.</p>
      <p role="status" className="text-xs text-muted-foreground">
        {state.isOfflineSnapshot
          ? `Đang xem snapshot ngoại tuyến · Thời điểm snapshot: ${shown(state.offlineSnapshotAt)}`
          : `Lần đồng bộ gần nhất: ${shown(state.lastSyncedAt)}`}
        {' · Thời điểm quan sát từng dòng: chưa được cung cấp.'}
      </p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Nguồn WorkInbox">
        {(Object.keys(labels) as Source[]).map(s => <Button key={s} type="button" variant={s === source ? 'secondary' : 'outline'}
          aria-pressed={s === source} onClick={() => { setSource(s); setStatus(null) }}>
          {labels[s]} · {sources[s].length} {s === 'alerts' ? 'nhóm' : 'dòng'}
        </Button>)}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-xs">Tìm trong nguồn
          <Input value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs">{source === 'alerts' ? 'Severity gốc' : 'Trạng thái gốc'}
          <select className="block rounded-md border border-input bg-background p-2 text-foreground"
            value={status === null ? 'all' : `raw:${status}`} onChange={e => setStatus(e.target.value === 'all' ? null : e.target.value.slice(4))}>
            <option value="all">Tất cả trạng thái</option>
            {[...new Set(rows.map(r => r.status))].map(s => <option key={s} value={`raw:${s}`}>{shown(s)}</option>)}
          </select>
        </label>
        <Button type="button" variant="outline" onClick={() => { setQuery(''); setStatus(null) }}>Xóa bộ lọc</Button>
      </div>
      <p className="text-xs" aria-live="polite">Hiển thị {filtered.length}/{rows.length} {source === 'alerts' ? 'nhóm' : 'dòng'} · {labels[source]}</p>
      {source === 'alerts' && <p className="text-xs text-muted-foreground">count là số lượng do nguồn báo trong mỗi nhóm; không cộng thành số tài khoản hay số việc. Tên tài khoản không phải ánh xạ ID.</p>}
      {filtered.length === 0 ? <p className="text-sm">Không tìm thấy dòng dữ liệu khớp bộ lọc trong nguồn này.</p> :
        <div className="overflow-x-auto" role="region" aria-label="Bảng WorkInbox" tabIndex={0}>
          <table className="w-full text-left text-xs">
            <caption className="sr-only">{labels[source]} — dữ liệu nguồn, không suy diễn mức độ</caption>
            <thead><tr>{['Đối tượng / ID', source === 'alerts' ? 'Severity gốc' : 'Trạng thái gốc', 'Lý do / tóm tắt', 'Chi tiết'].map(h => <th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead>
            <tbody>{filtered.map(r => <tr key={r.key} className="border-t border-border">
              <td className="p-2 break-words">{shown(r.name)}<div className="text-muted-foreground">{r.identity}</div></td>
              <td className="p-2">{shown(r.status)}</td><td className="p-2 break-words">{shown(r.reason)}</td>
              <td className="p-2"><Button type="button" variant="outline" aria-label={`Xem ${labels[source]} ${r.identity}`}
                onClick={e => { trigger.current = e.currentTarget; setSelected(r) }}>Xem chi tiết</Button></td>
            </tr>)}</tbody>
          </table>
        </div>}
      <Dialog open={selected !== null} onOpenChange={open => { if (!open) setSelected(null) }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto motion-reduce:animate-none" onCloseAutoFocus={e => { e.preventDefault(); trigger.current?.focus() }}>
          <DialogTitle>{selected?.name || 'Chi tiết nguồn'}</DialogTitle>
          <DialogDescription>Dữ liệu gốc của {selected?.key}. Chỉ xem trên máy; chưa có thời điểm quan sát từng dòng.</DialogDescription>
          <dl className="space-y-2 text-xs">{selected && Object.entries(selected.detail).map(([key, value]) =>
            <div key={key}><dt className="font-semibold">{key}</dt><dd className="break-words whitespace-pre-wrap">{Array.isArray(value) ? JSON.stringify(value) : shown(String(value ?? ''))}</dd></div>)}</dl>
          <Button type="button" variant="outline" onClick={() => setSelected(null)}>Đóng chi tiết</Button>
        </DialogContent>
      </Dialog>
    </section>
  )
}
