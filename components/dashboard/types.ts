export interface BestPeriod {
  amount: number;
  date: string;
}

export interface DashboardMainStat {
  sumCurrentMonth: number;
  sumCurrentWeek: number;
  sumCurrentDay: number;
  sumPrevDay?: number;
  sumPrevWeekToDate?: number;
  sumPrevMonthToDate?: number;
  prevAverageMonth?: number;
  averageMonth: number;
  bestDay: BestPeriod | null;
  bestWeek: BestPeriod | null;
  bestMonth: BestPeriod | null;
}

export interface PeriodDelta {
  label: string;
  direction: 'up' | 'down' | 'flat';
}

export function computePeriodDelta(current: number, previous?: number): PeriodDelta | null {
  if (typeof previous !== 'number' || !Number.isFinite(previous)) return null;
  const curr = Number.isFinite(current) ? current : 0;
  if (previous <= 0) {
    if (curr > 0) return { label: '▲ New', direction: 'up' };
    return null;
  }
  const pct = Math.round(((curr - previous) / previous) * 100);
  if (pct > 0) return { label: `▲ ${pct}%`, direction: 'up' };
  if (pct < 0) return { label: `▼ ${Math.abs(pct)}%`, direction: 'down' };
  return { label: '0%', direction: 'flat' };
}

export interface LastTwelveMonthsData {
  series: number[];
  labels: string[];
}

export interface TechPerformanceItem {
  techId: number;
  techName: string;
  totalCollected: number;
  jobsCount: number;
  avgTicket: number;
}

export interface PaymentMethodItem {
  type: string;
  amount: number;
}

export type DashboardPeriod = '7d' | '30d' | '90d' | 'ytd';

export const DASHBOARD_PERIODS: { key: DashboardPeriod; short: string; label: string }[] = [
  { key: '7d', short: '7D', label: 'Last 7 Days' },
  { key: '30d', short: '30D', label: 'Last 30 Days' },
  { key: '90d', short: '90D', label: 'Last 90 Days' },
  { key: 'ytd', short: 'YTD', label: 'Year to Date' },
];

export interface RevenueGoal {
  current: number;
  target: number;
  percent: number;
  projectedMonthEnd: number;
  elapsedDays: number;
  daysInMonth: number;
}

export interface UtilizationStats {
  todayHours: number;
  todayCapacityHours: number;
  todayPercent: number;
  todayAppointments: number;
  todayDone: number;
  weekHours: number;
  weekCapacityHours: number;
  weekPercent: number;
  weekAppointments: number;
  activeTechs: number;
}

export interface DoneWithoutInvoiceItem {
  jobId: number;
  appointmentId: number;
  customerName: string;
  completedAt: string;
}

export interface UnpaidInvoiceItem {
  invoiceId: number;
  jobId: number;
  appointmentId: number | null;
  customerName: string;
  sentAt: string;
  balanceStatus: number;
}

export interface DashboardAlerts {
  doneWithoutInvoice: {
    count: number;
    items: DoneWithoutInvoiceItem[];
  };
  unpaidInvoices: {
    count: number;
    items: UnpaidInvoiceItem[];
  };
}

export interface DashboardResponse {
  period?: DashboardPeriod;
  periodLabel?: string;
  mainStat: DashboardMainStat;
  revenueGoal?: RevenueGoal;
  utilization?: UtilizationStats;
  alerts?: DashboardAlerts;
  daylyForCurrentWeek: number[];
  lastSevenWeeks: number[];
  lastTwelveMonths?: LastTwelveMonthsData;
  techPerformance?: TechPerformanceItem[];
  paymentMethodsSplit?: PaymentMethodItem[];
  jobsForLast30Days?: number;
  jobsForLastWeek?: number;
  jobsForPeriod?: number;
  jobsAverageForDay?: number;
  repeatCustomerRate?: number;
  totalCustomers?: number;
  newCustomersLast30Days?: number;
  newCustomersInPeriod?: number;
}

// Same categorical palette as frontend/src/helpers/chartTheme.ts
export const CHART_COLORS = ['#3B6FD1', '#D99A1E', '#1F9D6B', '#D8506A', '#7B6AD6', '#2C9BC7', '#8A9A2B', '#C46A2E'];
export const CHART_PRIMARY = CHART_COLORS[0];

export function formatCurrency(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return '$' + num.toLocaleString('en-US', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

export function formatCompactCurrency(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  if (Math.abs(num) >= 1_000_000) return `$${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (Math.abs(num) >= 1_000) return `$${(num / 1_000).toFixed(num >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return `$${Math.round(num)}`;
}

export function formatBestDate(dateStr: string, monthOnly = false): string {
  // Dates arrive as YYYY-MM-DD — parse locally so timezone shift doesn't show previous day
  const parts = String(dateStr).slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateStr;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  if (isNaN(d.getTime())) return dateStr;
  return monthOnly
    ? d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
    : d.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
}
