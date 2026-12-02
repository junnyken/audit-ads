import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '../lib/api'
import { useI18n } from '../i18n'
import { Button } from './primitives/button'
import { Card, CardContent, CardHeader, CardTitle } from './primitives/card'

type ReleaseMetadata = {
  version?: unknown
  sha256?: unknown
  available?: unknown
  trust_state?: unknown
  status?: unknown
}
const blockers = ['missing', 'checksum_unknown', 'checksum_mismatch', 'unverified'] as const

/** Fail closed: this server has no independently verified release eligibility policy.
 * Do not add a ticket/redirect flow until that policy and Windows acceptance exist.
 */
export function DesktopReleaseCard() {
  const { t } = useI18n()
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
        <p id="desktop-download-policy" className="text-sm text-ink-muted">{t('desktopDownload.policy')}</p>
      </CardContent>
    </Card>
  </section>
}
