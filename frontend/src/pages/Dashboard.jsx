import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Empty, Skeleton } from 'antd';
import {
  ArrowRightOutlined,
  ReloadOutlined,
  PlusOutlined,
  ShoppingCartOutlined,
  ShoppingOutlined,
  WarningOutlined,
  QuestionCircleOutlined,
  BarChartOutlined,
  RiseOutlined,
  ClockCircleOutlined,
  TrophyOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { getInventoryReportAnalytics } from '../services/inventoryService';
import { useTour, useAutoTour } from '../contexts/TourContext';

const money = value => `Rs. ${Number(value || 0).toLocaleString('en-LK', { maximumFractionDigits: 0 })}`;

// Chart labels carry six figures without room; abbreviate only there. The
// "Rs." prefix is dropped because the panel already says revenue, and the
// full amount stays available on hover via the label's title attribute.
const compactMoney = value => {
  const n = Number(value || 0);
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return n.toLocaleString('en-LK');
};

// Section colour identity: every part of the dashboard borrows the hue of the
// page it links to (bills/sales = emerald, reports = indigo, inventory =
// violet, warnings = amber), so colour tells you where a thing lives instead
// of decorating it.
const SECTIONS = {
  sales: {
    chip: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    link: 'text-emerald-700 hover:text-emerald-800 dark:text-emerald-300 dark:hover:text-emerald-200',
    bar: 'bg-emerald-500 dark:bg-emerald-400',
  },
  reports: {
    chip: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300',
    link: 'text-indigo-700 hover:text-indigo-800 dark:text-indigo-300 dark:hover:text-indigo-200',
    bar: 'bg-indigo-500 dark:bg-indigo-400',
  },
  inventory: {
    chip: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
    link: 'text-violet-700 hover:text-violet-800 dark:text-violet-300 dark:hover:text-violet-200',
    bar: 'bg-violet-500 dark:bg-violet-400',
  },
  warn: {
    chip: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
    link: 'text-amber-700 hover:text-amber-800 dark:text-amber-300 dark:hover:text-amber-200',
    bar: 'bg-amber-500 dark:bg-amber-400',
  },
};

// One panel pattern: hue chip, title, optional action on the right. Flat
// surfaces with hairline borders, no nested cards or shadows.
function Panel({ section, icon, title, subtitle, action, children, ...rest }) {
  const s = SECTIONS[section];
  return (
    <article {...rest} className="rounded-lg border border-gray-200 bg-white p-5 dark:border-gray-700 dark:bg-gray-800 sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-base ${s.chip}`}>
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-gray-900 dark:text-white">{title}</h2>
            <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">{subtitle}</p>
          </div>
        </div>
        {action}
      </div>
      {children}
    </article>
  );
}

// Quiet metric: no card, just hairline separators between neighbours.
function StripItem({ section, icon, label, value, note, flush = false }) {
  const s = SECTIONS[section];
  return (
    <div className={`flex items-start gap-3 py-4 ${flush ? 'sm:pr-5' : 'sm:px-5'}`}>
      <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-sm ${s.chip}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{label}</p>
        <p className="mt-1 text-2xl font-bold tracking-tight tabular-nums text-gray-950 dark:text-white">{value}</p>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{note}</p>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const { startTour } = useTour();
  const { user } = useAuth();
  useAutoTour('dashboard');

  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try {
      setAnalytics(await getInventoryReportAnalytics());
      setUpdatedAt(new Date());
    } catch (e) {
      console.error('Could not load dashboard analytics:', e);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const monthly = analytics?.monthlyPerformance || {};
  const revenue = analytics?.revenueSeries || [];
  const modelRows = analytics?.salesByModelPerMonth?.rows || [];
  const alerts = analytics?.stockPenaltyAlerts || [];
  const penalty = analytics?.stockPenaltySummary || {};
  const maxRevenue = useMemo(() => Math.max(1, ...revenue.map(item => Number(item.revenue || 0))), [revenue]);

  const target = Number(monthly.targetUnits || 25);
  const pace = Math.min(100, Math.max(0, Number(monthly.soldUnitsMTD || 0) / Math.max(1, target) * 100));
  const revenueDelta = (Number(monthly.revenueTrendPercent || 0) * 100).toFixed(1);

  // Models with at least one sale this month, best sellers first.
  const monthKey = monthly.monthKey;
  const currentModels = useMemo(
    () => modelRows
      .map(row => ({ ...row, sold: Number(row.months?.[monthKey] || 0) }))
      .filter(row => row.sold > 0)
      .sort((a, b) => b.sold - a.sold || a.modelName.localeCompare(b.modelName))
      .slice(0, 5),
    [modelRows, monthKey]
  );
  const maxModelSales = Math.max(1, ...currentModels.map(row => row.sold));

  // Greeting and date, computed in Colombo time like the rest of the app.
  const firstName = user?.name?.trim()?.split(/\s+/)[0] || user?.email?.split('@')[0] || 'there';
  const dateLabel = new Intl.DateTimeFormat('en-LK', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Colombo',
  }).format(new Date());
  const colomboHour = Number(new Intl.DateTimeFormat('en-LK', {
    hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Colombo',
  }).format(new Date()));
  const greeting = colomboHour < 12
    ? { text: 'Good morning', emoji: '🌅' }
    : colomboHour < 17
      ? { text: 'Good afternoon', emoji: '☀️' }
      : { text: 'Good evening', emoji: '🌙' };

  const unitsDelta = Number(monthly.soldUnitsMTD || 0) - Number(monthly.lastMonthSamePeriodUnits || 0);
  const unitsDeltaNote = unitsDelta === 0
    ? 'Same as last month'
    : `${Math.abs(unitsDelta)} ${Math.abs(unitsDelta) === 1 ? 'bike' : 'bikes'} ${unitsDelta > 0 ? 'more' : 'fewer'} than last month`;

  return <main className="mx-auto max-w-[1500px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
    <header className="flex flex-col gap-4 border-b border-gray-200 pb-5 dark:border-gray-700 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-gray-500 dark:text-gray-400">TMR Trading Lanka · Business overview</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-gray-950 dark:text-white sm:text-4xl">
          {greeting.text}, {firstName} <span aria-hidden="true">{greeting.emoji}</span>
        </h1>
        <p className="mt-2 max-w-xl text-sm text-gray-600 dark:text-gray-300">{dateLabel} · Track sales pace, revenue and stock health from one place.</p>
      </div>
      <div data-tour="dashboard-quick-actions" className="flex flex-wrap items-center gap-2">
        {updatedAt && !loading && (
          <span className="mr-1 hidden text-xs tabular-nums text-gray-500 dark:text-gray-400 sm:inline">
            Updated {updatedAt.toLocaleTimeString('en-LK', { hour: '2-digit', minute: '2-digit', hour12: false })}
          </span>
        )}
        <Link to="/bills/new" className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"><ShoppingCartOutlined />New sale</Link>
        <Link to="/inventory/add" className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"><PlusOutlined />Add stock</Link>
        <Button aria-label="Refresh dashboard" icon={<ReloadOutlined />} onClick={load} loading={loading} size="large" />
        <Button data-tour="dashboard-guide" icon={<QuestionCircleOutlined />} onClick={() => startTour('dashboard')}>Take a tour</Button>
      </div>
    </header>

    {loading && (
      <div data-tour-wait="dashboard-loading" aria-busy="true" aria-label="Loading dashboard" className="space-y-5">
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
          <div className="rounded-lg border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800"><Skeleton active paragraph={{ rows: 4 }} title={false} /></div>
          <div className="rounded-lg border border-gray-200 bg-white p-6 dark:border-gray-700 dark:bg-gray-800"><Skeleton active paragraph={{ rows: 4 }} title={false} /></div>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white px-6 py-4 dark:border-gray-700 dark:bg-gray-800"><Skeleton active paragraph={{ rows: 1 }} title={false} /></div>
      </div>
    )}
    {!loading && error && <Alert type="error" showIcon message="Dashboard data could not be loaded" description="Your other pages are still available. Try refreshing the dashboard." action={<Button icon={<ReloadOutlined />} onClick={load}>Retry</Button>} />}
    {!loading && !error && analytics && <>
      <section data-tour="dashboard-metrics" aria-label="Key business metrics" className="grid grid-cols-1 divide-y divide-gray-200 border-y border-gray-200 dark:divide-gray-700 dark:border-gray-700 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <StripItem flush section="sales" icon={<RiseOutlined />} label="Projected month-end" value={`${Math.round(monthly.projectedMonthEndUnits || 0)} bikes`} note={`Target ${target} bikes`} />
        <StripItem section="inventory" icon={<ClockCircleOutlined />} label="90+ day stock" value={`${penalty.totalUnits || 0} bikes`} note={`${penalty.totalModels || 0} models held`} />
        <StripItem section="warn" icon={<WarningOutlined />} label="Value at risk" value={money(penalty.totalValueAtRisk)} note="Aged stock" />
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
        <Panel
          data-tour="dashboard-revenue"
          section="reports"
          icon={<BarChartOutlined />}
          title="Revenue overview"
          subtitle="Monthly sales revenue · last 6 months"
          action={<Link className={`shrink-0 whitespace-nowrap text-sm font-semibold ${SECTIONS.reports.link}`} to="/inventory/report">Full report <ArrowRightOutlined /></Link>}
        >
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <p className="text-4xl font-bold tracking-tight tabular-nums text-gray-950 dark:text-white sm:text-5xl">{money(monthly.revenueMTD)}</p>
            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              {Number(monthly.revenueTrendPercent || 0) >= 0 ? '↑' : '↓'} {Math.abs(Number(revenueDelta))}% vs last month
            </span>
          </div>
          {revenue.length ? (
            <div className="mt-6 grid h-44 grid-cols-6 items-end gap-3 border-b border-gray-200 pb-2 dark:border-gray-700" role="img" aria-label="Revenue by month bar chart">
              {revenue.map(item => (
                <div key={item.monthKey} className="flex h-full flex-col items-center justify-end gap-2">
                  <span className="max-w-full truncate text-[11px] tabular-nums text-gray-500 dark:text-gray-400" title={money(item.revenue)}>{compactMoney(item.revenue)}</span>
                  <div className={`w-full rounded-t-sm transition-[height] ${SECTIONS.reports.bar}`} style={{ height: `${Math.max(4, Number(item.revenue || 0) / maxRevenue * 62)}%` }} />
                  <span className="text-xs text-gray-500 dark:text-gray-400">{item.label}</span>
                </div>
              ))}
            </div>
          ) : <Empty description="No revenue data for this period" />}
        </Panel>

        <Panel
          data-tour="dashboard-sales-pace"
          section="sales"
          icon={<ShoppingOutlined />}
          title="Sales pace"
          subtitle={monthly.monthLabel || 'This month'}
        >
          <p className="text-4xl font-bold tracking-tight tabular-nums text-gray-950 dark:text-white sm:text-5xl">
            {monthly.soldUnitsMTD || 0}
            <span className="ml-2 text-base font-medium text-gray-500 dark:text-gray-400">bikes sold</span>
          </p>
          <p className="mt-1.5 text-sm text-gray-500 dark:text-gray-400">{unitsDeltaNote}</p>
          <div className="mt-5 h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
            <div className={`h-full rounded-full ${SECTIONS.sales.bar}`} style={{ width: `${pace}%` }} />
          </div>
          <div className="mt-2 flex justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>{Math.round(pace)}% of target</span>
            <span className="tabular-nums">{target} bikes</span>
          </div>
          <div className="mt-5 flex items-baseline justify-between border-t border-gray-200 pt-4 dark:border-gray-700">
            <p className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">Expected by today</p>
            <p className="text-lg font-bold tabular-nums text-gray-950 dark:text-white">{Math.round(monthly.expectedUnitsByToday || 0)} bikes</p>
          </div>
        </Panel>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Panel
          data-tour="dashboard-models"
          section="sales"
          icon={<TrophyOutlined />}
          title="Popular models"
          subtitle="Units sold in the current month"
          action={<Link className={`shrink-0 whitespace-nowrap text-sm font-semibold ${SECTIONS.reports.link}`} to="/inventory/report">View report <ArrowRightOutlined /></Link>}
        >
          {currentModels.length ? (
            <div className="space-y-4">
              {currentModels.map((row, index) => (
                <div key={row.modelId || row.modelName} className="grid grid-cols-[1.3rem_minmax(0,1fr)_2rem] items-center gap-3">
                  <span className="text-xs font-semibold tabular-nums text-gray-400">0{index + 1}</span>
                  <div className="min-w-0">
                    <div className="mb-1 flex justify-between gap-3 text-sm">
                      <span className="truncate font-medium text-gray-800 dark:text-gray-200">{row.modelName}</span>
                      <span className="font-semibold tabular-nums text-gray-900 dark:text-white">{row.sold}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-gray-100 dark:bg-gray-700">
                      <div className={`h-1.5 rounded-full ${SECTIONS.sales.bar}`} style={{ width: `${row.sold / maxModelSales * 100}%` }} />
                    </div>
                  </div>
                  <span className="text-xs text-gray-400">bikes</span>
                </div>
              ))}
            </div>
          ) : <Empty description="No bike sales recorded this month" />}
        </Panel>

        <Panel
          data-tour="dashboard-stock-alerts"
          section="warn"
          icon={<WarningOutlined />}
          title="Stock needing attention"
          subtitle="Available bikes held for 90+ days"
        >
          {alerts.length ? (
            <div className="space-y-2">
              {alerts.slice(0, 4).map(row => (
                <Link key={row.modelId || row.modelName} to="/inventory/report" className="flex items-center justify-between gap-3 rounded-md bg-amber-50/70 p-3 hover:bg-amber-100 dark:bg-amber-950/20 dark:hover:bg-amber-950/40">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-gray-800 dark:text-gray-200">{row.modelName}</span>
                    <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">Oldest: {row.oldestAgeDays} days</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums text-amber-800 dark:text-amber-300">{row.agedUnits} bikes</span>
                    <span className="mt-0.5 block text-xs tabular-nums text-gray-500 dark:text-gray-400">{money(row.stockValueAtRisk)}</span>
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-md bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircleOutlined /> No available bikes have crossed the 90-day threshold.
            </div>
          )}
          <Link to="/inventory/report" className={`mt-4 inline-flex items-center gap-2 text-sm font-semibold ${SECTIONS.reports.link}`}>
            Open inventory analytics <ArrowRightOutlined />
          </Link>
        </Panel>
      </section>
    </>}
  </main>;
}
