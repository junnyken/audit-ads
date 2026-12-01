import { useI18n } from '../i18n'

/** Display returned internal values without inventing evidence or Meta confidence. */
export function FanpageEvidence({ score, posts }: { score?: number | null; posts?: number | null }) {
  const { t } = useI18n()
  const value = (n: number | null | undefined) => typeof n === 'number' && Number.isFinite(n) ? String(n) : '—'
  return <span title={t('honest.fanpage.metricSource')} className="text-ink-muted">
    {t('honest.fanpage.metric', { score: value(score), posts: value(posts) })}
  </span>
}
