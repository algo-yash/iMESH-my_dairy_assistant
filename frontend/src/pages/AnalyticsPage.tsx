import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Decimal from 'decimal.js'
import { Download, TrendingUp } from 'lucide-react'
import { Header } from '@/components/layout/Header'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Button } from '@/components/ui/Button'
import { Segmented } from '@/components/ui/Segmented'
import { Money } from '@/components/ui/Money'
import { EmptyState } from '@/components/ui/EmptyState'
import { useToast } from '@/components/ui/Toast'
import { KpiSkeleton, ListSkeleton } from '@/components/common/PageSkeleton'
import { ErrorState } from '@/components/common/ErrorState'
import { ApiError, api, download } from '@/lib/api'
import { formatINR, formatPercent, todayIso } from '@/lib/utils'
import type { AnalyticsResponse } from '@/types'

type Window = '30' | '90' | '180' | '365'

const WINDOWS = [
  { value: '30' as const, label: '30 days' },
  { value: '90' as const, label: '90 days' },
  { value: '180' as const, label: '6 months' },
  { value: '365' as const, label: '1 year' },
]

const GRID = { stroke: '#1E2621', strokeDasharray: '3 3' }
const AXIS = { stroke: '#616B63', fontSize: 11, tickLine: false, axisLine: false }
const TOOLTIP = { contentStyle: { background: '#151A17', border: '1px solid #1E2621', borderRadius: 8, fontSize: 12 } }

function monthLabel(key: string): string {
  const d = new Date(key.length === 7 ? `${key}-01T00:00:00` : key)
  return Number.isNaN(d.getTime()) ? key : d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
}

