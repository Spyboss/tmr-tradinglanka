import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Empty, Skeleton } from 'antd';
import {
  ArrowRightOutlined,
  ReloadOutlined,
  PlusOutlined,
  ShoppingCartOutlined,
  QuestionCircleOutlined,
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

// Direction B, editorial: typography carries the hierarchy instead of colour
// chips. Serif display for figures and titles, hairline rules instead of card
// boxes, monochrome bars, and exactly one signal colour (red) reserved for
// money at risk, negative movement, and stock needing attention.
const RULE = 'border-t-2 border-gray-950 dark:border-gray-100';
const KICKER = 'text-[11px] font-semibold uppercase tracking-[0.22em] text-gray-500 dark:text-gray-400';
const LINK = 'shrink-0 whitespace-nowrap text-sm font-medium text-gray-950 underline underline-offset-4 hover:text-red-700 dark:text-white dark:hover:text-red-400';
const UP = 'text-emerald-700 dark:text-emerald-400';
const DOWN = 'text-red-700 dark:text-red-400';

// One panel pattern: top rule, serif title, optional action on the right.
// No box, no fill — the page reads as paper with rules, not stacked cards.
function Panel({ title, subtitle, action, children, ...rest }) {
  return (
    <article {...rest} className={`${RULE} pt-4`}>
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-serif text-lg font-bold tracking-tight text-gray-950 dark:text-white">{title}</h2>
          <p className="mt-0.5 font-serif text-sm italic text-gray-500 dark:text-gray-400">{subtitle}</p>
        </div>
        {action}
      </div>
      {children}
    </article>
  );
}

// Quiet metric: no card, no icon — a small-caps label over a serif figure,
// hairline separators between neighbours.
function StripItem({ label, value, note, tone, flush = false }) {
  return (
    <div className={`py-4 ${flush ? 'sm:pr-6' : 'sm:px-6'}`}>
      <p className={KICKER}>{label}</p>
      <p className={`mt-2 font-serif text-3xl font-bold tracking-tight tabular-nums ${tone || 'text-gray-950 dark:text-white'}`}>{value}</p>
      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{note}</p>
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

  return <main className="mx-auto max-w-[1500px] space-y-8 px-4 py-7 sm:px-6 lg:px-8">
    <header className="flex flex-col gap-5 border-b-2 border-gray-950 pb-6 dark:border-gray-100 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <p className={KICKER}>
          <span aria-hidden="true" className="mr-2 inline-block h-2 w-2 bg-red-700 align-middle dark:bg-red-500" />
          TMR Trading Lanka · Business overview
        </p>
        <h1 className="mt-3 font-serif text-3xl font-bold tracking-tight text-gray-950 dark:text-white sm:text-4xl">
          {greeting.text}, {firstName} <span aria-hidden="true">{greeting.emoji}</span>
        </h1>
        <p className="mt-2 max-w-xl font-serif text-sm italic text-gray-600 dark:text-gray-300">{dateLabel} · Track sales pace, revenue and stock health from one place.</p>
      </div>
      <div data-tour="dashboard-quick-actions" className="flex flex-wrap items-center gap-2">
        {updatedAt && !loading && (
          <span className="mr-1 hidden text-xs tabular-nums text-gray-500 dark:text-gray-400 sm:inline">
            Updated {updatedAt.toLocaleTimeString('en-LK', { hour: '2-digit', minute: '2-digit', hour12: false })}
          </span>
        )}
        <Link to="/bills/new" className="inline-flex items-center gap-2 rounded-md bg-gray-950 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800 dark:bg-white dark:text-gray-950 dark:hover:bg-gray-200"><ShoppingCartOutlined />New sale</Link>
        <Link to="/inventory/add" className="inline-flex items-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700"><PlusOutlined />Add stock</Link>
        <Button aria-label="Refresh dashboard" icon={<ReloadOutlined />} onClick={load} loading={loading} size="large" />
        <Button data-tour="dashboard-guide" icon={<QuestionCircleOutlined />} onClick={() => startTour('dashboard')}>Take a tour</Button>
      </div>
    </header>

    {loading && (
      <div data-tour-wait="dashboard-loading" aria-busy="true" aria-label="Loading dashboard" className="space-y-8">
        <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
          <div className={RULE}><Skeleton active paragraph={{ rows: 4 }} title={false} /></div>
          <div className={RULE}><Skeleton active paragraph={{ rows: 4 }} title={false} /></div>
        </div>
        <div className={RULE}><Skeleton active paragraph={{ rows: 1 }} title={false} /></div>
      </div>
    )}
    {!loading && error && <Alert type="error" showIcon message="Dashboard data could not be loaded" description="Your other pages are still available. Try refreshing the dashboard." action={<Button icon={<ReloadOutlined />} onClick={load}>Retry</Button>} />}
    {!loading && !error && analytics && <>
      <section data-tour="dashboard-metrics" aria-label="Key business metrics" className="grid grid-cols-1 divide-y divide-gray-200 border-y border-gray-200 dark:divide-gray-700 dark:border-gray-700 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <StripItem flush label="Projected month-end" value={`${Math.round(monthly.projectedMonthEndUnits || 0)} bikes`} note={`Target ${target} bikes`} />
        <StripItem label="90+ day stock" value={`${penalty.totalUnits || 0} bikes`} note={`${penalty.totalModels || 0} models held`} />
        <StripItem label="Value at risk" value={money(penalty.totalValueAtRisk)} note="Aged stock" tone="text-red-700 dark:text-red-400" />
      </section>

      <section className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
        <Panel
          data-tour="dashboard-revenue"
          title="Revenue overview"
          subtitle="Monthly sales revenue, last six months"
          action={<Link className={LINK} to="/inventory/report">Full report <ArrowRightOutlined /></Link>}
        >
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <p className="font-serif text-4xl font-bold tracking-tight tabular-nums text-gray-950 dark:text-white sm:text-5xl">{money(monthly.revenueMTD)}</p>
            <span className={`text-sm font-semibold tabular-nums ${Number(monthly.revenueTrendPercent || 0) >= 0 ? UP : DOWN}`}>
              {Number(monthly.revenueTrendPercent || 0) >= 0 ? '↑' : '↓'} {Math.abs(Number(revenueDelta))}% vs last month
            </span>
          </div>
          {revenue.length ? (
            <div className="mt-6 grid h-44 grid-cols-6 items-end gap-3 border-b-2 border-gray-950 pb-2 dark:border-gray-100" role="img" aria-label="Revenue by month bar chart">
              {revenue.map((item, index) => (
                <div key={item.monthKey} className="flex h-full flex-col items-center justify-end gap-2">
                  <span className="max-w-full truncate text-[11px] tabular-nums text-gray-500 dark:text-gray-400" title={money(item.revenue)}>{compactMoney(item.revenue)}</span>
                  <div
                    className={`w-full transition-[height] ${index === revenue.length - 1 ? 'bg-red-700 dark:bg-red-500' : 'bg-gray-900 dark:bg-gray-200'}`}
                    style={{ height: `${Math.max(4, Number(item.revenue || 0) / maxRevenue * 62)}%` }}
                  />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{item.label}</span>
                </div>
              ))}
            </div>
          ) : <Empty description="No revenue data for this period" />}
        </Panel>

        <Panel
          data-tour="dashboard-sales-pace"
          title="Sales pace"
          subtitle={monthly.monthLabel || 'This month'}
        >
          <p className="font-serif text-4xl font-bold tracking-tight tabular-nums text-gray-950 dark:text-white sm:text-5xl">
            {monthly.soldUnitsMTD || 0}
            <span className="ml-2 font-sans text-base font-medium text-gray-500 dark:text-gray-400">bikes sold</span>
          </p>
          <p className="mt-1.5 font-serif text-sm italic text-gray-600 dark:text-gray-300">{unitsDeltaNote}</p>
          <div className="mt-5 h-1.5 overflow-hidden bg-gray-200 dark:bg-gray-700">
            <div className="h-full bg-gray-950 dark:bg-gray-100" style={{ width: `${pace}%` }} />
          </div>
          <div className="mt-2 flex justify-between text-xs text-gray-500 dark:text-gray-400">
            <span>{Math.round(pace)}% of target</span>
            <span className="tabular-nums">{target} bikes</span>
          </div>
          <div className="mt-5 flex items-baseline justify-between border-t border-gray-200 pt-4 dark:border-gray-700">
            <p className={KICKER}>Expected by today</p>
            <p className="font-serif text-lg font-bold tabular-nums text-gray-950 dark:text-white">{Math.round(monthly.expectedUnitsByToday || 0)} bikes</p>
          </div>
        </Panel>
      </section>

      <section className="grid grid-cols-1 gap-8 xl:grid-cols-2">
        <Panel
          data-tour="dashboard-models"
          title="Popular models"
          subtitle="Units sold in the current month"
          action={<Link className={LINK} to="/inventory/report">View report <ArrowRightOutlined /></Link>}
        >
          {currentModels.length ? (
            <div className="space-y-4">
              {currentModels.map((row, index) => (
                <div key={row.modelId || row.modelName} className="grid grid-cols-[1.6rem_minmax(0,1fr)_2.4rem] items-center gap-3">
                  <span className="font-serif text-sm font-semibold tabular-nums text-gray-400 dark:text-gray-500">{index + 1}.</span>
                  <div className="min-w-0">
                    <div className="mb-1 flex justify-between gap-3 text-sm">
                      <span className="truncate font-medium text-gray-800 dark:text-gray-200">{row.modelName}</span>
                      <span className="font-semibold tabular-nums text-gray-900 dark:text-white">{row.sold}</span>
                    </div>
                    <div className="h-1 bg-gray-200 dark:bg-gray-700">
                      <div className="h-1 bg-gray-950 dark:bg-gray-100" style={{ width: `${row.sold / maxModelSales * 100}%` }} />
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
          title="Stock needing attention"
          subtitle="Available bikes held for 90+ days"
        >
          {alerts.length ? (
            <div className="divide-y divide-gray-200 dark:divide-gray-700">
              {alerts.slice(0, 4).map(row => (
                <Link key={row.modelId || row.modelName} to="/inventory/report" className="flex items-center justify-between gap-3 border-l-2 border-red-700 py-3 pl-3 hover:bg-gray-50 dark:border-red-500 dark:hover:bg-gray-800/60">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-gray-800 dark:text-gray-200">{row.modelName}</span>
                    <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">Oldest: {row.oldestAgeDays} days</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{row.agedUnits} bikes</span>
                    <span className="mt-0.5 block text-xs tabular-nums text-red-700 dark:text-red-400">{money(row.stockValueAtRisk)}</span>
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 py-3 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircleOutlined /> No available bikes have crossed the 90-day threshold.
            </div>
          )}
          <Link to="/inventory/report" className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-gray-950 underline underline-offset-4 hover:text-red-700 dark:text-white dark:hover:text-red-400">
            Open inventory analytics <ArrowRightOutlined />
          </Link>
        </Panel>
      </section>
    </>}
  </main>;
}
