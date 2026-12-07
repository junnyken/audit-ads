import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { HealthTokensTab } from '../views/HealthTokensTab'
import { PREVIEW_FALLBACK_STATE } from '../lib/bridge'
import type { AppShellWebStateDto } from '../types'

// Use the real target, children and bridge, with the existing desktop fixture.
// Rendering observations must not request fresh provider/bridge data.
const postMessage = vi.fn()
const fetchSpy = vi.fn()
const keys = ['healthSummary', 'healthRows', 'readinessSummary', 'readinessBoard', 'alertsSummary', 'alertsList'] as const
const lastSuccessAt = '2026-11-28T10:00:00+00:00'
const attemptedAt = '2026-11-28T11:00:00+00:00'
type Source = NonNullable<AppShellWebStateDto['optionalSources']>[string]
function source(overrides: Partial<Source> = {}): Source {
  return { outcome: 'success', hasData: true, error: '', lastSuccessAt, attemptedAt, ...overrides }
}
function fixture(optionalSources: AppShellWebStateDto['optionalSources'] = {}): AppShellWebStateDto {
  return {
    ...PREVIEW_FALLBACK_STATE,
    authStatus: 'verified', isOfflineSnapshot: false, isAuthExpired: false,
    optionalSources,
    accountHealthRows: [], readinessRows: [],
    healthKpi: { ...PREVIEW_FALLBACK_STATE.healthKpi, critical: 0, warning: 0, attentionNeeded: 0, clearSignals: 0, totalActive: 0 },
  }
}
function allAvailable(): NonNullable<AppShellWebStateDto['optionalSources']> {
  return Object.fromEntries(keys.map(key => [key, source()]))
}
function banner() {
  return within(screen.getByRole('region', { name: 'Trạng thái nguồn Health Readiness Alerts' }))
}
function metric(label: string) {
  return within(screen.getByText(label).parentElement!.parentElement!)
}

beforeEach(() => {
  window.chrome = { webview: { postMessage, addEventListener: vi.fn(), removeEventListener: vi.fn() } }
  vi.stubGlobal('fetch', fetchSpy)
})
afterEach(() => {
  cleanup()
  try {
    expect(postMessage).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  } finally {
    delete window.chrome
    vi.unstubAllGlobals()
    postMessage.mockClear()
    fetchSpy.mockClear()
  }
})

it.each(['missing', 'unknown', 'error'] as const)('%s health summary keeps zero-valued DTO defaults unknown', outcome => {
  const optionalSources: NonNullable<AppShellWebStateDto['optionalSources']> = outcome === 'missing' ? {} : {
    healthSummary: source({ outcome, hasData: false, lastSuccessAt: '', error: outcome === 'error' ? 'Không tải được nguồn' : '' }),
  }
  render(<HealthTokensTab state={fixture(optionalSources)} />)
  expect(metric('Nguy kịch (Critical)').queryByText('0', { exact: true })).toBeNull()
  expect(metric('Nguy kịch (Critical)').getAllByText(/Chưa có dữ liệu/).length).toBeGreaterThan(0)
  expect(metric('TKQC Sạch Tín hiệu').queryByText('0', { exact: true })).toBeNull()
  expect(metric('TKQC Sạch Tín hiệu').getByText('Tổng Chưa có dữ liệu TKQC đang theo dõi')).toBeTruthy()
  expect(banner().getAllByRole('alert')).toHaveLength(6)
  expect(banner().getByText(/^Health — tổng hợp:/).textContent).toContain('Lần tải thành công: Chưa có')
})

