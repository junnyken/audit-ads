import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { PendingInviteObservation } from '../views/PendingInviteObservation'
import type { WebFanpageDto } from '../types'

afterEach(cleanup)
it.each([null, 0, 12] satisfies WebFanpageDto['pendingInviteCount'][])('presents saved observation %s without commands', count => {
  render(<PendingInviteObservation count={count} />)
  expect(screen.getByText(`Lời mời chờ (quan sát đã lưu): ${count == null ? 'Chưa rõ' : count}`)).toBeTruthy()
  expect(screen.getByText('Thời điểm quan sát: chưa rõ. Dữ liệu có thể cũ; chưa xác nhận số hiện tại.')).toBeTruthy()
  expect(screen.queryByRole('button')).toBeNull()
})
