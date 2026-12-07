import { describe, expect, it } from 'vitest'
import { groupAccounts } from '../lib/accountGrouping'

const labels = { bm: 'No BM', via: 'No VIA', client: 'No client' }
const account = (id: string) => ({ id, business_manager_id: null as string | null,
  business_manager_name: null as string | null, personal_account_reference_id: null as string | null,
  personal_account_reference_label: null as string | null,
  facebook_identities: [] as { id?: string | null; label?: string | null }[], client_name: '' })
const bm = (id: string, key: string, name = 'Shared') => ({ ...account(id), business_manager_id: key, business_manager_name: name })
const via = (id: string, identities: ReturnType<typeof account>['facebook_identities']) => ({ ...account(id), facebook_identities: identities })

describe('current-page account grouping', () => {
  it('separates duplicate BM names by exact ID and adds display suffixes only on collision', () => {
    const groups = groupAccounts([bm('a', 'bm-1'), bm('b', 'bm-2')], 'bm', labels)!
    expect(groups.map(([title, items]) => [title, items.map(a => a.id)])).toEqual([
      ['Shared (bm-1)', ['a']], ['Shared (bm-2)', ['b']],
    ])
    expect(groupAccounts([bm('a', 'bm-1')], 'bm', labels)![0][0]).toBe('Shared')
  })
  it('merges renamed BM labels by ID, keeps stable group identity and deduplicates accounts', () => {
    const before = groupAccounts([bm('a', 'bm-1', 'Old')], 'bm', labels)!
    const after = groupAccounts([bm('a', 'bm-1', 'New'), bm('b', 'bm-1', 'Old'), bm('a', 'bm-1')], 'bm', labels)!
    expect(after).toHaveLength(1)
    expect(after[0][0]).toBe('New')
    expect(after[0][1].map(a => a.id)).toEqual(['a', 'b'])
    expect(after[0][2]).toBe(before[0][2])
  })
  it('separates duplicate VIA labels and preserves multi-VIA membership without duplicate rows', () => {
    const groups = groupAccounts([via('a', [{ id: 'v1', label: 'Same' }, { id: 'v1', label: 'Renamed' },
      { id: 'v2', label: 'Same' }]), via('b', [{ id: 'v1', label: 'New' }])], 'via', labels)!
    expect(groups.map(([title, items]) => [title, items.map(a => a.id)])).toEqual([
      ['Same (v1)', ['a', 'b']], ['Same (v2)', ['a']],
    ])
    expect(groupAccounts([via('a', [{ id: 'v1', label: 'New' }])], 'via', labels)![0][2]).toBe(groups[0][2])
  })
  it('uses exact legacy VIA IDs only when the identity list is absent or empty', () => {
    const legacy = { ...account('a'), personal_account_reference_id: 'v1', personal_account_reference_label: 'Old' }
    const groups = groupAccounts([legacy, via('b', [{ id: 'v1', label: 'New' }])], 'via', labels)!
    expect(groups).toHaveLength(1)
    expect(groups[0][1].map(a => a.id)).toEqual(['a', 'b'])
    expect(groupAccounts([{ ...legacy, facebook_identities: undefined }], 'via', labels)![0][2]).toBe(groups[0][2])
    expect(groupAccounts([{ ...legacy, facebook_identities: [{ id: 'v2', label: 'Other' }] }], 'via', labels)![0][2]).not.toBe(groups[0][2])
  })
  it('never merges unknown BM or legacy VIA records by their labels', () => {
    for (const mode of ['bm', 'via'] as const) {
      const rows = ['a', 'b'].map(id => ({ ...account(id), business_manager_name: 'Same', personal_account_reference_label: 'Same' }))
      const groups = groupAccounts(rows, mode, labels)!
      expect(groups).toHaveLength(2)
      expect(new Set(groups.map(g => g[2])).size).toBe(2)
      expect(groups.map(g => g[1].map(a => a.id))).toEqual([['a'], ['b']])
    }
  })
  it('isolates missing identity IDs per account and index, even with a legacy fallback ID', () => {
    const a = { ...via('a', [{ label: 'Same' }, { id: '', label: 'Same' }]), personal_account_reference_id: 'v1' }
    const groups = groupAccounts([a, a, via('b', [{ id: null, label: 'Same' }])], 'via', labels)!
    expect(groups).toHaveLength(3)
    expect(new Set(groups.map(g => g[2])).size).toBe(3)
    expect(groups.map(g => g[1].map(a => a.id))).toEqual([['a'], ['a'], ['b']])
    expect(groupAccounts([via('a', [{}])], 'via', labels)![0][0]).toBe(labels.via)
  })
  it('preserves legacy client grouping, whitespace, fallback and membership behavior', () => {
    const a = { ...account('a'), client_name: ' Client ' }
    const groups = groupAccounts([a, a, { ...account('b'), client_name: 'Client' }, account('c')], 'client', labels)!
    expect(groups.map(([title, items]) => [title, items.map(a => a.id)])).toEqual([
      ['Client', ['a', 'a', 'b']], ['No client', ['c']],
    ])
  })
  it('does not group all mode or invent rows outside the supplied filtered page', () => {
    expect(groupAccounts([account('a')], 'all', labels)).toBeNull()
    expect(groupAccounts([], 'bm', labels)).toEqual([])
    expect(groupAccounts([bm('visible', 'bm')], 'bm', labels)![0][1].map(a => a.id)).toEqual(['visible'])
  })
})
