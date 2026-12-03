import type { AppShellWebStateDto } from '../types'

type AuthEvidence = Pick<AppShellWebStateDto, 'authStatus' | 'isLoggedIn' | 'isAuthExpired' | 'isOfflineSnapshot'>
export function authPresentation(state: AuthEvidence) {
  const status = state.authStatus === 'authenticating' ? 'authenticating'
    : state.isAuthExpired ? 'expired' : state.isOfflineSnapshot ? 'offline' : state.authStatus ?? 'stored_unverified'
  const verified = status === 'verified'
  const label = {
    stored_unverified: 'Chưa xác minh phiên',
    authenticating: 'Đang xác minh đăng nhập',
    verified: 'Phiên đã xác minh',
    expired: 'Phiên đã hết hạn',
    offline: 'Ngoại tuyến — chưa xác minh lại',
  }[status] ?? 'Chưa xác minh phiên'
  return { status, verified, label }
}
