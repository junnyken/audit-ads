import { useState } from 'react'
import type { Group, Metadata, Revision, Rule } from '../../../../frontend/src/lib/groups'
import { Button } from '../components/ui/button'
import { Textarea } from '../components/ui/textarea'

export type GroupWrite =
  | { operation: 'create'; payload: Metadata & { external_group_id: string; canonical_url: string } }
  | { operation: 'edit'; groupId: string; version: number; payload: Metadata }
  | { operation: 'saveRules'; groupId: string; version: number; revisionId?: string; payload: { source: 'manual'; source_url: string; rules: Rule[] } }
  | { operation: 'approve' | 'archive'; groupId: string; version: number; revisionId?: string; payload: Record<string, never> }
const blank: Metadata = { display_name: '', ownership_type: 'unknown', responsible_member_id: null, declared_role: 'unknown', membership: 'unknown', source: 'unknown', observed_at: null }
const newRule = (): Rule => ({ rule_id: '', severity: 'warn', mode: 'whole_word', terms: [], exceptions: [] })
const inputClass = 'block w-full rounded border bg-background p-2 text-sm'

// VI wording: manual Cloud declarations only; forms are transient and never persisted.
export function GroupMetadataForm({ group, disabled, save, cancel }: {
  group: Group | null; disabled: boolean; save: (write: GroupWrite) => Promise<boolean>; cancel: () => void
}) {
  const [metadata, setMetadata] = useState<Metadata>(() => group ? {
    display_name: group.display_name, ownership_type: group.ownership_type, responsible_member_id: group.responsible_member_id,
    declared_role: group.declared_role, membership: group.membership, source: group.source, observed_at: group.observed_at,
  } : blank)
  const [external, setExternal] = useState('')
  const field = (key: keyof Metadata, value: string) => setMetadata(old => ({ ...old, [key]: value || null }))
  return <form className="space-y-3 rounded border p-4" aria-label={group ? 'Sửa Group' : 'Tạo Group'} onSubmit={event => {
    event.preventDefault()
    void save(group ? { operation: 'edit', groupId: group.id, version: group.version, payload: metadata }
      : { operation: 'create', payload: { ...metadata, external_group_id: external, canonical_url: `https://www.facebook.com/groups/${external}/` } }).then(ok => { if (ok) cancel() })
  }}>
    <fieldset disabled={disabled} className="space-y-3">
      <legend>{group ? 'Sửa thông tin Group' : 'Tạo Group trong sổ Cloud'}</legend>
      {!group && <label className="block">ID Group Facebook (chỉ số)<input className={inputClass} required pattern="[1-9][0-9]{0,39}" maxLength={40} value={external} onChange={e => setExternal(e.target.value)} /></label>}
      <label className="block">Tên Group<input className={inputClass} required maxLength={160} value={metadata.display_name} onChange={e => field('display_name', e.target.value)} /></label>
      <label className="block">Loại sở hữu<select className={inputClass} value={metadata.ownership_type} onChange={e => field('ownership_type', e.target.value)}>
        <option value="unknown">Chưa rõ</option><option value="own_admin">Nhóm mình quản trị</option><option value="other_joined">Nhóm khác đã tham gia</option>
      </select></label>
      <label className="block">Vai trò khai báo<select className={inputClass} value={metadata.declared_role} onChange={e => setMetadata(old => ({ ...old, declared_role: e.target.value as Metadata['declared_role'], source: 'manual_attestation' }))}>
        <option value="unknown">Chưa rõ</option><option value="owner">Chủ nhóm</option><option value="admin">Quản trị viên</option><option value="moderator">Kiểm duyệt viên</option><option value="member">Thành viên</option>
      </select></label>
      <label className="block">Tình trạng tham gia<select className={inputClass} value={metadata.membership} onChange={e => setMetadata(old => ({ ...old, membership: e.target.value as Metadata['membership'], source: 'manual_attestation' }))}>
        <option value="unknown">Chưa rõ</option><option value="joined">Đã tham gia</option><option value="not_joined">Chưa tham gia</option>
      </select></label>
      <label className="block">ID thành viên phụ trách (nếu có)<input className={inputClass} maxLength={36} value={metadata.responsible_member_id ?? ''} onChange={e => field('responsible_member_id', e.target.value)} /></label>
      <p className="text-sm text-muted-foreground">Thông tin do bạn khai báo; ứng dụng không tự tải danh sách nhóm Facebook.</p>
      <Button type="submit">Lưu Group</Button> <Button type="button" variant="outline" onClick={cancel}>Hủy</Button>
    </fieldset>
  </form>
}

export function GroupRulesForm({ group, revision, disabled, save, cancel }: {
  group: Group; revision?: Revision; disabled: boolean; save: (write: GroupWrite) => Promise<boolean>; cancel: () => void
}) {
  const [rules, setRules] = useState<Rule[]>(() => revision ? revision.rules_json.map(rule => ({ ...rule })) : [newRule()])
  function update(index: number, patch: Partial<Rule>) { setRules(old => old.map((rule, i) => i === index ? { ...rule, ...patch } : rule)) }
  return <form aria-label="Bản nháp nội quy" className="space-y-3 rounded border p-4" onSubmit={e => {
    e.preventDefault()
    void save({ operation: 'saveRules', groupId: group.id, version: group.version, revisionId: revision?.id,
      payload: { source: 'manual', source_url: group.canonical_url, rules } }).then(ok => { if (ok) cancel() })
  }}>
    <fieldset disabled={disabled} className="space-y-3"><legend>{revision ? 'Sửa bản nháp nội quy' : 'Tạo bản nháp nội quy'}</legend>
      <p className="text-sm">Mỗi dòng là một cụm từ, tối đa 120 ký tự; tổng cụm từ và ngoại lệ mỗi quy tắc không quá 20.</p>
      {rules.map((rule, i) => <div key={i} className="space-y-2 rounded border p-3">
        <label className="block">Mã quy tắc {i + 1}<input className={inputClass} required maxLength={120} value={rule.rule_id} onChange={e => update(i, { rule_id: e.target.value })} /></label>
        <label className="block">Mức độ<select className={inputClass} value={rule.severity} onChange={e => update(i, { severity: e.target.value as Rule['severity'] })}><option value="warn">Cảnh báo</option><option value="block">Chặn</option></select></label>
        <label className="block">Cách khớp<select className={inputClass} value={rule.mode} onChange={e => update(i, { mode: e.target.value as Rule['mode'] })}><option value="whole_word">Nguyên từ</option><option value="substring">Chuỗi con</option></select></label>
        <label className="block">Cụm từ<Textarea required maxLength={2419} value={rule.terms.join('\n')} onChange={e => update(i, { terms: e.target.value.split('\n') })} /></label>
        <label className="block">Ngoại lệ<Textarea maxLength={2298} value={rule.exceptions.join('\n')} onChange={e => update(i, { exceptions: e.target.value ? e.target.value.split('\n') : [] })} /></label>
        <Button type="button" variant="outline" disabled={rules.length <= 1} onClick={() => setRules(old => old.filter((_, n) => n !== i))}>Bỏ quy tắc {i + 1}</Button>
      </div>)}
      <Button type="button" variant="outline" disabled={rules.length >= 100} onClick={() => setRules(old => [...old, newRule()])}>Thêm quy tắc</Button>{' '}
      <Button type="submit">Lưu bản nháp nội quy</Button>{' '}<Button type="button" variant="outline" onClick={cancel}>Hủy</Button>
    </fieldset>
  </form>
}
