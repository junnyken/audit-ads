import { describe, expect, it } from 'vitest'
import { authPresentation } from '../lib/authState'

const base = { isLoggedIn: true, isAuthExpired: false, isOfflineSnapshot: false }
describe('desktop authentication evidence', () => {
  it('does not trust legacy token-presence isLoggedIn without evidence', () => {
    expect(authPresentation(base).verified).toBe(false)
    expect(authPresentation(base).status).toBe('stored_unverified')
  })
  it.each(['stored_unverified', 'authenticating', 'expired', 'offline'] as const)('%s never renders live', authStatus => {
    expect(authPresentation({ ...base, authStatus }).verified).toBe(false)
  })
  it('requires explicit verification and rejects expired/offline overrides', () => {
    expect(authPresentation({ ...base, authStatus: 'verified' }).verified).toBe(true)
    expect(authPresentation({ ...base, authStatus: 'verified', isAuthExpired: true }).verified).toBe(false)
    expect(authPresentation({ ...base, authStatus: 'verified', isOfflineSnapshot: true }).verified).toBe(false)
  })
})
