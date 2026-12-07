import type { AdAccount } from './types'

type GroupableAccount = Pick<AdAccount, 'id' | 'business_manager_id' | 'business_manager_name' |
  'personal_account_reference_id' | 'personal_account_reference_label' | 'client_name'> & {
  facebook_identities?: { id?: string | null; label?: string | null }[]
}
type Mode = 'all' | 'bm' | 'via' | 'client'
type Labels = { bm: string; via: string; client: string }
export type AccountGroup<T> = [title: string, accounts: T[], groupId: string]

/** Groups only the supplied page. Labels never establish BM/VIA identity. */
export function groupAccounts<T extends GroupableAccount>(rows: T[], mode: Mode, labels: Labels): AccountGroup<T>[] | null {
  if (mode === 'all') return null
  const groups = new Map<string, { title: string; suffix: string; items: T[]; seen: Set<string> }>()
  for (const account of rows) {
    const memberships = mode === 'bm'
      ? [{ id: account.business_manager_id, label: account.business_manager_name }]
      : mode === 'via'
        ? account.facebook_identities?.length ? account.facebook_identities
          : [{ id: account.personal_account_reference_id, label: account.personal_account_reference_label }]
        : [{ id: account.client_name?.trim() || labels.client, label: account.client_name?.trim() || labels.client }]
    memberships.forEach((membership, index) => {
      const id = membership.id
      const key = JSON.stringify(id ? [mode, id] : [mode, 'unresolved', account.id, index])
      const group = groups.get(key) ?? { title: '', suffix: id || `${account.id}:${index}`, items: [], seen: new Set<string>() }
      if (!group.title && membership.label) group.title = membership.label
      // Client retains its legacy name grouping and membership behavior.
      if (mode === 'client' || !group.seen.has(account.id)) {
        group.items.push(account)
        group.seen.add(account.id)
      }
      groups.set(key, group)
    })
  }
  const titleCounts = new Map<string, number>()
  for (const group of groups.values()) {
    group.title ||= labels[mode]
    titleCounts.set(group.title, (titleCounts.get(group.title) ?? 0) + 1)
  }
  return Array.from(groups, ([key, group]): AccountGroup<T> => [
    mode !== 'client' && titleCounts.get(group.title)! > 1 ? `${group.title} (${group.suffix})` : group.title,
    group.items,
    key,
  ])
}
