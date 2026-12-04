import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
