import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Empty, Spin } from 'antd';
import {
  ArrowDownOutlined,
  ArrowRightOutlined,
  ArrowUpOutlined,
  BarChartOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  FileTextOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  ShoppingCartOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useAutoTour, useTour } from '../contexts/TourContext';
import { getInventoryReportAnalytics } from '../services/inventoryService';

const money = value => `Rs. ${Number(value || 0).toLocaleString('en-LK', { maximumFractionDigits: 0 })}`;
const percent = value => `${Math.abs(Number(value || 0) * 100).toFixed(1)}%`;
const card = 'rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900/80';
const muted = 'text-slate-500 dark:text-slate-400';

function MetricCard({ icon, label, value, note, tone = 'blue', trend }) {
  const tones = {
    green: 'bg-green-50 text-green-700 dark:bg-green-400/10 dark:text-green-300',
    orange: 'bg-orange-50 text-orange-700 dark:bg-orange-400/10 dark:text-orange-300',
    purple: 'bg-purple-50 text-purple-700 dark:bg-purple-400/10 dark:text-purple-300',
    indigo: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-300',
  };
  const trendClass = trend === 'increasing'
    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300'
    : trend === 'decreasing'
      ? 'bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300'
      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';

  return (
    <article className={`${card} p-4`}>
      <div className="flex items-start justify-between gap-3">
        <p className={`text-sm font-medium ${muted}`}>{label}</p>
         <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-base ${tones[tone]}`}>{icon}</span>
      </div>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-2">
        <p className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl">{value}</p>
        {trend && <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${trendClass}`}>
          {trend === 'increasing' ? <ArrowUpOutlined /> : trend === 'decreasing' ? <ArrowDownOutlined /> : null} {note}
        </span>}
      </div>
      {!trend && <p className={`mt-2 text-xs ${muted}`}>{note}</p>}
    </article>
  );
}