it('successful zero is numeric and each of the six sources reports availability independently', () => {
  render(<HealthTokensTab state={fixture(allAvailable())} />)
  expect(metric('Nguy kịch (Critical)').getByText('0', { exact: true })).toBeTruthy()
  expect(metric('TKQC Sạch Tín hiệu').getByText('0', { exact: true })).toBeTruthy()
  expect(metric('TKQC Sạch Tín hiệu').getByText('Tổng 0 TKQC đang theo dõi')).toBeTruthy()
  expect(banner().queryByText(/Chưa có dữ liệu/)).toBeNull()
  expect(banner().getAllByRole('status')).toHaveLength(6)
  expect(banner().queryAllByRole('alert')).toHaveLength(0)
  for (const line of banner().getAllByRole('status')) {
    expect(line.textContent).toContain('Đã tải')
    expect(line.textContent).toContain(`Lần tải thành công: ${lastSuccessAt}`)
    expect(line.textContent).toContain(`Lần thử: ${attemptedAt}`)
  }
  expect(banner().getByText(/^Health — tối đa 100 dòng:/)).toBeTruthy()
  expect(banner().getByText(/^Readiness — tối đa 200 dòng:/)).toBeTruthy()
  expect(banner().getByText(/^Alerts — tối đa 25 cảnh báo:/)).toBeTruthy()
})

it('partial failure distinguishes forbidden, expired and unavailable sources from successful summaries', () => {
  const sources = allAvailable()
  sources.healthRows = source({ outcome: 'forbidden', hasData: false, lastSuccessAt: '', error: 'Không có quyền truy cập' })
  sources.readinessSummary = source({ outcome: 'expired', hasData: false, lastSuccessAt: '', error: 'Phiên đăng nhập hết hạn' })
  sources.alertsList = source({ outcome: 'error', hasData: false, lastSuccessAt: '', error: 'Không tải được nguồn' })
  render(<HealthTokensTab state={fixture(sources)} />)
  expect(banner().getAllByRole('status')).toHaveLength(3)
  expect(banner().getAllByRole('alert')).toHaveLength(3)
  expect(banner().getByText(/^Health — tổng hợp:/).getAttribute('role')).toBe('status')
  expect(banner().getByText(/^Health — tối đa 100 dòng:/).textContent).toContain('Không có quyền truy cập')
  expect(banner().getByText(/^Readiness — tổng hợp:/).textContent).toContain('Phiên đăng nhập hết hạn')
  expect(banner().getByText(/^Alerts — tối đa 25 cảnh báo:/).textContent).toContain('Không tải được nguồn')
  expect(banner().queryByText(/Đang giữ dữ liệu cũ/)).toBeNull()
  expect(metric('TKQC Sạch Tín hiệu').getByText('Tổng 0 TKQC đang theo dõi')).toBeTruthy()
})

it('retains known summary metrics and the last-good timestamp across failed observation renders', () => {
  const good = fixture(allAvailable())
  good.healthKpi = { ...good.healthKpi, critical: 3, clearSignals: 12, totalActive: 42 }
  const view = render(<HealthTokensTab state={good} />)
  const sources = allAvailable()
  sources.healthSummary = source({ outcome: 'error', error: 'Không tải được nguồn' })
  view.rerender(<HealthTokensTab state={{ ...good, optionalSources: sources }} />)
  const line = banner().getByText(/^Health — tổng hợp:/)
  expect(line.getAttribute('role')).toBe('alert')
  expect(line.textContent).toContain('Đang giữ dữ liệu cũ')
  expect(line.textContent).toContain(`Lần tải thành công: ${lastSuccessAt}`)
  expect(line.textContent).toContain(`Lần thử: ${attemptedAt}`)
  expect(metric('Nguy kịch (Critical)').getByText('3', { exact: true })).toBeTruthy()
  expect(metric('TKQC Sạch Tín hiệu').getByText('12', { exact: true })).toBeTruthy()
  expect(metric('TKQC Sạch Tín hiệu').getByText('Tổng 42 TKQC đang theo dõi')).toBeTruthy()
  // Local tab navigation must not fetch or recalculate the observations either.
  fireEvent.click(screen.getByText('Sức khỏe TKQC'))
  expect(banner().getByText(/^Health — tổng hợp:/).textContent).toContain(lastSuccessAt)
  sources.healthSummary = source({ outcome: 'error', error: 'Không tải được nguồn', attemptedAt: '2026-11-28T12:00:00+00:00' })
  view.rerender(<HealthTokensTab state={{ ...good, optionalSources: { ...sources } }} />)
  expect(banner().getByText(/^Health — tổng hợp:/).textContent).toContain(`Lần tải thành công: ${lastSuccessAt}`)
  expect(banner().getByText(/^Health — tổng hợp:/).textContent).toContain('2026-11-28T12:00:00+00:00')
})
