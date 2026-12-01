import { expect, it } from 'vitest'
import { groupsVi, groupsEn } from '../i18n/groups'
import { vi } from '../i18n/vi'
import { en } from '../i18n/en'
it('registers all proposed wording in both dictionaries with identical keys', () => {
 expect(Object.keys(groupsVi).sort()).toEqual(Object.keys(groupsEn).sort())
 for (const key of Object.keys(groupsVi) as (keyof typeof groupsVi)[]) { expect(vi[key]).toBe(groupsVi[key]); expect(en[key]).toBe(groupsEn[key]); expect(en[key].length).toBeGreaterThan(0) }
 expect(groupsVi['groups.notice']).toContain('[ĐỀ XUẤT — chờ duyệt]')
})
