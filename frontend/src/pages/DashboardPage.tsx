import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CalendarClock, PiggyBank, TrendingDown, TrendingUp, Wallet } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Header } from '@/components/layout/Header'
import { Card, CardHeader, CardTitle } from '@/components/ui/Card'
import { Badge } from '@/components/ui/Badge'
import { Money } from '@/components/ui/Money'
import { EmptyState } from '@/components/ui/EmptyState'
import { KpiSkeleton, ListSkeleton } from '@/components/common/PageSkeleton'
import { ErrorState } from '@/components/common/ErrorState'
import { InsightsCard } from '@/components/finance/InsightsCard'
import { api, ApiError } from '@/lib/api'
import { formatDate, formatINR, formatPercent } from '@/lib/utils'
import type { DashboardData } from '@/types'

const PERIODS = [
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
  { label: '6M', days: 180 },
  { label: '1Y', days: 365 },
]
const CHART_COLORS = ['#42D392', '#8AE6B7', '#F5BC62', '#FF6565', '#6366f1', '#ec4899', '#14b8a6', '#f97316']
const tooltipStyle = { background: '#151A17', border: '1px solid #1E2621', borderRadius: 8, fontSize: 12 }
const ACCOUNT_TYPE_LABEL: Record<string, string> = {
  savings_bank: 'Savings bank', current: 'Current', cash: 'Cash', credit_card: 'Credit card',
  fixed_deposit: 'Fixed deposit', savings: 'Savings', investment: 'Investment', other: 'Other',
}

function Panel({ title, link, linkLabel, children }: { title: string; link?: string; linkLabel?: string; children: React.ReactNode }) {
  return (
    <Card className="transition-colors hover:border-border-hover">
      <CardHeader>
        <CardTitle className="text-base text-text-primary">{title}</CardTitle>
        {link && (
          <Link to={link} className="flex items-center gap-1 text-xs text-text-muted hover:text-accent">
            {linkLabel ?? 'View'} <ArrowRight size={12} />
          </Link>
        )}
      </CardHeader>
      {children}
    </Card>
  )
}