function RevenueBars({ rows, maxValue }) {
  if (!rows.length) return <Empty className="py-10" description="No revenue data for this period" />;
  const values = rows.map(item => Number(item.revenue || 0));
  const ceiling = Math.max(maxValue, 1);
  const points = values.map((value, index) => {
    const x = rows.length === 1 ? 50 : 8 + index * (84 / (rows.length - 1));
    const y = 84 - (value / ceiling) * 68;
    return { x, y, value };
  });
  const line = points.map(point => `${point.x},${point.y}`).join(' ');
  const area = `${points[0].x},92 ${line} ${points[points.length - 1].x},92`;
  return (
    <div className="mt-5">
      <div className="relative h-36 sm:h-40" role="img" aria-label={`Monthly sales revenue: ${rows.map((row, i) => `${row.label} ${money(points[i].value)}`).join(', ')}`}>
        <div className="absolute inset-x-0 top-1/4 border-t border-dashed border-slate-200 dark:border-slate-800" />
        <div className="absolute inset-x-0 top-2/4 border-t border-dashed border-slate-200 dark:border-slate-800" />
        <div className="absolute inset-x-0 top-3/4 border-t border-dashed border-slate-200 dark:border-slate-800" />
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="revenue-area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#0ea5e9" stopOpacity=".22" />
              <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon points={area} fill="url(#revenue-area)" />
          <polyline points={line} fill="none" stroke="#0284c7" strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
          {points.map((point, index) => <circle key={rows[index].monthKey} cx={point.x} cy={point.y} r={index === points.length - 1 ? 2.4 : 1.8} fill={index === points.length - 1 ? '#0284c7' : '#fff'} stroke="#0284c7" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />)}
        </svg>
      </div>
      <div className="mt-2 grid" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
        {rows.map((item, index) => <div key={item.monthKey} className="min-w-0 text-center">
          <p className={`truncate text-[10px] ${muted}`} title={money(points[index].value)}>{points[index].value ? money(points[index].value) : '—'}</p>
          <p className={`mt-1 text-xs ${index === rows.length - 1 ? 'font-semibold text-sky-600 dark:text-sky-300' : muted}`}>{item.label}</p>
        </div>)}
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { startTour } = useTour();
  useAutoTour('dashboard');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const { user } = useAuth();

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      setAnalytics(await getInventoryReportAnalytics());
    } catch (loadError) {
      console.error('Could not load dashboard analytics:', loadError);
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
  const maxRevenue = Math.max(1, ...revenue.map(row => Number(row.revenue || 0)));
  const target = Math.max(1, Number(monthly.targetUnits || 25));
  const progress = Math.min(100, Math.max(0, Number(monthly.soldUnitsMTD || 0) / target * 100));
  const firstName = user?.name?.trim()?.split(/\s+/)[0] || user?.email?.split('@')[0] || 'there';
  const now = new Date();
  const dateLabel = new Intl.DateTimeFormat('en-LK', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Asia/Colombo',
  }).format(now);
  const colomboHour = Number(new Intl.DateTimeFormat('en-LK', {
    hour: 'numeric', hourCycle: 'h23', timeZone: 'Asia/Colombo',
  }).format(now));
  const greeting = colomboHour < 12
    ? { text: 'Good morning', emoji: '🌅' }
    : colomboHour < 17
      ? { text: 'Good afternoon', emoji: '☀️' }
      : { text: 'Good evening', emoji: '🌙' };
  const unitsDelta = Number(monthly.soldUnitsMTD || 0) - Number(monthly.lastMonthSamePeriodUnits || 0);
  const unitsDeltaNote = unitsDelta === 0
    ? 'Same as last month'
    : `${Math.abs(unitsDelta)} ${Math.abs(unitsDelta) === 1 ? 'bike' : 'bikes'} ${unitsDelta > 0 ? 'more' : 'fewer'} than last month`;

  return (
    <main className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 sm:px-6 lg:px-8">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-[28px]">{greeting.text}, {firstName} <span aria-hidden="true">{greeting.emoji}</span></h1>
          <p className={`mt-1 text-sm ${muted}`}>{dateLabel}</p>
        </div>
        <div data-tour="dashboard-quick-actions" className="flex flex-wrap items-center gap-2">
          <Link to="/inventory/add" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"><PlusOutlined /> Add stock</Link>
          <Link to="/bills/new" className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-3.5 py-2.5 text-sm font-semibold text-white transition hover:bg-sky-800 dark:bg-sky-500 dark:text-slate-950 dark:hover:bg-sky-400"><ShoppingCartOutlined /> New sale</Link>
          <Button aria-label="Refresh dashboard" icon={<ReloadOutlined />} onClick={load} loading={loading} size="large" />
          <Button icon={<QuestionCircleOutlined />} onClick={() => startTour('dashboard')}>Take a tour</Button>
        </div>
      </header>

      {loading && <div data-tour-wait="dashboard-loading" className={`${card} flex min-h-64 items-center justify-center`}><Spin size="large" /></div>}
      {!loading && error && <Alert type="error" showIcon message="Dashboard data could not be loaded" description="Your other pages are still available. Try refreshing the dashboard." action={<Button icon={<ReloadOutlined />} onClick={load}>Retry</Button>} />}

      {!loading && !error && analytics && <>
        <section data-tour="dashboard-metrics" aria-label="Key business metrics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard icon={<ShoppingCartOutlined />} label="Bikes sold this month" value={monthly.soldUnitsMTD || 0} note={unitsDeltaNote} trend={monthly.unitTrendDirection} tone="purple" />
          <MetricCard icon={<BarChartOutlined />} label="Sales revenue" value={money(monthly.revenueMTD)} note={`${percent(monthly.revenueTrendPercent)} vs last month`} trend={monthly.revenueTrendDirection} tone="indigo" />
          <MetricCard icon={<FileTextOutlined />} label="Projected month-end sales" value={`${Math.round(monthly.projectedMonthEndUnits || 0)} bikes`} note={`Target: ${monthly.targetUnits || 25} bikes`} tone="green" />
          <MetricCard icon={<ClockCircleOutlined />} label="90+ day stock" value={`${analytics.stockPenaltySummary?.totalUnits || 0} bikes`} note={`${analytics.stockPenaltySummary?.totalModels || 0} models · ${money(analytics.stockPenaltySummary?.totalValueAtRisk)} at risk`} tone="orange" />
        </section>

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)]">
          <article data-tour="dashboard-revenue" className={`${card} p-4 sm:p-5`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-semibold text-slate-900 dark:text-white">Revenue trend</h2><p className={`mt-1 text-xs ${muted}`}>Monthly sales · last six months</p></div>
              <Link className="text-xs font-medium text-sky-700 hover:text-sky-600 dark:text-sky-300" to="/inventory/report">Full report <ArrowRightOutlined /></Link>
            </div>
            <div className="mt-4 flex items-end gap-3"><strong className="text-2xl font-semibold text-slate-950 dark:text-white">{money(monthly.revenueMTD)}</strong><span className={`mb-1 rounded-full px-2 py-1 text-[10px] font-medium ${monthly.revenueTrendDirection === 'decreasing' ? 'bg-rose-50 text-rose-700 dark:bg-rose-400/10 dark:text-rose-300' : monthly.revenueTrendDirection === 'increasing' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{monthly.revenueTrendDirection === 'decreasing' ? <ArrowDownOutlined /> : monthly.revenueTrendDirection === 'increasing' ? <ArrowUpOutlined /> : null} {percent(monthly.revenueTrendPercent)} vs last month</span></div>
            <RevenueBars rows={revenue} maxValue={maxRevenue} />
          </article>

          <article data-tour="dashboard-sales-pace" className={`${card} p-4 sm:p-5`}>
            <div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold text-slate-900 dark:text-white">Sales pace</h2><p className={`mt-1 text-xs ${muted}`}>{monthly.monthLabel || 'This month'}</p></div><span className="grid h-10 w-10 place-items-center rounded-xl bg-sky-50 text-lg text-sky-700 dark:bg-sky-400/10 dark:text-sky-300"><FileTextOutlined /></span></div>
            <div className="mt-4 flex items-end gap-2"><strong className="text-4xl font-semibold tracking-tight text-slate-950 dark:text-white">{monthly.soldUnitsMTD || 0}</strong><span className={`mb-1 text-sm ${muted}`}>bikes sold</span></div>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-gradient-to-r from-sky-600 to-cyan-400 dark:from-sky-500 dark:to-cyan-300" style={{ width: `${progress}%` }} /></div>
            <div className={`mt-2 flex justify-between text-xs ${muted}`}><span>Progress toward monthly target</span><span>{monthly.targetUnits || 25}</span></div>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70"><p className={`text-[11px] ${muted}`}>Expected by today</p><strong className="mt-1 block text-lg text-slate-900 dark:text-slate-100">{Math.round(monthly.expectedUnitsByToday || 0)} bikes</strong></div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70"><p className={`text-[11px] ${muted}`}>Month-end projection</p><strong className="mt-1 block text-lg text-slate-900 dark:text-slate-100">{Math.round(monthly.projectedMonthEndUnits || 0)} bikes</strong></div>
            </div>
          </article>
        </section>

        <section className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <article data-tour="dashboard-models" className={`${card} p-4 sm:p-5`}>
            <div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="font-semibold text-slate-900 dark:text-white">Top-selling models</h2><p className={`mt-1 text-xs ${muted}`}>Units sold this month</p></div><Link to="/inventory/report" className="text-xs font-medium text-sky-700 dark:text-sky-300">View report <ArrowRightOutlined /></Link></div>
            {currentModels.length ? <div className="space-y-4">{currentModels.map((row, index) => <div key={row.modelId || row.modelName}>
              <div className="mb-1.5 flex justify-between gap-3 text-xs"><span className="min-w-0 truncate text-slate-700 dark:text-slate-300"><span className="mr-2 text-slate-400">0{index + 1}</span>{row.modelName}</span><strong className="shrink-0 text-slate-900 dark:text-slate-100">{row.sold} sold</strong></div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"><div className="h-full rounded-full bg-gradient-to-r from-sky-600 to-cyan-400 dark:from-sky-500 dark:to-cyan-300" style={{ width: `${row.sold / maxModelSales * 100}%` }} /></div>
            </div>)}</div> : <Empty description="No bike sales recorded this month" />}
          </article>

          <article data-tour="dashboard-stock-alerts" className={`${card} p-4 sm:p-5`}>
            <div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="font-semibold text-slate-900 dark:text-white">Stock needing attention</h2><p className={`mt-1 text-xs ${muted}`}>Available bikes held for 90 days or more</p></div><WarningOutlined className="text-lg text-amber-500" /></div>
            {alerts.length ? <div className="space-y-2">{alerts.slice(0, 4).map(row => <Link key={row.modelId || row.modelName} to="/inventory/report" className="flex items-center justify-between gap-3 rounded-xl border border-amber-200/70 bg-amber-50/60 p-3 transition hover:bg-amber-100 dark:border-amber-400/10 dark:bg-amber-400/5 dark:hover:bg-amber-400/10">
              <span className="min-w-0"><strong className="block truncate text-xs font-medium text-slate-800 dark:text-slate-200">{row.modelName}</strong><small className={`mt-1 block ${muted}`}>Oldest: {row.oldestAgeDays} days</small></span><span className="shrink-0 text-right"><strong className="block text-xs text-amber-800 dark:text-amber-300">{row.agedUnits} bikes</strong><small className={`mt-1 block ${muted}`}>{money(row.stockValueAtRisk)}</small></span>
            </Link>)}</div> : <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-400/10 dark:text-emerald-300"><CheckCircleOutlined /> No available bikes have crossed the 90-day threshold.</div>}
            <Link to="/inventory/report" className="mt-4 inline-flex items-center gap-2 text-xs font-medium text-sky-700 dark:text-sky-300">Open inventory analytics <ArrowRightOutlined /></Link>
          </article>
        </section>
      </>}
    </main>
  );
}
