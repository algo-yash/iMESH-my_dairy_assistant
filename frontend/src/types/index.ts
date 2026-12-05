/** All money values are decimal strings from the API (for example "1250.50"). Never parse them as floats for totals. */
export type TransactionType = 'income' | 'expense' | 'transfer'
export type AccountType = 'savings_bank' | 'current' | 'cash' | 'credit_card' | 'fixed_deposit' | 'savings' | 'investment' | 'other'
export type BudgetStatus = 'normal' | 'approaching' | 'exceeded'

export interface User {
  id: string
  email: string
  name: string
  currency: string
  date_format: string
  preferences: Record<string, unknown>
  created_at: string
}

export interface TokenPair {
  access_token: string
  refresh_token: string
  token_type: string
}

export interface Account {
  id: string
  name: string
  institution: string
  account_type: AccountType
  opening_balance: string
  current_balance: string
  currency: string
  color: string
  account_alias: string | null
  is_archived: boolean
  created_at: string
}

export interface Adjustment {
  id: string
  delta: string
  previous_balance: string
  new_balance: string
  reason: string
  created_at: string
}

export interface Category {
  id: string
  name: string
  type: 'income' | 'expense'
  color: string | null
  is_custom: boolean
}

export interface Transaction {
  id: string
  amount: string
  transaction_type: TransactionType
  transfer_direction: 'in' | 'out' | null
  transfer_pair_id: string | null
  refund_of_id: string | null
  category_id: string | null
  category_name: string | null
  account_id: string
  account_name: string
  counterparty_account_name: string | null
  date: string
  description: string
  merchant: string | null
  notes: string | null
  tags: string[]
  created_at: string
  updated_at: string
}

export interface TransactionPage {
  items: Transaction[]
  total: number
  page: number
  per_page: number
  pages: number
}

export interface Budget {
  id: string
  name: string
  category_id: string | null
  category_name: string | null
  amount: string
  spent: string
  remaining: string
  utilization_pct: string
  status: BudgetStatus
  period_start: string
  period_end: string
  alert_thresholds: number[]
}

export interface Holding {
  id: string
  asset_name: string
  ticker: string | null
  asset_class: string
  quantity: string
  avg_purchase_price: string
  current_price: string
  price_source: string
  price_updated_at: string | null
  purchase_date: string
  invested_value: string
  current_value: string
  unrealized_pnl: string
  pnl_percentage: string
}

export interface InvestmentSummary {
  holdings: Holding[]
  portfolio_value: string
  total_invested: string
  unrealized_pnl: string
  pnl_percentage: string
}

export interface Goal {
  id: string
  name: string
  target_amount: string
  current_amount: string
  target_date: string
  account_id: string | null
  notes: string | null
  progress_percentage: string
  remaining_amount: string
  monthly_required: string
  estimated_completion_date: string | null
  created_at: string
}

export interface Subscription {
  id: string
  name: string
  amount: string
  frequency: 'weekly' | 'monthly' | 'quarterly' | 'half_yearly' | 'annually'
  next_payment_date: string
  category_id: string | null
  category_name: string | null
  account_id: string
  account_name: string
  status: 'active' | 'paused' | 'cancelled'
  monthly_equivalent: string
  annual_equivalent: string
  created_at: string
}

export interface SubscriptionSummary {
  items: Subscription[]
  active_count: number
  monthly_total: string
  annual_total: string
}

export interface CashFlowPoint {
  date: string
  income: string
  expenses: string
  net: string
}

export interface DashboardData {
  net_worth: string
  total_assets: string
  total_liabilities: string
  total_balance: string
  monthly_income: string
  monthly_expenses: string
  savings_rate: string | null
  month: string
  cash_flow: CashFlowPoint[]
  spending_by_category: { category_id: string | null; category: string; amount: string; percentage: number }[]
  recent_transactions: Transaction[]
  account_balances: { id: string; name: string; account_type: AccountType; current_balance: string; color: string; currency: string }[]
  budget_utilization: Budget[]
  upcoming_bills: { id: string; name: string; amount: string; next_payment_date: string; frequency: string }[]
  goal_progress: Goal[]
  investment_allocation: { asset_class: string; value: string; percentage: number }[]
  investment_value: string
  subscriptions_monthly_total: string
  health: {
    savings_rate: string | null
    emergency_fund_months: string | null
    budgets_on_track_pct: string | null
    subscription_load_pct: string | null
    definitions: Record<string, string>
  }
}

export interface Insight {
  text: string
  method: string
  figures: Record<string, unknown>
}

export interface InsightsResponse {
  provider: string
  observations: Insight[]
  recommendations: string[]
  disclaimer: string
  external_ai: { configured: boolean; consented: boolean; used: boolean }
}

export interface AppNotification {
  id: string
  kind: string
  severity: 'info' | 'warning' | 'danger'
  title: string
  body: string
  read: boolean
  created_at: string
}

export interface AnalyticsResponse {
  monthly: { month: string; income: string; expenses: string; net: string; savings_rate: string | null; savings_rate_change: string | null }[]
  category_spending: { category_id: string | null; category: string; amount: string; percentage: number }[]
  daily_spending: { date: string; amount: string }[]
  month_over_month: { category_id: string | null; category: string; current: string; previous: string; change_pct: string | null }[]
  net_worth_trend: { month: string; value: string }[]
  window: { start: string; end: string; days: number }
  notes: Record<string, string>
}
