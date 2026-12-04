import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'

export type BackupSettingsPayload = { enabled: boolean; scope: 'local' }

export function BackupSettings({ enabled, configRev, busy, onSave }: {
  enabled: boolean
  configRev: number
  busy: boolean
  onSave: (payload: BackupSettingsPayload) => void
}) {
  const [draft, setDraft] = useState(enabled)
  const [pending, setPending] = useState(false)
  const lock = useRef(false)
  useEffect(() => {
    setDraft(enabled)
    setPending(false)
    lock.current = false
  }, [enabled, configRev])

  return <section className="p-5 space-y-3" aria-label="Cấu hình sao lưu tự động">
    <label className="flex items-center justify-between text-xs">
      <span>Sao lưu Két tự động mỗi ngày trên máy này</span>
      <input type="checkbox" role="switch" aria-label="Sao lưu tự động" aria-checked={draft} checked={draft} disabled={busy || pending} onChange={(event) => setDraft(event.target.checked)} className="h-4 w-4 accent-primary" />
    </label>
    <p className="text-xs text-muted-foreground">Lưu chỉ cập nhật cấu hình, không chạy sao lưu ngay.</p>
    <Button size="sm" disabled={busy || pending} onClick={() => {
      if (lock.current || busy) return
      lock.current = true
      setPending(true)
      try { onSave({ enabled: draft, scope: 'local' }) }
      catch { lock.current = false; setPending(false) }
    }}>{pending ? 'Đang lưu cấu hình sao lưu…' : 'Lưu cấu hình sao lưu'}</Button>
  </section>
}
