import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installMatchMedia } from '../../test/matchMedia'
import { useCountUp } from './useCountUp'

const FRAME = 16

describe('useCountUp', () => {
  beforeEach(() => {
    installMatchMedia(window, false)
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  })
  afterEach(() => {
    vi.useRealTimers()
    document.documentElement.removeAttribute('data-motion')
  })

  it('shows the first value at once, without counting', () => {
    const { result } = renderHook(() => useCountUp(4))
    expect(result.current).toBe(4)
  })

  it('counts from the old value to the new one over 600 ms, and ends on the new value', () => {
    const { result, rerender } = renderHook(({ value }) => useCountUp(value), { initialProps: { value: 10 as number | null } })
    rerender({ value: 0 })
    // The first frame still draws the old value: the new one never flashes before the count.
    expect(result.current).toBe(10)
    act(() => void vi.advanceTimersByTime(300))
    const middle = result.current as number
    expect(middle).toBeGreaterThan(0)
    expect(middle).toBeLessThan(10)
    act(() => void vi.advanceTimersByTime(400))
    expect(result.current).toBe(0)
  })

  it('never counts from or into a read that is not a complete count', () => {
    const { result, rerender } = renderHook(({ value }) => useCountUp(value), { initialProps: { value: 4 as number | null } })
    rerender({ value: null })
    expect(result.current).toBeNull()
    rerender({ value: 2 })
    expect(result.current).toBe(2)
    act(() => void vi.advanceTimersByTime(FRAME * 3))
    expect(result.current).toBe(2)
  })

  it('does not count when the Display panel reduces motion', () => {
    document.documentElement.setAttribute('data-motion', 'reduced')
    const { result, rerender } = renderHook(({ value }) => useCountUp(value), { initialProps: { value: 4 as number | null } })
    rerender({ value: 1 })
    expect(result.current).toBe(1)
  })

  it('does not count when the operating system asks for reduced motion', () => {
    installMatchMedia(window, true)
    const { result, rerender } = renderHook(({ value }) => useCountUp(value), { initialProps: { value: 4 as number | null } })
    rerender({ value: 1 })
    expect(result.current).toBe(1)
  })
})
