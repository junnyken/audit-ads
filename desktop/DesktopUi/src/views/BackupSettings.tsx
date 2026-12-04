import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'

export type BackupSettingsPayload = { enabled: boolean; scope: 'local' }

export function BackupSettings({ enabled, configRev, busy, onSave }: {
  enabled: boolean
  configRev: number
  busy: boolean
  onSave: (payload: BackupSettingsPayload) => void | Promise<void>
}) {
  const [draft, setDraft] = useState(enabled)
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  const requested = useRef(enabled)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  useEffect(() => {
    if (lock.current) {
      if (enabled === requested.current) { setFeedback('Đã lưu cấu hình sao lưu.'); setError(''); setDraft(enabled) }
      else { setError('Cấu hình đọc lại chưa khớp. Kiểm tra lựa chọn và lưu lại.'); setFeedback('') }
    } else setDraft(enabled)
    setPending(false)
    lock.current = false
  }, [enabled, configRev])

  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(() => { setError('Chưa nhận được xác nhận lưu. Hãy tải lại Cài đặt để kiểm tra.') }, 15000)
    return () => clearTimeout(timer)
  }, [pending])
  function failed() { lock.current = false; setPending(false); setError('Không gửi được cấu hình sao lưu. Hãy thử lưu lại.'); setFeedback('') }

  return <section className="group-backup-contrast p-5 space-y-3" aria-label="Cấu hình sao lưu tự động">
    <label className="flex items-center justify-between text-xs">
      <span>Sao lưu Két tự động mỗi ngày trên máy này</span>
      <input type="checkbox" role="switch" aria-checked={draft} checked={draft} disabled={busy || pending} onChange={(event) => { setDraft(event.target.checked); setFeedback(''); setError('') }} className="h-4 w-4 accent-primary" />
    </label>
    <p className="text-xs text-muted-foreground">Lưu chỉ cập nhật cấu hình, không chạy sao lưu ngay.</p>
    <Button size="sm" disabled={busy || pending} onClick={() => {
      if (lock.current || busy) return
      lock.current = true
      requested.current = draft
      setPending(true); setError(''); setFeedback('')
      try { Promise.resolve(onSave({ enabled: draft, scope: 'local' })).catch(failed) }
      catch { failed() }
    }}>{pending ? 'Đang lưu cấu hình sao lưu…' : 'Lưu cấu hình sao lưu'}</Button>
    <p role="status">{pending ? 'Đang chờ xác nhận cấu hình từ ứng dụng…' : feedback}</p>
    {error && <p role="alert">{error}</p>}
  </section>
}
