import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { useI18n } from '../i18n'
import type { TranslationKey } from '../i18n'
import { ApiError } from '../lib/api'
import { groupsApi, type Group, type Metadata, type Rule, type Check } from '../lib/groups'
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from '../components/primitives/alert-dialog'
import { Button } from '../components/primitives/button'

const initial: Metadata = { display_name: '', ownership_type: 'unknown', declared_role: 'unknown', membership: 'unknown', source: 'unknown', observed_at: null, responsible_member_id: null }
const metadataOnly = (g: Metadata): Metadata => Object.fromEntries(Object.keys(initial).map(key => [key, g[key as keyof Metadata]])) as unknown as Metadata
const rule = (): Rule => ({ rule_id: '', severity: 'warn', mode: 'whole_word', terms: [], exceptions: [] })
const canonicalGroupUrl = (id: string) => `https://www.facebook.com/groups/${id}/`
const fieldClass = 'w-full rounded border border-line bg-surface p-2 text-ink'
export default function Groups() {
  const { user } = useAuth()
  if (!user || !['owner', 'admin'].includes(user.role)) return <Denied />
  return <Workspace key={`${user.workspace.id}:${user.id}:${user.role}`} scope={`${user.workspace.id}:${user.id}:${user.role}`} />
}
// Only bounded HTTP status and an opaque request identifier may leave ApiError.
function safeErrorContext(error: unknown) {
  if (!(error instanceof ApiError)) return ''
  const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? `HTTP ${error.status}` : ''
  const requestId = typeof error.requestId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(error.requestId) ? `Request ID: ${error.requestId}` : ''
  return [status, requestId].filter(Boolean).join(' · ')
}
function Denied({ error }: { error?: unknown }) { const { t } = useI18n(); return <p role="alert">{t('groups.denied')} {safeErrorContext(error)}</p> }
function Workspace({ scope }: { scope: string }) {
  const { t } = useI18n()
  const label = (key: string) => t(`groups.${key}` as TranslationKey)
  const cache = useQueryClient()
  const [page, setPage] = useState(1)
  const [archived, setArchived] = useState('exclude')
  const [filter, setFilter] = useState('all')
  const [id, setId] = useState<string | null>(null)
  const [metadata, setMetadata] = useState<Metadata>(initial)
  const [external, setExternal] = useState('')
  const [url, setUrl] = useState('')
  const autoUrl = useRef<string | null>(null)
  const urlInput = useRef<HTMLInputElement>(null)
  const urlMismatch = !id && url !== '' && url !== canonicalGroupUrl(external)
  const [rules, setRules] = useState<Rule[]>([rule()])
  const [rid, setRid] = useState<string>()
  const [text, setText] = useState('')
  const [storedResult, setResult] = useState<Check>()
  const [confirm, setConfirm] = useState(false)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [stale, setStale] = useState(false)
  const list = useQuery({ queryKey: ['groups', scope, 'list', page, archived], queryFn: () => groupsApi.list(page, archived), retry: false })
  const detail = useQuery({ queryKey: ['groups', scope, id], queryFn: () => groupsApi.detail(id!), enabled: !!id, retry: false })
  const history = useQuery({ queryKey: ['groups', scope, id, 'rules'], queryFn: () => groupsApi.rules(id!), enabled: !!id, retry: false })
  const group = detail.data
  const result = storedResult && storedResult.group_version === group?.version && (!storedResult.revision_id || storedResult.revision_id === group?.active_rules_id) ? storedResult : undefined
  const deniedRead = [list.error, detail.error, history.error].some(e => e instanceof ApiError && e.status === 403)
  const errorKey = (e: unknown) => e instanceof ApiError && e.status === 403 ? 'denied' : e instanceof ApiError && e.status === 409 ? 'conflict' : 'error'
  async function act(operation: () => Promise<unknown>, readId?: string, creating = false, reportWrite = true) {
    if (busy.current) return
    busy.current = true; setPending(true); setError(''); setNotice(''); setResult(undefined)
    try {
      const written = await operation()
      const target = creating ? (written as Group).id : readId
      await cache.invalidateQueries({ queryKey: ['groups', scope] })
      if (target) {
        const stored = await groupsApi.detail(target)
        const revisions = await groupsApi.rules(target)
        cache.setQueryData(['groups', scope, target], stored)
        cache.setQueryData(['groups', scope, target, 'rules'], revisions)
        setId(target); setMetadata(metadataOnly(stored)); setStale(false)
      }
      if (written && typeof written === 'object' && 'revision' in written) {
        const saved = written.revision as { id: string; state: string }
        setRid(saved.state === 'draft' ? saved.id : undefined)
        if (saved.state === 'approved') setRules([rule()])
      }
      setStale(false); setNotice(reportWrite ? 'readback' : ''); setConfirm(false)
    } catch (e) {
      const invalidCreate = creating && e instanceof ApiError && e.status === 422
      setError(invalidCreate ? 'invalidCreate' : errorKey(e)); setStale(!invalidCreate)
    }
    finally { busy.current = false; setPending(false) }
  }
  async function reload() {
    await act(async () => {
      if (id) { const stored = await groupsApi.detail(id); setMetadata(metadataOnly(stored)) }
    }, id ?? undefined, false, false)
  }
  function resetCheck() { setResult(undefined); setNotice('stale') }
  const input = (key: keyof Metadata, title: string, type = 'text') => <label className="block">{label(title)}<input className={fieldClass} type={type} value={metadata[key] ?? ''} maxLength={key === 'display_name' ? 160 : undefined} required={key === 'display_name'} onChange={e => { setMetadata({ ...metadata, [key]: e.target.value || null }); resetCheck() }} /></label>
  function select(key: keyof Metadata, title: string, values: string[]) {
    return <label className="block">{label(title)}<select className={fieldClass} value={String(metadata[key])} onChange={e => { setMetadata({ ...metadata, [key]: e.target.value }); resetCheck() }}>{values.map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
  }
  const unavailable = pending || stale || !!group?.archived_at || (!!id && (!group || detail.isError || history.isError))
  if (deniedRead) return <Denied error={[list.error, detail.error, history.error].find(e => e instanceof ApiError && e.status === 403)} />
  return <main className="space-y-4 p-4 text-ink">
    <h1 className="flex items-center gap-2 text-xl font-semibold"><Users aria-hidden="true" />{label('title')}</h1>
    <p className="rounded border border-line p-3">{label('notice')}</p>
    {error && <p role="alert">{label(error)}</p>}
    {notice && <p role="status">{label(notice)}</p>}
    <Button disabled={pending} onClick={() => void reload()}>{label('reload')}</Button>
    <section className="space-y-3 rounded border border-line p-4">
      <label>{label('archive')}<select className={fieldClass} value={archived} disabled={pending} onChange={e => { setArchived(e.target.value); setPage(1) }}><option value="exclude">{label('active')}</option><option value="only">{label('archived')}</option><option value="all">{label('all')}</option></select></label>
      <label>{label('filter')}<select className={fieldClass} value={filter} onChange={e => setFilter(e.target.value)}>{['all', 'own_admin', 'other_joined', 'unknown'].map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
      {list.isFetching ? <p role="status">{label('loading')}</p> : list.isError ? <p role="alert">{label(errorKey(list.error))} {safeErrorContext(list.error)}</p> : list.isSuccess ? <ul>{list.data?.items.filter(g => filter === 'all' || filter === g.ownership_type).map(g => <li key={g.id}><Button variant="ghost" disabled={pending} onClick={() => { setId(g.id); setMetadata(metadataOnly(g)); void act(async () => undefined, g.id, false, false); setRid(undefined); setRules([rule()]); setText(''); setResult(undefined); setStale(false); setError(''); setNotice(''); setConfirm(false) }}>{g.display_name} · {label(g.ownership_type)} {g.archived_at && label('archived')}</Button></li>)}</ul> : null}
      {list.isSuccess && !list.isFetching && !list.data.items.filter(g => filter === 'all' || filter === g.ownership_type).length && <p>{label('empty')}</p>}
      <div className="flex flex-wrap gap-2"><Button disabled={pending || list.isFetching || list.isError || page === 1} onClick={() => setPage(page - 1)}>{label('prev')}</Button><span>{label('page')} {page}</span><Button disabled={pending || list.isFetching || !list.isSuccess || !list.data || page * 25 >= list.data.total} onClick={() => setPage(page + 1)}>{label('next')}</Button></div>
    </section>
    <Button disabled={pending} onClick={() => { setId(null); setMetadata(initial); setExternal(''); setUrl(''); autoUrl.current = null; setStale(false); setError(''); setNotice(''); setResult(undefined); setConfirm(false) }}>{label('create')}</Button>
    {id && (detail.isFetching || history.isFetching) && <p role="status">{label('loading')}</p>}
    {id && (detail.isError || history.isError) && <p role="alert">{label(errorKey(detail.error ?? history.error))}</p>}
    <form noValidate className="grid gap-3 rounded border border-line p-4 md:grid-cols-2" onSubmit={e => {
      e.preventDefault()
      if (unavailable || busy.current) return
      for (const field of Array.from(e.currentTarget.elements)) {
        if (!(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement)) continue
        if (!field.checkValidity() || (field === urlInput.current && url !== canonicalGroupUrl(external))) {
          field.focus(); field.reportValidity(); return
        }
      }
      void act(() => group && id ? groupsApi.edit(group, metadata) : groupsApi.create({ ...metadata, external_group_id: external, canonical_url: url }), id ?? undefined, !id) }}>
      <fieldset disabled={unavailable} className="contents">
        {!id && <>
          <label>{label('external')}<input className={fieldClass} required pattern="[1-9][0-9]{0,39}" value={external} onChange={e => {
            const next = e.target.value
            setExternal(next)
            if (url === '' || url === autoUrl.current) {
              const derived = /^[1-9][0-9]{0,39}$/.test(next) ? canonicalGroupUrl(next) : ''
              setUrl(derived); autoUrl.current = derived || null
            }
          }} /></label>
          <div><label>{label('url')}<input ref={urlInput} className={fieldClass} required type="url" value={url} aria-invalid={urlMismatch} aria-describedby="group-url-help group-url-error" onChange={e => { setUrl(e.target.value); autoUrl.current = null }} /></label>
            <p id="group-url-help">{label('urlHelp')}</p>
            <p id="group-url-error" role={urlMismatch ? 'alert' : undefined}>{urlMismatch && label('urlMismatch')}</p>
          </div>
        </>}
        {id && group && <p>{group.canonical_url} · {label('version')} {group.version} · {label('activeRules')} {group.active_rules_id ?? label('no_approved_rules')} {group.archived_at && label('archived')}</p>}
        {input('display_name', 'name')}{select('ownership_type', 'type', ['unknown', 'own_admin', 'other_joined'])}
        {select('source', 'source', ['unknown', 'manual_attestation'])}{select('declared_role', 'role', ['unknown', 'owner', 'admin', 'moderator', 'member'])}
        {select('membership', 'membership', ['unknown', 'joined', 'not_joined'])}{input('observed_at', 'observed')}{input('responsible_member_id', 'responsible')}
        <Button type="submit">{label(id ? 'save' : 'create')}</Button>
      </fieldset>
    </form>
    {group && id && <section className="space-y-4 rounded border border-line p-4">
      <Button variant="destructive" disabled={unavailable} onClick={() => setConfirm(true)}>{label('archive')}</Button>
      <AlertDialog open={confirm} onOpenChange={setConfirm}><AlertDialogContent><AlertDialogTitle>{label('archive')}</AlertDialogTitle><AlertDialogDescription>{group.display_name}: {label('confirm')}</AlertDialogDescription><AlertDialogCancel asChild><Button disabled={pending}>{label('cancel')}</Button></AlertDialogCancel><Button variant="destructive" disabled={unavailable} onClick={() => void act(() => groupsApi.archive(group), group.id)}>{label('confirm')}</Button></AlertDialogContent></AlertDialog>
      <h2>{label('history')}</h2><p>{label('provenance')}</p>
      {!history.data?.length && <p>{label('empty')}</p>}
      {history.data?.map(r => <article key={r.id} className="space-y-2 border-b border-line py-2"><p>{r.revision} · {label(r.state)} · {r.content_hash} · {r.approved_by} {r.approved_at}</p>
        <ul>{r.rules_json.map(item => <li key={item.rule_id}>{item.rule_id} · {label(item.severity)} · {label(item.mode)} · {item.terms.join(', ')} · {label('exceptions')}: {item.exceptions.join(', ')}</li>)}</ul>
        {r.state === 'draft' && <><Button disabled={unavailable} onClick={() => { setRid(r.id); setRules(structuredClone(r.rules_json)); resetCheck() }}>{label('editDraft')}</Button><Button disabled={unavailable} onClick={() => void act(() => groupsApi.approve(group, r.id), id)}>{label('approve')}</Button></>}
      </article>)}
      <Button disabled={unavailable} onClick={() => { setRid(undefined); setRules([rule()]); resetCheck() }}>{label('newRevision')}</Button>
      <form onSubmit={e => { e.preventDefault(); void act(() => groupsApi.saveRules(group, rules.map(r => ({ ...r, exceptions: r.exceptions.filter(v => v.trim()) })), rid), id) }}>
        <fieldset disabled={unavailable} className="space-y-3"><legend>{label('draft')} {rid}</legend>
          {rules.map((r, index) => {
            const change = (patch: Partial<Rule>) => { setRules(rules.map((v, i) => i === index ? { ...v, ...patch } : v)); resetCheck() }
            return <div key={index} className="grid gap-2 border border-line p-3 md:grid-cols-2">
              <label>{label('ruleId')}<input className={fieldClass} required maxLength={120} value={r.rule_id} onChange={e => change({ rule_id: e.target.value })} /></label>
              <label>{label('severity')}<select className={fieldClass} value={r.severity} onChange={e => change({ severity: e.target.value as Rule['severity'] })}>{['warn', 'block'].map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
              <label>{label('mode')}<select className={fieldClass} value={r.mode} onChange={e => change({ mode: e.target.value as Rule['mode'] })}>{['whole_word', 'substring'].map(v => <option key={v} value={v}>{label(v)}</option>)}</select></label>
              {(['terms', 'exceptions'] as const).map(key => <label key={key}>{label(key)}<textarea className={fieldClass} required={key === 'terms'} value={r[key].join('\n')} onChange={e => change({ [key]: e.target.value.split('\n') })} /></label>)}
              <Button type="button" disabled={rules.length === 1} onClick={() => { setRules(rules.filter((_, i) => i !== index)); resetCheck() }}>{label('remove')}</Button>
            </div>
          })}
          <Button type="button" disabled={rules.length >= 100} onClick={() => { setRules([...rules, rule()]); resetCheck() }}>{label('add')}</Button>
          <Button type="submit">{label('saveRules')}</Button>
        </fieldset>
      </form>
      <form onSubmit={e => { e.preventDefault(); if (busy.current) return; busy.current = true; setPending(true); setResult(undefined); setError(''); void groupsApi.check(group, text).then(value => { if (value.group_version !== group.version || (value.revision_id && value.revision_id !== group.active_rules_id)) { setStale(true); setNotice('stale') } else setResult(value) }).catch(e => setError(errorKey(e))).finally(() => { busy.current = false; setPending(false) }) }}>
        <label>{label('text')}<textarea className={fieldClass} disabled={pending} maxLength={20000} value={text} onChange={e => { setText(e.target.value); resetCheck() }} /></label>
        <Button type="submit" disabled={unavailable}>{label('check')}</Button>
      </form>
      <div role="status" className="break-words border border-line p-3"><p>{label(result?.status === 'no_matches' ? 'clear' : result?.status ?? 'not_checked')}</p>
        {result?.reason && <p>{label(result.reason)}</p>}
        {result && <p>{result.matcher_version} · {label('version')} {result.group_version} · {result.revision} · {result.content_hash}</p>}
        {result?.matches.map(m => <p key={m.rule_id}>{m.rule_id} · {label(m.severity)} · {label('count')}: {m.count}</p>)}
      </div>
    </section>}
  </main>
}
