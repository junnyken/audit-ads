import { useRef, useState } from 'react'
import { downloadExperimentalZip } from '../lib/desktopExperimentalDownload'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction } from './primitives/alert-dialog'
import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '../lib/api'
import { useI18n } from '../i18n'
import { Button } from './primitives/button'
import { Card, CardContent, CardHeader, CardTitle } from './primitives/card'

type ReleaseMetadata = {
  version?: unknown
  sha256?: unknown
  experimental_download_available?: unknown
  checksum_status?: unknown
  available?: unknown
  trust_state?: unknown
  status?: unknown
}
const blockers = ['missing', 'checksum_unknown', 'checksum_mismatch', 'unverified'] as const

/** Experimental consent is separate from stable release trust. */
export function DesktopReleaseCard() {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<'started' | 'ticketError' | null>(null)
  const inFlight = useRef(false)
  const query = useQuery({
    queryKey: ['desktop-release-status'],
    queryFn: () => api.get<ReleaseMetadata>('/api/v1/extension/desktop-release-status'),
    retry: false,
  })
  const data = query.data
  const version = typeof data?.version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(data.version) ? data.version : null
  const hash = typeof data?.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(data.sha256) ? data.sha256 : null
  const status = blockers.find(value => value === data?.status) ?? 'unverified'
  const reason = query.isPending ? 'loading' : query.isError
    ? (query.error instanceof ApiError && [401, 403].includes(query.error.status) ? 'unauthorized' : 'error')
    : status
  const eligible = !query.isPending && !query.isError && data?.experimental_download_available === true &&
    data?.available === false && data?.trust_state === 'unverified' && data?.checksum_status === 'matched' && data?.status === 'unverified' && !!version && !!hash
  async function confirmDownload() {
    if (!eligible || !acknowledged || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setResult(null)
    try {
      const ticket = await api.post<unknown>('/api/v1/extension/desktop-download-ticket', {})
      if (!ticket || typeof ticket !== 'object' || (ticket as Record<string, unknown>).version !== version) throw new Error('Release changed')
      await downloadExperimentalZip(ticket)
      setResult('started')
      setOpen(false)
    } catch {
      setResult('ticketError')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  return <section id="desktop-downloads" aria-labelledby="desktop-download-title" tabIndex={-1}>
    <Card>
      <CardHeader><CardTitle id="desktop-download-title">{t('desktopDownload.title')}</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-ink-muted">{t('desktopDownload.location')}</p>
        <p role={query.isError ? 'alert' : 'status'}>{t(`desktopDownload.${reason}`)}</p>
        {!query.isPending && !query.isError && <>
          <p>{version ? t('desktopDownload.version', { version }) : t('desktopDownload.unknownVersion')}</p>
          <p className="break-all font-mono text-sm">{hash ? t('desktopDownload.hash', { hash }) : t('desktopDownload.hashUnknown')}</p>
        </>}
        <Button disabled aria-describedby="desktop-download-policy">{t('desktopDownload.download')}</Button>
        <p>{t('desktopDownload.proposal')}</p>
        <Button disabled={!eligible || busy} onClick={() => { setAcknowledged(false); setResult(null); setOpen(true) }}>{t('desktopDownload.experimental')}</Button>
        {result && !open && <p role={result === 'ticketError' ? 'alert' : 'status'}>{t(`desktopDownload.${result}`)}</p>}
        <AlertDialog open={open} onOpenChange={next => { if (!busy) setOpen(next) }}>
          <AlertDialogContent>
            <AlertDialogTitle>{t('desktopDownload.experimental')}</AlertDialogTitle>
            <AlertDialogDescription>{t('desktopDownload.warning')}</AlertDialogDescription>
            <p>{t('desktopDownload.version', { version: version ?? '—' })}</p>
            <p className="break-all font-mono text-sm">{t('desktopDownload.hash', { hash: hash ?? '—' })}</p>
            <label><input type="checkbox" checked={acknowledged} disabled={busy} onChange={event => setAcknowledged(event.target.checked)} /> {t('desktopDownload.acknowledge')}</label>
            {result === 'ticketError' && <p role="alert">{t('desktopDownload.ticketError')}</p>}
            <AlertDialogCancel disabled={busy}>{t('desktopDownload.cancel')}</AlertDialogCancel>
            <AlertDialogAction disabled={!eligible || !acknowledged || busy || result === 'ticketError'} onClick={event => { event.preventDefault(); void confirmDownload() }}>{t(busy ? 'desktopDownload.downloading' : 'desktopDownload.confirm')}</AlertDialogAction>
          </AlertDialogContent>
        </AlertDialog>
        <p id="desktop-download-policy" className="text-sm text-ink-muted">{t('desktopDownload.policy')}</p>
      </CardContent>
    </Card>
  </section>
}
