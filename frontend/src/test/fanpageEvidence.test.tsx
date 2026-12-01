import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FanpageEvidence } from '../components/FanpageEvidence'

describe('FanpageEvidence', () => {
  it('keeps unknown values unknown without invented defaults or percentages', () => {
    render(<FanpageEvidence />)
    expect(screen.getByText(/Chỉ số nội bộ:/).textContent).toContain('—')
    expect(screen.getByText(/Chỉ số nội bộ:/).textContent).not.toMatch(/65|100|%/)
  })
  it('preserves returned zero and internal values while disclosing inference', () => {
    render(<FanpageEvidence score={100} posts={0} />)
    const label = screen.getByText(/Chỉ số nội bộ:/)
    expect(label.textContent).toContain('100')
    expect(label.textContent).toContain('0')
    expect(label.textContent).toContain('có thể suy ra')
    expect(label.textContent).not.toContain('%')
    expect(label.title).toContain('không phải độ tin cậy Meta')
  })
  it('does not render nonfinite values as evidence', () => {
    render(<FanpageEvidence score={NaN} posts={Infinity} />)
    expect(screen.getByText(/Chỉ số nội bộ:/).textContent).not.toMatch(/NaN|Infinity/)
  })
})