export function DashboardPage() {
  const [days, setDays] = useState(30)
  const navigate = useNavigate()
  const { data: d, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard', days],
    queryFn: () => api.get<DashboardData>(`/dashboard?days=${days}`),
  })

  const savingsRate = d?.savings_rate
  const savingsTone = savingsRate === null || savingsRate === undefined ? 'muted' : Number(savingsRate) >= 0 ? 'positive' : 'negative'

  return (
    <>
      <Header title="Overview" />
      <div className="space-y-5 p-4 md:p-6">
        {error && <ErrorState message={error instanceof ApiError ? error.message : 'Could not load the dashboard.'} onRetry={() => refetch()} />}

        {isLoading || !d ? <KpiSkeleton /> : (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-5 md:gap-4">
            <Card className="cursor-pointer hover:border-border-hover" onClick={() => navigate('/accounts')}>
              <CardHeader><CardTitle>Net worth</CardTitle><Wallet size={16} className="text-accent" /></CardHeader>
              <Money value={d.net_worth} className="text-2xl font-semibold tracking-tight" />
              <p className="mt-1 text-xs text-text-muted">Assets {formatINR(d.total_assets)} · Liabilities {formatINR(d.total_liabilities)}</p>
            </Card>
            <Card className="cursor-pointer hover:border-border-hover" onClick={() => navigate('/accounts')}>
              <CardHeader><CardTitle>Liquid balance</CardTitle><Wallet size={16} className="text-text-muted" /></CardHeader>
              <Money value={d.total_balance} className="text-2xl font-semibold tracking-tight" />
              <p className="mt-1 text-xs text-text-muted">Bank, cash and current accounts</p>
            </Card>
            <Card className="cursor-pointer hover:border-border-hover" onClick={() => navigate('/transactions?type=income')}>
              <CardHeader><CardTitle>Income · {d.month}</CardTitle><TrendingUp size={16} className="text-accent" /></CardHeader>
              <Money value={d.monthly_income} tone="positive" className="text-2xl font-semibold tracking-tight" />
            </Card>
            <Card className="cursor-pointer hover:border-border-hover" onClick={() => navigate('/transactions?type=expense')}>
              <CardHeader><CardTitle>Expenses · {d.month}</CardTitle><TrendingDown size={16} className="text-danger" /></CardHeader>
              <Money value={d.monthly_expenses} tone="negative" className="text-2xl font-semibold tracking-tight" />
              <p className="mt-1 text-xs text-text-muted">Net of refunds, excludes transfers</p>
            </Card>
            <Card className="col-span-2 xl:col-span-1">
              <CardHeader><CardTitle>Savings rate</CardTitle><PiggyBank size={16} className="text-accent" /></CardHeader>
              <p className={`text-2xl font-semibold tracking-tight tabular-nums ${savingsTone === 'negative' ? 'text-danger' : savingsTone === 'positive' ? 'text-accent' : 'text-text-muted'}`}>
                {savingsRate === null || savingsRate === undefined ? 'N/A' : formatPercent(savingsRate)}
              </p>
              <p className="mt-1 text-xs text-text-muted">{savingsRate === null ? 'No income recorded this month' : '(income - expenses) / income'}</p>
            </Card>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-base text-text-primary">Cash flow</CardTitle>
            <div role="group" aria-label="Chart period" className="flex gap-1">
              {PERIODS.map((p) => (
                <button key={p.days} type="button" onClick={() => setDays(p.days)} aria-pressed={days === p.days}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${days === p.days ? 'bg-accent/15 text-accent' : 'text-text-muted hover:text-text-secondary'}`}>
                  {p.label}
                </button>
              ))}
            </div>
          </CardHeader>
          <div className="h-[260px]">
            {d && d.cash_flow.some((p) => Number(p.income) > 0 || Number(p.expenses) > 0) ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={d.cash_flow.map((p) => ({ ...p, incomeN: Number(p.income), expensesN: Number(p.expenses) }))} margin={{ top: 5, right: 8, bottom: 5, left: 0 }}>
                  <defs>
                    <linearGradient id="incomeGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#42D392" stopOpacity={0.3} /><stop offset="100%" stopColor="#42D392" stopOpacity={0} /></linearGradient>
                    <linearGradient id="expenseGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#FF6565" stopOpacity={0.25} /><stop offset="100%" stopColor="#FF6565" stopOpacity={0} /></linearGradient>
                  </defs>
                  <CartesianGrid stroke="#1E2621" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#616B63' }} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis tick={{ fontSize: 11, fill: '#616B63' }} axisLine={false} tickLine={false} width={56} tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`} />
                  <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: '#929B94' }} formatter={(v, name) => [formatINR(String(v)), name === 'incomeN' ? 'Income' : 'Expenses']} />
                  <Area type="monotone" dataKey="incomeN" name="incomeN" stroke="#42D392" fill="url(#incomeGrad)" strokeWidth={2} />
                  <Area type="monotone" dataKey="expensesN" name="expensesN" stroke="#FF6565" fill="url(#expenseGrad)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState icon={TrendingUp} title="No cash flow yet" body="Income and expenses for this period will chart here as you add transactions." action={<Link to="/transactions?new=1" className="text-xs text-accent hover:underline">Add your first transaction</Link>} />
            )}
          </div>
        </Card>

        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Spending by category" link="/analytics" linkLabel="Analytics">
            {!d ? <ListSkeleton rows={4} /> : d.spending_by_category.length === 0 ? (
              <EmptyState icon={TrendingDown} title="No spending this month" body="Categories appear here once you record expenses." />
            ) : (
              <div className="flex flex-col items-center gap-5 sm:flex-row">
                <div className="h-[170px] w-[170px] shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={d.spending_by_category.map((c) => ({ ...c, value: Number(c.amount) }))} dataKey="value" nameKey="category" innerRadius={52} outerRadius={80} strokeWidth={0}
                        onClick={(entry) => { const id = (entry as unknown as { payload?: { category_id?: string | null } }).payload?.category_id; if (id) navigate(`/transactions?category_id=${id}`) }}>
                        {d.spending_by_category.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} className="cursor-pointer" />)}
                      </Pie>
                      <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatINR(String(v))} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="w-full flex-1 space-y-2">
                  {d.spending_by_category.slice(0, 6).map((c, i) => (
                    <li key={c.category}>
                      <button type="button" disabled={!c.category_id} onClick={() => c.category_id && navigate(`/transactions?category_id=${c.category_id}`)}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1 text-sm hover:bg-bg-elevated disabled:hover:bg-transparent">
                        <span className="flex items-center gap-2 text-text-secondary"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />{c.category}</span>
                        <span className="tabular-nums text-text-primary">{formatINR(c.amount)} <span className="text-xs text-text-muted">{c.percentage}%</span></span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>

          <Panel title="Recent transactions" link="/transactions" linkLabel="All transactions">
            {!d ? <ListSkeleton rows={5} /> : d.recent_transactions.length === 0 ? (
              <EmptyState icon={ArrowRight} title="No transactions yet" body="Add an expense, income or transfer to see activity here." />
            ) : (
              <ul className="divide-y divide-border/60">
                {d.recent_transactions.map((tx) => (
                  <li key={tx.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm text-text-primary">{tx.description}</p>
                      <p className="truncate text-xs text-text-muted">{tx.transaction_type === 'transfer' ? `Transfer to ${tx.counterparty_account_name ?? '—'}` : tx.category_name ?? 'Uncategorised'} · {formatDate(tx.date)}</p>
                    </div>
                    <Money value={tx.amount} sign={tx.transaction_type !== 'transfer'} tone={tx.transaction_type === 'income' ? 'positive' : tx.transaction_type === 'expense' ? 'negative' : 'muted'} className="shrink-0 text-sm" />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Budgets" link="/budgets" linkLabel="Manage">
            {!d ? <ListSkeleton rows={3} /> : d.budget_utilization.length === 0 ? (
              <EmptyState icon={ArrowRight} title="No budgets for this month" body="Create a budget to see utilisation and alerts at 70%, 85% and 100%." action={<Link to="/budgets?new=1" className="text-xs text-accent hover:underline">Create a budget</Link>} />
            ) : (
              <div className="space-y-4">
                {d.budget_utilization.map((b) => {
                  const pct = Math.min(Number(b.utilization_pct), 100)
                  const color = b.status === 'exceeded' ? '#FF6565' : b.status === 'approaching' ? '#F5BC62' : '#42D392'
                  return (
                    <div key={b.id}>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="truncate text-sm text-text-secondary">{b.name}</span>
                        <Badge tone={b.status === 'exceeded' ? 'danger' : b.status === 'approaching' ? 'warning' : 'positive'}>{b.utilization_pct}%</Badge>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: color }} />
                      </div>
                      <p className="mt-1 text-xs text-text-muted">{formatINR(b.spent)} of {formatINR(b.amount)}</p>
                    </div>
                  )
                })}
              </div>
            )}
          </Panel>

          <Panel title="Accounts" link="/accounts" linkLabel="Manage">
            {!d ? <ListSkeleton rows={3} /> : d.account_balances.length === 0 ? (
              <EmptyState icon={Wallet} title="No accounts yet" body="Add a bank account, card or wallet to start tracking balances." action={<Link to="/accounts" className="text-xs text-accent hover:underline">Add an account</Link>} />
            ) : (
              <ul className="divide-y divide-border/60">
                {d.account_balances.map((a) => (
                  <li key={a.id}>
                    <Link to={`/accounts?account=${a.id}`} className="flex items-center justify-between gap-3 py-2.5 transition-colors hover:text-accent">
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold" style={{ backgroundColor: `${a.color}22`, color: a.color }}>{a.name.charAt(0)}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-sm text-text-primary">{a.name}</span>
                          <span className="text-xs text-text-muted">{ACCOUNT_TYPE_LABEL[a.account_type] ?? a.account_type}</span>
                        </span>
                      </span>
                      <Money value={a.current_balance} tone={Number(a.current_balance) < 0 ? 'negative' : 'default'} className="text-sm" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Upcoming bills" link="/subscriptions" linkLabel="Subscriptions">
            {!d ? <ListSkeleton rows={3} /> : d.upcoming_bills.length === 0 ? (
              <EmptyState icon={CalendarClock} title="No bills in the next 30 days" body="Recurring payments due within 30 days appear here." />
            ) : (
              <ul className="divide-y divide-border/60">
                {d.upcoming_bills.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div>
                      <p className="text-sm text-text-primary">{b.name}</p>
                      <p className="text-xs text-text-muted">Due {formatDate(b.next_payment_date)}</p>
                    </div>
                    <Money value={b.amount} className="text-sm" />
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Goals" link="/goals" linkLabel="Manage">
            {!d ? <ListSkeleton rows={3} /> : d.goal_progress.length === 0 ? (
              <EmptyState icon={PiggyBank} title="No goals yet" body="Set a target such as an emergency fund and track progress here." action={<Link to="/goals?new=1" className="text-xs text-accent hover:underline">Create a goal</Link>} />
            ) : (
              <div className="space-y-4">
                {d.goal_progress.map((g) => (
                  <div key={g.id}>
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="text-sm text-text-secondary">{g.name}</span>
                      <span className="text-xs tabular-nums text-text-muted">{g.progress_percentage}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated" role="progressbar" aria-valuenow={Number(g.progress_percentage)} aria-valuemin={0} aria-valuemax={100}>
                      <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.min(Number(g.progress_percentage), 100)}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-text-muted">{formatINR(g.current_amount)} of {formatINR(g.target_amount)}</p>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Investment allocation" link="/investments" linkLabel="Portfolio">
            {!d ? <ListSkeleton rows={3} /> : d.investment_allocation.length === 0 ? (
              <EmptyState icon={TrendingUp} title="No holdings yet" body="Add an investment to see allocation by asset class." />
            ) : (
              <div className="space-y-3">
                {d.investment_allocation.map((a, i) => (
                  <div key={a.asset_class}>
                    <div className="mb-1 flex justify-between text-sm"><span className="text-text-secondary">{a.asset_class}</span><span className="tabular-nums text-text-primary">{formatINR(a.value)} <span className="text-xs text-text-muted">{a.percentage}%</span></span></div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-elevated"><div className="h-full rounded-full" style={{ width: `${a.percentage}%`, backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} /></div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Card>
            <CardHeader><CardTitle className="text-base text-text-primary">Financial health</CardTitle></CardHeader>
            {!d ? <ListSkeleton rows={4} /> : (
              <dl className="grid grid-cols-2 gap-4">
                {[
                  { label: 'Savings rate', value: d.health.savings_rate === null ? 'N/A' : formatPercent(d.health.savings_rate), hint: d.health.definitions.savings_rate },
                  { label: 'Emergency fund', value: d.health.emergency_fund_months === null ? 'N/A' : `${d.health.emergency_fund_months} mo`, hint: d.health.definitions.emergency_fund_months },
                  { label: 'Budgets on track', value: d.health.budgets_on_track_pct === null ? 'N/A' : formatPercent(d.health.budgets_on_track_pct), hint: d.health.definitions.budgets_on_track_pct },
                  { label: 'Subscription load', value: d.health.subscription_load_pct === null ? 'N/A' : formatPercent(d.health.subscription_load_pct), hint: d.health.definitions.subscription_load_pct },
                ].map((m) => (
                  <div key={m.label} className="rounded-lg bg-bg-elevated/50 p-3" title={m.hint}>
                    <dt className="text-xs text-text-muted">{m.label}</dt>
                    <dd className="mt-1 text-lg font-semibold tabular-nums text-text-primary">{m.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Card>

          <InsightsCard />
        </div>
      </div>
    </>
  )
}
