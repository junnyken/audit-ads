import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

function stalledFetch(body = false) {
  let signal: AbortSignal | undefined
  vi.stubGlobal('fetch', vi.fn((_url, init: RequestInit) => {
    signal = init.signal as AbortSignal
    return body
      ? Promise.resolve({ ok: true, status: 200, json: () => new Promise(() => {}) })
      : new Promise(() => {})
  }))
  return () => signal
}

it.each([false, true])('bounds stalled GET including body=%s with default deadline', async (body) => {
  const signal = stalledFetch(body)
  // Attach rejection handling before advancing time (no fake unhandled rejection).
  const result = api.get('/stalled').catch((error: Error) => error)
  await vi.advanceTimersByTimeAsync(29_999)
  expect(signal()?.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(1)
  expect(await result).toMatchObject({ name: 'TimeoutError' })
  expect(signal()?.aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('keeps explicit timeout overrides and cleans up signal listener', async () => {
  const signal = stalledFetch()
  const controller = new AbortController()
  const remove = vi.spyOn(controller.signal, 'removeEventListener')
  const result = api.get('/slow', { timeoutMs: 60_000, signal: controller.signal }).catch(error => error)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(signal()?.aborted).toBe(false)
  await vi.advanceTimersByTimeAsync(30_000)
  expect(await result).toMatchObject({ name: 'TimeoutError' })
  expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
  expect(vi.getTimerCount()).toBe(0)
})

it.each([false, true])('honors external cancellation already aborted=%s', async (already) => {
  const signal = stalledFetch(true)
  const controller = new AbortController()
  if (already) controller.abort()
  const result = api.get('/cancel', { signal: controller.signal }).catch(error => error)
  if (!already) { await Promise.resolve(); controller.abort() }
  expect(await result).toMatchObject({ name: 'AbortError' })
  if (already) expect(fetch).not.toHaveBeenCalled()
  else expect(signal()?.aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('cleans successful reads and leaves writes without timeout or retries', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ ok: true }) })
  vi.stubGlobal('fetch', fetcher)
  await expect(api.get('/ok')).resolves.toEqual({ ok: true })
  expect(vi.getTimerCount()).toBe(0)
  await api.post('/write', {})
  expect(fetcher.mock.calls[1][1].signal).toBeUndefined()
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})

it('propagates query cancellation while an independent query succeeds', async () => {
  const signals: AbortSignal[] = []
  vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
    signals.push(init.signal as AbortSignal)
    return url.endsWith('/ok')
      ? Promise.resolve({ ok: true, status: 200, json: async () => ({ ok: true }) })
      : new Promise(() => {})
  }))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  try {
    const cancelled = client.fetchQuery({ queryKey: ['stalled'], queryFn: ({ signal }) => api.get('/stalled', { signal }) }).catch(error => error)
    await expect(client.fetchQuery({ queryKey: ['ok'], queryFn: ({ signal }) => api.get('/ok', { signal }) })).resolves.toEqual({ ok: true })
    await client.cancelQueries({ queryKey: ['stalled'] })
    expect(await cancelled).toBeInstanceOf(Error)
    expect(signals[0].aborted).toBe(true)
    expect(client.getQueryData(['ok'])).toEqual({ ok: true })
    expect(vi.getTimerCount()).toBe(0)
  } finally { client.clear() }
})
