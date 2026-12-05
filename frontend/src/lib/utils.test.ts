import { describe, expect, it } from 'vitest'
import { formatDate, formatINR, formatPercent, monthRange } from './utils'

describe('formatINR', () => {
  it('groups digits in the Indian system', () => {
    expect(formatINR('125000')).toBe('₹1,25,000.00')
    expect(formatINR('1234567.5')).toBe('₹12,34,567.50')
    expect(formatINR('100')).toBe('₹100.00')
    expect(formatINR('999999999.99')).toBe('₹99,99,99,999.99')
  })

  it('rounds half up to paise without floating point', () => {
    expect(formatINR('10.005')).toBe('₹10.01')
    expect(formatINR('0.1')).toBe('₹0.10')
  })

  it('shows negatives with a true minus sign and signs positives on request', () => {
    expect(formatINR('-250.4')).toBe('−₹250.40')
    expect(formatINR('100', { sign: true })).toBe('+₹100.00')
    expect(formatINR('0', { sign: true })).toBe('₹0.00')
  })

  it('renders an em dash for missing values', () => {
    expect(formatINR(null)).toBe('—')
    expect(formatINR(undefined)).toBe('—')
    expect(formatINR('')).toBe('—')
  })
})

describe('formatDate', () => {
  it('formats date-only strings without a timezone shift', () => {
    expect(formatDate('2026-03-01')).toBe('01 Mar 2026')
    expect(formatDate('2026-12-31')).toBe('31 Dec 2026')
  })

  it('returns a dash when there is no date', () => {
    expect(formatDate(null)).toBe('—')
    expect(formatDate('')).toBe('—')
  })
})

describe('formatPercent', () => {
  it('rounds to one decimal place', () => {
    expect(formatPercent('12.345')).toBe('12.3%')
    expect(formatPercent('12.35')).toBe('12.4%')
    expect(formatPercent(0)).toBe('0.0%')
  })

  it('signs positive values on request only', () => {
    expect(formatPercent('4.2', { sign: true })).toBe('+4.2%')
    expect(formatPercent('-4.2', { sign: true })).toBe('-4.2%')
    expect(formatPercent('4.2')).toBe('4.2%')
  })

  it('reports N/A when the ratio is undefined, such as savings rate with no income', () => {
    expect(formatPercent(null)).toBe('N/A')
  })
})

describe('monthRange', () => {
  it('returns the first and last calendar day of the current month', () => {
    const { start, end } = monthRange()
    expect(start).toMatch(/^\d{4}-\d{2}-01$/)
    expect(end.slice(0, 7)).toBe(start.slice(0, 7))
    expect(Number(end.slice(8))).toBeGreaterThanOrEqual(28)
  })
})
