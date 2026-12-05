import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import Decimal from 'decimal.js'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Formats a decimal string as INR with Indian digit grouping (₹1,25,000.00). Never converts to float. */
export function formatINR(value: string | number | null | undefined, { sign = false } = {}): string {
  if (value === null || value === undefined || value === '') return '—'
  const rounded = new Decimal(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  const negative = rounded.isNegative() && !rounded.isZero()
  const [intPart, decPart] = rounded.abs().toFixed(2).split('.')
  const prefix = negative ? '−' : sign && !rounded.isZero() ? '+' : ''
  return `${prefix}₹${indianGroup(intPart)}.${decPart}`
}

function indianGroup(digits: string): string {
  if (digits.length <= 3) return digits
  const last3 = digits.slice(-3)
  let rest = digits.slice(0, -3)
  const parts: string[] = []
  while (rest.length > 2) {
    parts.unshift(rest.slice(-2))
    rest = rest.slice(0, -2)
  }
  if (rest) parts.unshift(rest)
  return `${parts.join(',')},${last3}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Formats DD MMM YYYY. Date-only strings are read as calendar dates, so no timezone shift occurs. */
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '—'
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number)
    return `${String(d).padStart(2, '0')} ${MONTHS[m - 1]} ${y}`
  }
  const d = typeof value === 'string' ? new Date(value) : value
  return `${String(d.getDate()).padStart(2, '0')} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

export function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function formatPercent(value: string | number | null | undefined, { sign = false } = {}): string {
  if (value === null || value === undefined || value === '') return 'N/A'
  const n = new Decimal(value).toDecimalPlaces(1, Decimal.ROUND_HALF_UP)
  return `${sign && n.gt(0) ? '+' : ''}${n.toFixed(1)}%`
}

export function monthRange(): { start: string; end: string } {
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), 1)
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0)
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return { start: iso(start), end: iso(end) }
}
