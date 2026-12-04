import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import * as bridge from '../lib/bridge'
import { WorkInbox } from '../views/WorkInbox'
import { HealthTokensTab } from '../views/HealthTokensTab'
import type { AppShellWebStateDto } from '../types'

const state: AppShellWebStateDto = {
  ...bridge.PREVIEW_FALLBACK_STATE, isOfflineSnapshot: false, lastSyncedAt: 'sync-time', offlineSnapshotAt: 'snapshot-time',
  accountHealthRows: [
    { adAccountId: 'same', displayName: 'Shared', externalAccountId: '123', businessManagerName: 'BM', viaLabel: 'Via', healthStatus: 'Unknown', readinessStatus: 'NotReady', topReasonText: 'health reason', openCriticalCount: 9, openWarningCount: 0, openAttentionCount: 0 },
    { adAccountId: 'other', displayName: 'Other', externalAccountId: '456', businessManagerName: '', viaLabel: '', healthStatus: 'FutureStatus', readinessStatus: '', topReasonText: '', openCriticalCount: 0, openWarningCount: 0, openAttentionCount: 0 },
  ],
  readinessRows: [{ adAccountId: 'same', displayName: 'Shared', externalAccountId: '123', status: 'Active', readinessStatus: 'NotReady', completedItemCount: 1, requiredItemCount: 3, reasonText: 'readiness reason' }],
  groupedAlerts: [{ key: 'group-real', severity: 'warning', title: 'Grouped signal', summary: 'group reason', accountNames: ['Shared', 'Other'], bmNames: ['BM'], count: 7, alertIds: ['alert-a'], firstAccountSearch: 'Shared' }],
}
const command = vi.spyOn(bridge, 'sendDesktopCommand')
const postMessage = vi.fn()
function setup(integrated = false) {
  Object.defineProperty(window, 'chrome', { configurable: true, value: { webview: { postMessage } } })
  return render(integrated ? <HealthTokensTab state={state} /> : <WorkInbox state={state} />)
}
function click(name: string) { fireEvent.click(screen.getByRole('button', { name })) }
afterEach(() => {
  cleanup(); expect(command).not.toHaveBeenCalled(); expect(postMessage).not.toHaveBeenCalled()
  command.mockClear(); postMessage.mockClear(); Reflect.deleteProperty(window, 'chrome')
})
it('defaults to first WorkInbox tab and preserves existing tabs', () => {
  setup(true)
  expect(screen.getByRole('heading', { name: /WorkInbox/ })).toBeTruthy()
  for (const label of ['Sức khỏe TKQC', 'Meta Token', 'Readiness', 'Pre-flight Drafts', 'Nhật ký Audit'])
    expect(screen.getAllByRole('button').some(b => b.textContent?.includes(label))).toBe(true)
  expect(screen.getAllByRole('button')[0].textContent).toBe('WorkInbox')
})
it('keeps overlapping sources separate, raw unknowns and actual group counts', () => {
  setup()
  expect(screen.getByText('Hiển thị 2/2 dòng · Health')).toBeTruthy()
  expect(within(screen.getByRole('table')).getByText('Unknown')).toBeTruthy()
  expect(within(screen.getByRole('table')).getByText('FutureStatus')).toBeTruthy()
  expect(within(screen.getByRole('table')).queryByText('critical')).toBeNull()
  click('Readiness · 1 dòng')
  expect(screen.getByText('Hiển thị 1/1 dòng · Readiness')).toBeTruthy()
  expect(within(screen.getByRole('table')).getByText('NotReady')).toBeTruthy()
  click('Alerts (nhóm) · 1 nhóm')
  expect(screen.getByText('Hiển thị 1/1 nhóm · Alerts (nhóm)')).toBeTruthy()
  click('Xem Alerts (nhóm) group-real')
  const dialog = screen.getByRole('dialog')
  for (const text of ['count', '7', '["alert-a"]']) expect(within(dialog).getByText(text)).toBeTruthy()
  expect(within(dialog).queryByText('adAccountId')).toBeNull()
  click('Đóng chi tiết')
})
it('filters raw statuses, searches, resets and describes empty results honestly', () => {
  setup()
  fireEvent.change(screen.getByLabelText('Trạng thái gốc'), { target: { value: 'raw:FutureStatus' } })
  expect(screen.getByText('Hiển thị 1/2 dòng · Health')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Tìm trong nguồn'), { target: { value: 'absent' } })
  expect(screen.getByText(/Không tìm thấy dòng dữ liệu/)).toBeTruthy()
  click('Xóa bộ lọc'); expect(screen.getByText('Hiển thị 2/2 dòng · Health')).toBeTruthy()
  click('Alerts (nhóm) · 1 nhóm')
  fireEvent.change(screen.getByLabelText('Severity gốc'), { target: { value: 'raw:warning' } })
  fireEvent.change(screen.getByLabelText('Tìm trong nguồn'), { target: { value: 'BM' } })
  expect(screen.getByText('Hiển thị 1/1 nhóm · Alerts (nhóm)')).toBeTruthy()
})
it('distinguishes snapshot/sync/per-row timestamps and empty sources', () => {
  const view = setup()
  expect(screen.getByRole('status').textContent).toContain('Lần đồng bộ gần nhất: sync-time')
  expect(screen.getByRole('status').textContent).not.toContain('snapshot-time')
  view.rerender(<WorkInbox state={{ ...state, isOfflineSnapshot: true }} />)
  expect(screen.getByRole('status').textContent).toContain('Thời điểm snapshot: snapshot-time')
  expect(screen.getByRole('status').textContent).not.toContain('sync-time')
  view.rerender(<WorkInbox state={{ ...state, isOfflineSnapshot: true, offlineSnapshotAt: '', accountHealthRows: [] }} />)
  expect(screen.getByRole('status').textContent).toContain('Thời điểm snapshot: Chưa rõ')
  expect(screen.getByRole('status').textContent).toContain('từng dòng: chưa được cung cấp')
  expect(screen.getByText('Hiển thị 0/0 dòng · Health')).toBeTruthy()
  view.rerender(<WorkInbox state={{ ...state, lastSyncedAt: '' }} />)
  expect(screen.getByRole('status').textContent).toContain('Lần đồng bộ gần nhất: Chưa rõ')
})
it('inspects correct overlapping entity and returns focus after Escape and close', async () => {
  setup()
  const trigger = screen.getByRole('button', { name: 'Xem Health same' })
  trigger.focus(); fireEvent.click(trigger)
  expect(within(screen.getByRole('dialog')).getByText('health reason')).toBeTruthy()
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await vi.waitFor(() => expect(document.activeElement).toBe(trigger))
  click('Readiness · 1 dòng')
  const next = screen.getByRole('button', { name: 'Xem Readiness same' })
  next.focus(); fireEvent.click(next)
  expect(within(screen.getByRole('dialog')).getByText('readiness reason')).toBeTruthy()
  expect(within(screen.getByRole('dialog')).queryByText('health reason')).toBeNull()
  click('Đóng chi tiết'); await vi.waitFor(() => expect(document.activeElement).toBe(next))
})