export function AnalyticsPage() {
  const [days, setDays] = useState<Window>('30')
  const months = Number(days) >= 365 ? 12 : 6
  const { toast } = useToast()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['analytics', days, months],
    queryFn: () => api.get<AnalyticsResponse>(`/analytics?days=${days}&months=${months}`),
  })

  const exportCsv = async () => {
    try {
      await download(`/analytics/export.csv?days=${days}`, `monarch-analytics-${todayIso()}.csv`)
    } catch (e: unknown) {
      toast('error', e instanceof ApiError ? e.message : 'Could not export the report')
    }
  }

  const monthly = data?.monthly.map((m) => ({ label: monthLabel(m.month), income: Number(m.income), expenses: Number(m.expenses) })) ?? []
  const daily = data?.daily_spending.map((d) => ({ date: d.date, amount: Number(d.amount) })) ?? []
  const trend = data?.net_worth_trend.map((p) => ({ label: monthLabel(p.month), value: Number(p.value) })) ?? []
  const hasData = !!data && data.monthly.some((m) => Number(m.income) > 0 || Number(m.expenses) > 0)

  return (
    <>
      <Header title="Analytics" />
      <div className="space-y-5 p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Segmented label="Reporting window" value={days} onChange={setDays} options={WINDOWS} />
          <Button variant="secondary" size="sm" onClick={exportCsv}><Download size={14} /> Export CSV</Button>
        </div>

        {error ? <ErrorState message="Could not load analytics." onRetry={() => refetch()} /> : isLoading || !data ? (
          <div className="space-y-4"><KpiSkeleton count={3} /><Card><ListSkeleton rows={4} /></Card></div>
        ) : !hasData ? (
          <Card>
            <EmptyState icon={TrendingUp} title="Not enough activity yet" body="Analytics appear once you have income or expenses in this period." />
          </Card>
        ) : (
          <>
            <Card>
              <CardHeader><CardTitle className="text-text-primary">Income vs spending · {months} months</CardTitle></CardHeader>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthly} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                    <CartesianGrid {...GRID} vertical={false} />
                    <XAxis dataKey="label" {...AXIS} />
                    <YAxis {...AXIS} width={64} tickFormatter={(v) => formatINR(v).replace(/\.00$/, '')} />
                    <Tooltip {...TOOLTIP} formatter={(v) => formatINR(String(v))} cursor={{ fill: '#1B221D' }} />
                    <Bar dataKey="income" name="Income" fill="#42D392" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expenses" name="Expenses" fill="#FF6565" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 md:grid-cols-6">
                {data.monthly.map((m) => (
                  <li key={m.month} className="rounded-lg bg-bg-elevated px-3 py-2">
                    <p className="text-text-muted">{monthLabel(m.month)}</p>
                    <p className="tabular-nums text-text-secondary">Savings {formatPercent(m.savings_rate)}</p>
                  </li>
                ))}
              </ul>
            </Card>

            <div className="grid gap-5 xl:grid-cols-2">
              <Card>
                <CardHeader><CardTitle className="text-text-primary">Spending by category</CardTitle></CardHeader>
                {data.category_spending.length === 0 ? <p className="py-6 text-center text-xs text-text-muted">No expenses in this window.</p> : (
                  <ul className="space-y-3">
                    {data.category_spending.map((c) => (
                      <li key={c.category_id ?? c.category}>
                        <div className="mb-1 flex items-center justify-between text-sm">
                          <span className="text-text-secondary">{c.category}</span>
                          <span className="flex items-center gap-3"><Money value={c.amount} className="text-sm" /><span className="w-12 text-right text-xs tabular-nums text-text-muted">{c.percentage}%</span></span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-bg-elevated"><div className="h-full rounded-full bg-accent/80" style={{ width: `${Math.min(c.percentage, 100)}%` }} /></div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              <Card>
                <CardHeader><CardTitle className="text-text-primary">Daily spending</CardTitle></CardHeader>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={daily} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                      <defs><linearGradient id="spendGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#FF6565" stopOpacity={0.25} /><stop offset="100%" stopColor="#FF6565" stopOpacity={0} /></linearGradient></defs>
                      <CartesianGrid {...GRID} vertical={false} />
                      <XAxis dataKey="date" {...AXIS} hide />
                      <YAxis {...AXIS} width={64} tickFormatter={(v) => formatINR(v).replace(/\.00$/, '')} />
                      <Tooltip {...TOOLTIP} formatter={(v) => formatINR(String(v))} />
                      <Area type="monotone" dataKey="amount" name="Spent" stroke="#FF6565" fill="url(#spendGrad)" strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>

            <Card>
              <CardHeader><CardTitle className="text-text-primary">Month over month, by category</CardTitle></CardHeader>
              {data.month_over_month.length === 0 ? <p className="py-6 text-center text-xs text-text-muted">Nothing to compare yet.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] text-sm">
                    <thead className="text-left text-xs text-text-muted">
                      <tr><th className="py-2 font-medium">Category</th><th className="py-2 text-right font-medium">This month</th><th className="py-2 text-right font-medium">Last month</th><th className="py-2 text-right font-medium">Change</th></tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {data.month_over_month.map((r) => {
                        const up = r.change_pct !== null && new Decimal(r.change_pct).isPositive()
                        return (
                          <tr key={r.category_id ?? r.category}>
                            <td className="py-2.5 text-text-secondary">{r.category}</td>
                            <td className="py-2.5 text-right"><Money value={r.current} /></td>
                            <td className="py-2.5 text-right"><Money value={r.previous} tone="muted" /></td>
                            <td className={`py-2.5 text-right tabular-nums ${r.change_pct === null ? 'text-text-muted' : up ? 'text-danger' : 'text-accent'}`}>
                              {r.change_pct === null ? 'New' : formatPercent(r.change_pct, { sign: true })}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-text-primary">Net worth from account balances</CardTitle></CardHeader>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                    <CartesianGrid {...GRID} vertical={false} />
                    <XAxis dataKey="label" {...AXIS} />
                    <YAxis {...AXIS} width={64} tickFormatter={(v) => formatINR(v).replace(/\.00$/, '')} />
                    <Tooltip {...TOOLTIP} formatter={(v) => formatINR(String(v))} />
                    <Line type="monotone" dataKey="value" name="Net worth" stroke="#8AE6B7" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              {Object.values(data.notes).length > 0 && (
                <ul className="mt-4 space-y-1 text-xs text-text-muted">
                  {Object.values(data.notes).map((n) => <li key={n}>{n}</li>)}
                </ul>
              )}
            </Card>
          </>
        )}
      </div>
    </>
  )
}
