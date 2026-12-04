import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { BackupSettings } from '../views/BackupSettings'
import { sendDesktopCommand } from '../lib/bridge'

afterEach(() => { cleanup(); delete window.chrome })
it.each([true, false])('saves exact local backup payload with enabled=%s', (enabled) => {
  const save = vi.fn()
  render(<BackupSettings enabled={!enabled} configRev={1} busy={false} onSave={save} />)
  fireEvent.click(screen.getByRole('switch'))
  fireEvent.click(screen.getByRole('button'))
  expect(save.mock.calls).toEqual([[{ enabled, scope: 'local' }]])
  expect(Object.keys(save.mock.calls[0][0])).toEqual(['enabled', 'scope'])
})
it('prevents duplicate saves while awaiting config revision and accepts false readback', () => {
  const save = vi.fn()
  const view = render(<BackupSettings enabled configRev={1} busy={false} onSave={save} />)
  fireEvent.click(screen.getByRole('switch'))
  fireEvent.click(screen.getByRole('button'))
  fireEvent.click(screen.getByRole('button'))
  expect(save).toHaveBeenCalledTimes(1)
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true)
  view.rerender(<BackupSettings enabled={false} configRev={2} busy={false} onSave={save} />)
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false')
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(screen.getByRole('button'))
  expect(save.mock.calls).toEqual([[{ enabled: false, scope: 'local' }], [{ enabled: false, scope: 'local' }]])
})
it('does not emit commands while host is busy', () => {
  const save = vi.fn()
  render(<BackupSettings enabled configRev={1} busy onSave={save} />)
  fireEvent.click(screen.getByRole('button'))
  expect(save).not.toHaveBeenCalled()
})
it('allows retry after synchronous bridge failure', () => {
  const save = vi.fn().mockImplementationOnce(() => { throw new Error('unavailable') })
  render(<BackupSettings enabled configRev={1} busy={false} onSave={save} />)
  fireEvent.click(screen.getByRole('button'))
  expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(screen.getByRole('button'))
  expect(save).toHaveBeenCalledTimes(2)
})

it('emits only the dedicated backup action through the real bridge', () => {
  const postMessage = vi.fn()
  window.chrome = { webview: { postMessage, addEventListener: vi.fn(), removeEventListener: vi.fn() } }
  render(<BackupSettings enabled={false} configRev={1} busy={false}
    onSave={(payload) => sendDesktopCommand('save_backup_config', payload)} />)
  fireEvent.click(screen.getByRole('button'))
  expect(postMessage.mock.calls).toEqual([[{ action: 'save_backup_config', enabled: false, scope: 'local' }]])
})

it('announces async send failure and retains the switch choice for retry', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('private host detail')).mockResolvedValue(undefined)
  render(<BackupSettings enabled={false} configRev={1} busy={false} onSave={save} />)
  fireEvent.click(screen.getByRole('switch', { name: 'Sao lưu Két tự động mỗi ngày trên máy này' }))
  fireEvent.click(screen.getByRole('button'))
  expect((await screen.findByRole('alert')).textContent).toContain('thử lưu lại')
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
  expect(screen.queryByText('private host detail')).toBeNull()
  fireEvent.click(screen.getByRole('button')); expect(save).toHaveBeenCalledTimes(2)
})

it('announces success only after matching host readback and warns on mismatched revision', () => {
  const save = vi.fn()
  const view = render(<BackupSettings enabled={false} configRev={1} busy={false} onSave={save} />)
  fireEvent.click(screen.getByRole('switch')); fireEvent.click(screen.getByRole('button'))
  expect(screen.getByRole('status').textContent).toContain('Đang chờ')
  view.rerender(<BackupSettings enabled={false} configRev={2} busy={false} onSave={save} />)
  expect(screen.getByRole('alert').textContent).toContain('chưa khớp')
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
  fireEvent.click(screen.getByRole('button'))
  view.rerender(<BackupSettings enabled configRev={3} busy={false} onSave={save} />)
  expect(screen.getByRole('status').textContent).toBe('Đã lưu cấu hình sao lưu.')
})


it('warns when readback is missing without resending or claiming success', () => {
  vi.useFakeTimers()
  try {
    const save = vi.fn()
    render(<BackupSettings enabled configRev={1} busy={false} onSave={save} />)
    fireEvent.click(screen.getByRole('button'))
    act(() => vi.advanceTimersByTime(15000))
    expect(screen.getByRole('alert').textContent).toContain('Chưa nhận được xác nhận')
    expect((screen.getByRole('button') as HTMLButtonElement).disabled).toBe(true)
    expect(save).toHaveBeenCalledTimes(1)
  } finally { vi.useRealTimers() }
})
