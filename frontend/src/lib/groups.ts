import { api } from './api'
export type Ownership = 'own_admin' | 'other_joined' | 'unknown'
export interface Metadata {
  display_name: string
  ownership_type: Ownership
  responsible_member_id: string | null
  declared_role: 'owner' | 'admin' | 'moderator' | 'member' | 'unknown'
  membership: 'joined' | 'not_joined' | 'unknown'
  source: 'manual_attestation' | 'unknown'
  observed_at: string | null
}
export interface Group extends Metadata {
  id: string; external_group_id: string; canonical_url: string; version: number
  active_rules_id: string | null; archived_at: string | null
}
export interface Rule {
  rule_id: string; severity: 'block' | 'warn'; terms: string[]
  mode: 'whole_word' | 'substring'; exceptions: string[]
}
export interface Revision {
  id: string; revision: number; version: number; state: 'draft' | 'approved'
  rules_json: Rule[]; content_hash: string; source: 'manual'; source_url: string | null
  approved_by: string | null; approved_at: string | null
}
export interface Check {
  status: 'not_checked' | 'violations' | 'warnings' | 'no_matches'
  reason?: 'archived' | 'no_approved_rules'; matcher_version: string; group_version: number
  revision?: number; revision_id?: string; content_hash?: string
  matches: { rule_id: string; severity: 'block' | 'warn'; count: number }[]
}
const base = '/api/v1/groups'
const match = (g: Group) => ({ 'If-Match': `"${g.version}"` })
export const groupsApi = {
  list: (page: number, archived: string) => api.get<{ items: Group[]; total: number }>(`${base}?page=${page}&page_size=25&archived=${archived}`),
  detail: (id: string) => api.get<Group>(`${base}/${id}`),
  rules: (id: string) => api.get<Revision[]>(`${base}/${id}/rules`),
  create: (body: Metadata & { external_group_id: string; canonical_url: string }) => api.post<Group>(base, body),
  edit: (g: Group, body: Metadata) => api.patch<Group>(`${base}/${g.id}`, body, match(g)),
  archive: (g: Group) => api.post<Group>(`${base}/${g.id}/archive`, {}, match(g)),
  saveRules: (g: Group, rules: Rule[], rid?: string) => {
    const body = { source: 'manual', source_url: g.canonical_url, rules }
    return rid ? api.patch<{ group_version: number; revision: Revision }>(`${base}/${g.id}/rules/${rid}`, body, match(g))
      : api.post<{ group_version: number; revision: Revision }>(`${base}/${g.id}/rules`, body, match(g))
  },
  approve: (g: Group, rid: string) => api.post<{ group_version: number; revision: Revision }>(`${base}/${g.id}/rules/${rid}/approve`, {}, match(g)),
  check: (g: Group, text: string) => api.post<Check>(`${base}/${g.id}/draft-check`, { text }),
}
